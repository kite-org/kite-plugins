import { useMemo, useState } from 'react'
import { usePageTitle } from '@kite-dev/plugin-sdk/hooks'
import { ResourceLink } from '@kite-dev/plugin-sdk/navigation'
import {
  createResource,
  deleteResource,
  patchResource,
} from '@kite-dev/plugin-sdk/resources'
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  NamespaceSelector,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from '@kite-dev/plugin-sdk/ui'
import {
  IconArrowBackUp,
  IconCheck,
  IconGitBranch,
  IconPlus,
  IconRefresh,
  IconTrash,
} from '@tabler/icons-react'
import { Link } from 'react-router-dom'

import { useMeshData } from '../hooks/use-mesh-data'
import { useTranslation } from '../i18n'
import { useCanarySubsetMetrics } from '../prometheus'
import {
  coreResources,
  istioResources,
  matchLabels,
  normalizeHost,
  shortHost,
  type Deployment,
  type DestinationRule,
  type HTTPRoute,
  type Pod,
  type Service,
  type VirtualService,
} from '../resources'
import styles from '../styles/istio.module.css'

const CANARY_BASE_ANNOTATION = 'kite.istio/canary-base'

interface CanaryTask {
  id: string
  namespace: string
  serviceName: string
  virtualService: VirtualService
  destinationRule?: DestinationRule
  strategy: 'weighted' | 'header'
  routeIndex: number
  headerRule?: { key: string; value: string }
  stableSubset: string
  canarySubset: string
  stableWeight: number
  canaryWeight: number
  stablePods: number
  canaryPods: number
  clonedCanaryDeployment?: Deployment
  baseDeployment?: Deployment
}

function extractCanaryTasks(
  virtualServices: VirtualService[],
  destinationRules: DestinationRule[],
  services: Service[],
  deployments: Deployment[],
  pods: Pod[]
): CanaryTask[] {
  const drByHost = new Map<string, DestinationRule>()
  for (const dr of destinationRules) {
    if (!dr.spec?.host) continue
    drByHost.set(normalizeHost(dr.spec.host, dr.metadata.namespace), dr)
  }

  const tasks: CanaryTask[] = []

  for (const vs of virtualServices) {
    const ns = vs.metadata.namespace ?? 'default'
    const http = vs.spec?.http ?? []

    const weightedIdx = http.findIndex((r) => (r.route?.length ?? 0) >= 2)
    const headerIdx = http.findIndex(
      (r) =>
        r.match?.some((m) => m.headers && Object.keys(m.headers).length > 0) &&
        r.route?.[0]?.destination?.subset
    )

    if (weightedIdx < 0 && headerIdx < 0) continue

    const isWeighted = weightedIdx >= 0
    const primaryIdx = isWeighted ? weightedIdx : headerIdx
    const primaryRoute = http[primaryIdx]
    const rawHost =
      primaryRoute.route?.[0]?.destination?.host ??
      vs.spec?.hosts?.[0] ??
      vs.metadata.name
    const normHost = normalizeHost(rawHost, ns)
    const svcName = shortHost(normHost).split('.')[0]
    const dr = drByHost.get(normHost)

    const svc = services.find(
      (s) => s.metadata?.namespace === ns && s.metadata?.name === svcName
    )
    const svcPods = svc?.spec?.selector
      ? pods.filter(
          (p) =>
            p.metadata?.namespace === ns &&
            matchLabels(svc.spec?.selector, p.metadata?.labels)
        )
      : pods.filter((p) => p.metadata?.namespace === ns)

    const svcDeployments = svc?.spec?.selector
      ? deployments.filter(
          (d) =>
            d.metadata?.namespace === ns &&
            matchLabels(svc.spec?.selector, d.spec?.template?.metadata?.labels)
        )
      : []

    const clonedCanaryDeployment = svcDeployments.find((d) =>
      Boolean(d.metadata?.annotations?.[CANARY_BASE_ANNOTATION])
    )
    const baseName =
      clonedCanaryDeployment?.metadata?.annotations?.[CANARY_BASE_ANNOTATION]
    const baseDeployment = baseName
      ? deployments.find(
          (d) => d.metadata?.namespace === ns && d.metadata?.name === baseName
        )
      : undefined

    const countSubsetPods = (subsetName: string) => {
      const sub = dr?.spec?.subsets?.find((s) => s.name === subsetName)
      const labels = sub?.labels ?? { version: subsetName }
      return svcPods.filter((p) => matchLabels(labels, p.metadata?.labels))
        .length
    }

    if (isWeighted) {
      const d0 = primaryRoute.route![0]
      const d1 = primaryRoute.route![1]
      const stableSubset = d0.destination.subset || 'v1'
      const canarySubset = d1.destination.subset || 'v2'
      const stableWeight = d0.weight ?? 50
      const canaryWeight = d1.weight ?? 100 - stableWeight

      tasks.push({
        id: `${ns}/${vs.metadata.name}`,
        namespace: ns,
        serviceName: svcName,
        virtualService: vs,
        destinationRule: dr,
        strategy: 'weighted',
        routeIndex: weightedIdx,
        stableSubset,
        canarySubset,
        stableWeight,
        canaryWeight,
        stablePods: countSubsetPods(stableSubset),
        canaryPods: countSubsetPods(canarySubset),
        clonedCanaryDeployment,
        baseDeployment,
      })
    } else {
      const matchHeaders = primaryRoute.match?.[0]?.headers ?? {}
      const [headerKey, headerMatch] = Object.entries(matchHeaders)[0] ?? [
        'x-canary',
        { exact: 'true' },
      ]
      const canarySubset = primaryRoute.route?.[0]?.destination?.subset || 'v2'
      const fallbackRoute = http.find(
        (r, idx) => idx !== headerIdx && r.route?.[0]?.destination?.subset
      )
      const stableSubset =
        fallbackRoute?.route?.[0]?.destination?.subset || 'v1'

      tasks.push({
        id: `${ns}/${vs.metadata.name}`,
        namespace: ns,
        serviceName: svcName,
        virtualService: vs,
        destinationRule: dr,
        strategy: 'header',
        routeIndex: headerIdx,
        headerRule: {
          key: headerKey,
          value:
            headerMatch.exact ?? headerMatch.prefix ?? headerMatch.regex ?? '*',
        },
        stableSubset,
        canarySubset,
        stableWeight: 100,
        canaryWeight: 0,
        stablePods: countSubsetPods(stableSubset),
        canaryPods: countSubsetPods(canarySubset),
        clonedCanaryDeployment,
        baseDeployment,
      })
    }
  }

  return tasks
}

function CreateCanaryDialog({
  open,
  onOpenChange,
  namespaces,
  services,
  deployments,
  pods,
  destinationRules,
  onCreated,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  namespaces: string[]
  services: Service[]
  deployments: Deployment[]
  pods: Pod[]
  destinationRules: DestinationRule[]
  onCreated: () => Promise<unknown>
}) {
  const { t } = useTranslation()
  const defaultNs = namespaces[0] ?? 'default'
  const [ns, setNs] = useState(defaultNs)
  const [serviceName, setServiceName] = useState('')
  const [workloadMode, setWorkloadMode] = useState<
    'auto' | 'clone' | 'existing'
  >('auto')
  const [canaryImage, setCanaryImage] = useState('')
  const [canaryReplicas, setCanaryReplicas] = useState('1')
  const [strategy, setStrategy] = useState<'weighted' | 'header'>('weighted')
  const [stableSubset, setStableSubset] = useState('v1')
  const [canarySubset, setCanarySubset] = useState('v2')
  const [canaryWeight, setCanaryWeight] = useState(20)
  const [headerKey, setHeaderKey] = useState('x-canary')
  const [headerValue, setHeaderValue] = useState('true')
  const [saving, setSaving] = useState(false)

  const nsServices = useMemo(
    () =>
      services
        .filter((s) => s.metadata?.namespace === ns && s.metadata?.name)
        .sort((a, b) =>
          (a.metadata?.name ?? '').localeCompare(b.metadata?.name ?? '')
        ),
    [services, ns]
  )

  const activeServiceName =
    serviceName && nsServices.some((s) => s.metadata?.name === serviceName)
      ? serviceName
      : (nsServices[0]?.metadata?.name ?? '')

  const activeService = useMemo(
    () => nsServices.find((s) => s.metadata?.name === activeServiceName),
    [nsServices, activeServiceName]
  )

  const matchingDeployments = useMemo(() => {
    const sel = activeService?.spec?.selector
    if (!sel || Object.keys(sel).length === 0) return []
    return deployments.filter(
      (d) =>
        d.metadata?.namespace === ns &&
        matchLabels(sel, d.spec?.template?.metadata?.labels)
    )
  }, [activeService, deployments, ns])

  const detectedVersions = useMemo(() => {
    const sel = activeService?.spec?.selector
    if (!sel) return []
    const versions = new Set<string>()
    for (const p of pods) {
      if (
        p.metadata?.namespace === ns &&
        matchLabels(sel, p.metadata?.labels) &&
        p.metadata?.labels?.version
      ) {
        versions.add(p.metadata.labels.version)
      }
    }
    return [...versions].sort()
  }, [activeService, pods, ns])

  const baseDeployment = matchingDeployments[0]
  const baseImage =
    baseDeployment?.spec?.template?.spec?.containers?.[0]?.image ?? ''
  const resolvedMode: 'clone' | 'existing' =
    workloadMode === 'auto'
      ? detectedVersions.length >= 2
        ? 'existing'
        : baseDeployment
          ? 'clone'
          : 'existing'
      : workloadMode

  const effectiveStable =
    resolvedMode === 'clone'
      ? baseDeployment?.spec?.template?.metadata?.labels?.version || 'stable'
      : detectedVersions.length >= 2
        ? detectedVersions[0]
        : stableSubset

  const effectiveCanary =
    resolvedMode === 'clone'
      ? 'canary'
      : detectedVersions.length >= 2
        ? detectedVersions[1]
        : canarySubset

  const effectiveImage = canaryImage || baseImage

  const handleCreate = async () => {
    if (!activeServiceName) {
      toast.error(t('canaryPage.selectServiceRequired'))
      return
    }
    const a = effectiveStable.trim()
    const b = effectiveCanary.trim()
    if (!a || !b || a === b) {
      toast.error(t('canary.distinctSubsetsRequired'))
      return
    }
    if (strategy === 'header' && (!headerKey.trim() || !headerValue.trim())) {
      toast.error(t('canaryPage.headerRequired'))
      return
    }

    setSaving(true)
    try {
      // If cloning from a single Deployment, ensure stable label and create <base>-canary Deployment
      if (resolvedMode === 'clone') {
        if (!baseDeployment?.metadata?.name) {
          toast.error(t('canaryPage.noBaseDeployment'))
          setSaving(false)
          return
        }
        if (!effectiveImage.trim()) {
          toast.error(t('canaryPage.imageRequired'))
          setSaving(false)
          return
        }
        const baseName = baseDeployment.metadata.name
        const existingBaseVersion =
          baseDeployment.spec?.template?.metadata?.labels?.version
        if (!existingBaseVersion) {
          await patchResource(
            coreResources.deployments,
            baseName,
            {
              spec: {
                template: {
                  metadata: { labels: { version: a } },
                },
              },
            },
            { namespace: ns }
          )
        }

        const clonedName = `${baseName}-canary`
        const replicasNum = Math.max(
          1,
          Number.parseInt(canaryReplicas, 10) || 1
        )
        const baseLabels = {
          ...(baseDeployment.spec?.template?.metadata?.labels ?? {}),
          version: b,
        }
        const baseMatchLabels = {
          ...(baseDeployment.spec?.selector?.matchLabels ?? {}),
          version: b,
        }
        const baseContainers =
          baseDeployment.spec?.template?.spec?.containers ?? []
        const nextContainers = baseContainers.map((c, i) =>
          i === 0 ? { ...c, image: effectiveImage.trim() } : c
        )

        await createResource(
          coreResources.deployments,
          {
            apiVersion: 'apps/v1',
            kind: 'Deployment',
            metadata: {
              name: clonedName,
              namespace: ns,
              labels: {
                ...(baseDeployment.metadata.labels ?? {}),
                version: b,
              },
              annotations: {
                [CANARY_BASE_ANNOTATION]: baseName,
              },
            },
            spec: {
              replicas: replicasNum,
              selector: { matchLabels: baseMatchLabels },
              template: {
                metadata: {
                  labels: baseLabels,
                  annotations:
                    baseDeployment.spec?.template?.metadata?.annotations,
                },
                spec: {
                  ...baseDeployment.spec?.template?.spec,
                  containers: nextContainers,
                },
              },
            },
          },
          { namespace: ns }
        )
      }

      const fqdn = normalizeHost(activeServiceName, ns)
      const existingDr = destinationRules.find(
        (dr) =>
          dr.spec?.host &&
          normalizeHost(dr.spec.host, dr.metadata.namespace) === fqdn
      )

      if (existingDr) {
        const curSubsets = existingDr.spec?.subsets ?? []
        const names = new Set(curSubsets.map((s) => s.name))
        const nextSubsets = [...curSubsets]
        if (!names.has(a)) nextSubsets.push({ name: a, labels: { version: a } })
        if (!names.has(b)) nextSubsets.push({ name: b, labels: { version: b } })
        await patchResource(
          istioResources.destinationrules,
          existingDr.metadata.name,
          { spec: { subsets: nextSubsets } },
          { namespace: existingDr.metadata.namespace ?? ns }
        )
      } else {
        await createResource(
          istioResources.destinationrules,
          {
            apiVersion: 'networking.istio.io/v1',
            kind: 'DestinationRule',
            metadata: { name: `${activeServiceName}-dr`, namespace: ns },
            spec: {
              host: activeServiceName,
              trafficPolicy: { tls: { mode: 'ISTIO_MUTUAL' } },
              subsets: [
                { name: a, labels: { version: a } },
                { name: b, labels: { version: b } },
              ],
            },
          },
          { namespace: ns }
        )
      }

      const httpRoutes: HTTPRoute[] =
        strategy === 'weighted'
          ? [
              {
                name: 'canary-split',
                route: [
                  {
                    destination: { host: activeServiceName, subset: a },
                    weight: 100 - canaryWeight,
                  },
                  {
                    destination: { host: activeServiceName, subset: b },
                    weight: canaryWeight,
                  },
                ],
              },
            ]
          : [
              {
                name: 'canary-header',
                match: [
                  {
                    headers: {
                      [headerKey.trim()]: { exact: headerValue.trim() },
                    },
                  },
                ],
                route: [
                  {
                    destination: { host: activeServiceName, subset: b },
                    weight: 100,
                  },
                ],
              },
              {
                name: 'stable-default',
                route: [
                  {
                    destination: { host: activeServiceName, subset: a },
                    weight: 100,
                  },
                ],
              },
            ]

      await createResource(
        istioResources.virtualservices,
        {
          apiVersion: 'networking.istio.io/v1',
          kind: 'VirtualService',
          metadata: {
            name: `${activeServiceName}-canary`,
            namespace: ns,
          },
          spec: {
            hosts: [activeServiceName],
            http: httpRoutes,
          },
        },
        { namespace: ns }
      )

      toast.success(t('canary.created'))
      onOpenChange(false)
      await onCreated()
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('common.operationFailed')
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent style={{ maxWidth: 560 }}>
        <DialogHeader>
          <DialogTitle>{t('canaryPage.newTask')}</DialogTitle>
          <DialogDescription>{t('canaryPage.newTaskDesc')}</DialogDescription>
        </DialogHeader>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Target Service */}
          <div className={styles.grid2Eq}>
            <div>
              <Label className={styles.fieldLabel}>
                {t('common.namespace')}
              </Label>
              <Select
                value={ns}
                onValueChange={(v) => {
                  setNs(v)
                  setServiceName('')
                  setCanaryImage('')
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {namespaces.map((n) => (
                    <SelectItem key={n} value={n}>
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className={styles.fieldLabel}>Service</Label>
              <Select
                value={activeServiceName}
                onValueChange={(v) => {
                  setServiceName(v)
                  setCanaryImage('')
                }}
                disabled={nsServices.length === 0}
              >
                <SelectTrigger>
                  <SelectValue placeholder={t('canaryPage.noServiceInNs')} />
                </SelectTrigger>
                <SelectContent>
                  {nsServices.map((s) => (
                    <SelectItem
                      key={s.metadata!.name}
                      value={s.metadata!.name!}
                    >
                      {s.metadata!.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Workload Source: Clone Single Deployment vs Use Existing Dual Versions */}
          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
            <Label className={styles.fieldLabel}>
              {t('canaryPage.workloadMode')}
            </Label>
            <div className={styles.segControl} style={{ marginBottom: 12 }}>
              <button
                type="button"
                className={`${styles.segBtn} ${
                  resolvedMode === 'clone' ? styles.segBtnActive : ''
                }`}
                disabled={!baseDeployment}
                onClick={() => setWorkloadMode('clone')}
              >
                {t('canaryPage.modeClone')}
              </button>
              <button
                type="button"
                className={`${styles.segBtn} ${
                  resolvedMode === 'existing' ? styles.segBtnActive : ''
                }`}
                onClick={() => setWorkloadMode('existing')}
              >
                {t('canaryPage.modeExisting')}
              </button>
            </div>

            {resolvedMode === 'clone' && baseDeployment ? (
              <div
                style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                <div className={styles.muted}>
                  {t('canaryPage.cloneHint', {
                    base: baseDeployment.metadata?.name ?? '',
                    canary: `${baseDeployment.metadata?.name ?? ''}-canary`,
                  })}
                </div>
                <div className={styles.grid2}>
                  <div>
                    <Label className={styles.fieldLabel}>
                      {t('canaryPage.canaryImage')}
                    </Label>
                    <Input
                      value={effectiveImage}
                      onChange={(e) => setCanaryImage(e.target.value)}
                      placeholder="ghcr.io/org/app:v2"
                    />
                  </div>
                  <div>
                    <Label className={styles.fieldLabel}>
                      {t('canaryPage.canaryReplicas')}
                    </Label>
                    <Input
                      type="number"
                      min={1}
                      value={canaryReplicas}
                      onChange={(e) => setCanaryReplicas(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className={styles.grid2Eq}>
                  <div>
                    <Label className={styles.fieldLabel}>
                      {t('canary.stableSubset')}
                    </Label>
                    <Input
                      value={effectiveStable}
                      onChange={(e) => setStableSubset(e.target.value)}
                      disabled={detectedVersions.length >= 2}
                      placeholder="v1"
                    />
                  </div>
                  <div>
                    <Label className={styles.fieldLabel}>
                      {t('canary.canarySubset')}
                    </Label>
                    <Input
                      value={effectiveCanary}
                      onChange={(e) => setCanarySubset(e.target.value)}
                      disabled={detectedVersions.length >= 2}
                      placeholder="v2"
                    />
                  </div>
                </div>
                {detectedVersions.length >= 2 && (
                  <div className={styles.muted}>
                    {t('canaryPage.autoDetectedVersions', {
                      versions: detectedVersions.join(', '),
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Strategy */}
          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
            <Label className={styles.fieldLabel}>
              {t('canaryPage.strategy')}
            </Label>
            <div className={styles.segControl} style={{ marginBottom: 12 }}>
              <button
                type="button"
                className={`${styles.segBtn} ${
                  strategy === 'weighted' ? styles.segBtnActive : ''
                }`}
                onClick={() => setStrategy('weighted')}
              >
                {t('canaryPage.strategyWeighted')}
              </button>
              <button
                type="button"
                className={`${styles.segBtn} ${
                  strategy === 'header' ? styles.segBtnActive : ''
                }`}
                onClick={() => setStrategy('header')}
              >
                {t('canaryPage.strategyHeader')}
              </button>
            </div>

            {strategy === 'weighted' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className={styles.kvRow}>
                  <span className={styles.kvKey}>
                    {effectiveStable}: {100 - canaryWeight}%
                  </span>
                  <span className={styles.kvVal}>
                    {effectiveCanary}: {canaryWeight}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={canaryWeight}
                  onChange={(e) => setCanaryWeight(Number(e.target.value))}
                  className={styles.rangeInput}
                />
                <div className={styles.actions}>
                  {[10, 20, 50].map((pct) => (
                    <Button
                      key={pct}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setCanaryWeight(pct)}
                    >
                      {pct}%
                    </Button>
                  ))}
                </div>
              </div>
            ) : (
              <div className={styles.grid2Eq}>
                <div>
                  <Label className={styles.fieldLabel}>
                    {t('detail.canaryHeaderKey')}
                  </Label>
                  <Input
                    value={headerKey}
                    onChange={(e) => setHeaderKey(e.target.value)}
                    placeholder="x-canary"
                  />
                </div>
                <div>
                  <Label className={styles.fieldLabel}>
                    {t('detail.canaryHeaderVal')}
                  </Label>
                  <Input
                    value={headerValue}
                    onChange={(e) => setHeaderValue(e.target.value)}
                    placeholder="true"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            {t('common.cancel')}
          </Button>
          <Button
            size="sm"
            disabled={saving || !activeServiceName}
            onClick={() => void handleCreate()}
          >
            {saving ? t('common.saving') : t('canary.setupAction')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default function CanaryReleasesPage() {
  const { t } = useTranslation()
  usePageTitle(t('canaryPage.title'))

  const [namespace, setNamespace] = useState('_all')
  const [createOpen, setCreateOpen] = useState(false)
  const [cleanupTask, setCleanupTask] = useState<CanaryTask | null>(null)
  const [mutatingId, setMutatingId] = useState<string | null>(null)

  const { snapshot, namespaceStatuses, refetchAll } = useMeshData({ namespace })
  const subsetMetrics = useCanarySubsetMetrics(namespace)

  const tasks = useMemo(
    () =>
      extractCanaryTasks(
        snapshot.virtualServices,
        snapshot.destinationRules,
        snapshot.services,
        snapshot.deployments,
        snapshot.pods
      ),
    [
      snapshot.virtualServices,
      snapshot.destinationRules,
      snapshot.services,
      snapshot.deployments,
      snapshot.pods,
    ]
  )

  const availableNamespaces = useMemo(
    () =>
      namespaceStatuses
        .filter((n) => n.name !== 'istio-system')
        .map((n) => n.name),
    [namespaceStatuses]
  )

  const shiftCanaryWeight = async (task: CanaryTask, nextCanaryPct: number) => {
    setMutatingId(task.id)
    try {
      const http = task.virtualService.spec?.http ?? []
      const nextHttp = http.map((rule, idx) => {
        if (idx !== task.routeIndex || !rule.route || rule.route.length < 2)
          return rule
        const nextRoute = rule.route.map((d, dIdx) => {
          if (dIdx === 0) return { ...d, weight: 100 - nextCanaryPct }
          if (dIdx === 1) return { ...d, weight: nextCanaryPct }
          return { ...d, weight: 0 }
        })
        return { ...rule, route: nextRoute }
      })

      await patchResource(
        istioResources.virtualservices,
        task.virtualService.metadata.name,
        { spec: { http: nextHttp } },
        { namespace: task.namespace }
      )
      toast.success(
        nextCanaryPct === 0
          ? t('canaryPage.rolledBack', { name: task.serviceName })
          : nextCanaryPct === 100
            ? t('canaryPage.promotedFull', { name: task.serviceName })
            : t('canaryPage.shifted', {
                name: task.serviceName,
                pct: nextCanaryPct,
              })
      )
      await refetchAll()
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('common.operationFailed')
      )
    } finally {
      setMutatingId(null)
    }
  }

  const handleCleanup = async (
    task: CanaryTask,
    promoteImageToBase: boolean
  ) => {
    setMutatingId(task.id)
    try {
      if (
        promoteImageToBase &&
        task.baseDeployment?.metadata?.name &&
        task.clonedCanaryDeployment
      ) {
        const nextImg =
          task.clonedCanaryDeployment.spec?.template?.spec?.containers?.[0]
            ?.image
        const baseContainerName =
          task.baseDeployment.spec?.template?.spec?.containers?.[0]?.name
        if (nextImg && baseContainerName) {
          await patchResource(
            coreResources.deployments,
            task.baseDeployment.metadata.name,
            {
              spec: {
                template: {
                  spec: {
                    containers: [{ name: baseContainerName, image: nextImg }],
                  },
                },
              },
            },
            { namespace: task.namespace }
          )
        }
      }

      if (task.clonedCanaryDeployment?.metadata?.name) {
        await deleteResource(
          coreResources.deployments,
          task.clonedCanaryDeployment.metadata.name,
          { namespace: task.namespace }
        )
      }

      await deleteResource(
        istioResources.virtualservices,
        task.virtualService.metadata.name,
        { namespace: task.namespace }
      )
      toast.success(t('canaryPage.cleanedUp', { name: task.serviceName }))
      setCleanupTask(null)
      await refetchAll()
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('common.operationFailed')
      )
    } finally {
      setMutatingId(null)
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <div>
          <div className={styles.pageTitle}>
            <span>{t('canaryPage.title')}</span>
            <Badge variant="secondary">{tasks.length}</Badge>
          </div>
        </div>
        <div className={styles.actions}>
          <NamespaceSelector
            value={namespace}
            onChange={setNamespace}
            showAll
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void refetchAll()
              void subsetMetrics.refetch()
            }}
          >
            <IconRefresh size={14} />
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <IconPlus size={14} />
            {t('canaryPage.newTask')}
          </Button>
        </div>
      </div>

      {tasks.length === 0 ? (
        <Card className={styles.card}>
          <div className={styles.empty}>
            <IconGitBranch size={24} />
            <div>{t('canaryPage.empty')}</div>
            <div className={styles.muted}>{t('canaryPage.emptyHint')}</div>
            <Button
              size="sm"
              style={{ marginTop: 6 }}
              onClick={() => setCreateOpen(true)}
            >
              <IconPlus size={14} />
              {t('canaryPage.newTask')}
            </Button>
          </div>
        </Card>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {tasks.map((task) => {
            const busy = mutatingId === task.id
            const stableMetric = subsetMetrics.byKey.get(
              `${task.namespace}/${task.serviceName}/${task.stableSubset}`
            )
            const canaryMetric = subsetMetrics.byKey.get(
              `${task.namespace}/${task.serviceName}/${task.canarySubset}`
            )

            return (
              <Card key={task.id} className={styles.card}>
                <div className={styles.cardHeader}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <Link
                      to={`/services/${task.namespace}/${task.serviceName}`}
                      className={styles.link}
                      style={{ fontSize: '0.92rem', fontWeight: 600 }}
                    >
                      {task.serviceName}
                    </Link>
                    <span className={styles.muted}>{task.namespace}</span>
                    <Badge variant="secondary">
                      {task.strategy === 'weighted'
                        ? `${task.stableWeight}% / ${task.canaryWeight}%`
                        : `Header ${task.headerRule?.key}=${task.headerRule?.value}`}
                    </Badge>
                    {task.clonedCanaryDeployment && (
                      <Badge variant="outline">
                        {task.clonedCanaryDeployment.metadata?.name}
                      </Badge>
                    )}
                  </div>
                  <div className={styles.actions}>
                    <ResourceLink
                      resource={istioResources.virtualservices}
                      namespace={task.namespace}
                      name={task.virtualService.metadata.name}
                      className={`${styles.link} ${styles.mono}`}
                    >
                      {task.virtualService.metadata.name}
                    </ResourceLink>
                    {task.destinationRule && (
                      <>
                        <span className={styles.muted}>·</span>
                        <ResourceLink
                          resource={istioResources.destinationrules}
                          namespace={task.destinationRule.metadata.namespace}
                          name={task.destinationRule.metadata.name}
                          className={`${styles.link} ${styles.mono}`}
                        >
                          {task.destinationRule.metadata.name}
                        </ResourceLink>
                      </>
                    )}
                  </div>
                </div>

                <div className={styles.cardBody}>
                  {task.strategy === 'weighted' && (
                    <div className={styles.weightBar}>
                      <div
                        style={{
                          width: `${task.stableWeight}%`,
                          background: 'var(--istio-bar-stable)',
                          transition: 'width 0.2s ease',
                        }}
                      />
                      <div
                        style={{
                          width: `${task.canaryWeight}%`,
                          background: 'var(--istio-bar-canary)',
                          transition: 'width 0.2s ease',
                        }}
                      />
                    </div>
                  )}

                  <div className={styles.grid2Eq}>
                    <div className={styles.routeSummaryRow}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                        }}
                      >
                        <span
                          className={styles.dot}
                          style={{ background: 'var(--istio-bar-stable)' }}
                        />
                        <strong>{task.stableSubset}</strong>
                        <span className={styles.muted}>
                          {t('canaryPage.stableTag')} · {task.stablePods}{' '}
                          {task.stablePods === 1 ? 'pod' : 'pods'}
                        </span>
                      </div>
                      <div className={styles.actions}>
                        {stableMetric && (
                          <span className={`${styles.mono} ${styles.muted}`}>
                            {stableMetric.rps.toFixed(1)} rps ·{' '}
                            {stableMetric.errorRate.toFixed(1)}% 5xx
                          </span>
                        )}
                        {task.strategy === 'weighted' && (
                          <span
                            className={styles.mono}
                            style={{ fontWeight: 600 }}
                          >
                            {task.stableWeight}%
                          </span>
                        )}
                      </div>
                    </div>

                    <div className={styles.routeSummaryRow}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                        }}
                      >
                        <span
                          className={styles.dot}
                          style={{ background: 'var(--istio-bar-canary)' }}
                        />
                        <strong>{task.canarySubset}</strong>
                        <span className={styles.muted}>
                          {t('canaryPage.canaryTag')} · {task.canaryPods}{' '}
                          {task.canaryPods === 1 ? 'pod' : 'pods'}
                        </span>
                      </div>
                      <div className={styles.actions}>
                        {canaryMetric && (
                          <span
                            className={`${styles.mono} ${
                              canaryMetric.errorRate >= 1
                                ? styles.textErr
                                : styles.muted
                            }`}
                          >
                            {canaryMetric.rps.toFixed(1)} rps ·{' '}
                            {canaryMetric.errorRate.toFixed(1)}% 5xx
                          </span>
                        )}
                        {task.strategy === 'weighted' && (
                          <span
                            className={styles.mono}
                            style={{ fontWeight: 600 }}
                          >
                            {task.canaryWeight}%
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 8,
                      paddingTop: 8,
                      borderTop: '1px solid var(--border)',
                    }}
                  >
                    <div className={styles.actions}>
                      {task.strategy === 'weighted' &&
                        [10, 25, 50, 80].map((pct) => (
                          <Button
                            key={pct}
                            variant={
                              task.canaryWeight === pct ? 'default' : 'outline'
                            }
                            size="sm"
                            disabled={busy || task.canaryWeight === pct}
                            onClick={() => void shiftCanaryWeight(task, pct)}
                          >
                            {pct}%
                          </Button>
                        ))}
                    </div>

                    <div className={styles.actions}>
                      {task.strategy === 'weighted' && (
                        <>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busy || task.canaryWeight === 0}
                            onClick={() => void shiftCanaryWeight(task, 0)}
                          >
                            <IconArrowBackUp size={14} />
                            {t('canaryPage.rollback')}
                          </Button>
                          <Button
                            size="sm"
                            disabled={busy || task.canaryWeight === 100}
                            onClick={() => void shiftCanaryWeight(task, 100)}
                          >
                            <IconCheck size={14} />
                            {t('canaryPage.promoteFull')}
                          </Button>
                        </>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => setCleanupTask(task)}
                      >
                        <IconTrash size={14} />
                        {t('canaryPage.finish')}
                      </Button>
                    </div>
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      <CreateCanaryDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        namespaces={
          availableNamespaces.length > 0 ? availableNamespaces : ['default']
        }
        services={snapshot.services}
        deployments={snapshot.deployments}
        pods={snapshot.pods}
        destinationRules={snapshot.destinationRules}
        onCreated={refetchAll}
      />

      <Dialog
        open={cleanupTask !== null}
        onOpenChange={(open) => {
          if (!open) setCleanupTask(null)
        }}
      >
        <DialogContent style={{ maxWidth: 480 }}>
          <DialogHeader>
            <DialogTitle>{t('canaryPage.finishTitle')}</DialogTitle>
            <DialogDescription>
              {cleanupTask?.clonedCanaryDeployment
                ? t('canaryPage.finishCloneDesc', {
                    base: cleanupTask.baseDeployment?.metadata?.name ?? '',
                    canary:
                      cleanupTask.clonedCanaryDeployment.metadata?.name ?? '',
                    vs: cleanupTask.virtualService.metadata.name,
                  })
                : t('canaryPage.finishDesc', {
                    vs: cleanupTask?.virtualService.metadata.name ?? '',
                  })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCleanupTask(null)}
            >
              {t('common.cancel')}
            </Button>
            {cleanupTask?.clonedCanaryDeployment &&
              cleanupTask.baseDeployment && (
                <Button
                  size="sm"
                  disabled={mutatingId !== null}
                  onClick={() => void handleCleanup(cleanupTask, true)}
                >
                  {t('canaryPage.promoteAndCleanup')}
                </Button>
              )}
            <Button
              variant="destructive"
              size="sm"
              disabled={mutatingId !== null}
              onClick={() =>
                cleanupTask && void handleCleanup(cleanupTask, false)
              }
            >
              {cleanupTask?.clonedCanaryDeployment
                ? t('canaryPage.abortAndCleanup')
                : t('canaryPage.confirmFinish')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
