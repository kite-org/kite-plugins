import { useState } from 'react'
import { resolveResourcePath, useParams } from '@kite-dev/plugin-sdk/navigation'
import {
  patchResource,
  updateResource,
  useResource,
  useResources,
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
  ResourceDetailShell,
  ResourceEvents,
  ResourceHistoryTable,
  ResourceOverview,
  ResourceYaml,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from '@kite-dev/plugin-sdk/ui'
import { IconEdit, IconPlus, IconTrash } from '@tabler/icons-react'
import { useNavigate } from 'react-router-dom'

import { useTranslation } from '../i18n'
import {
  coreResources,
  istioResources,
  matchLabels,
  normalizeHost,
  shortHost,
  type DestinationRule,
  type Pod,
  type Service,
  type TrafficPolicy,
} from '../resources'
import styles from '../styles/istio.module.css'

interface EditableSubset {
  name: string
  labelsText: string
}

function parseLabels(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of text.split(',')) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const eq = trimmed.indexOf('=')
    if (eq > 0) {
      out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim()
    }
  }
  return out
}

function formatLabels(labels?: Record<string, string>): string {
  if (!labels) return ''
  return Object.entries(labels)
    .map(([k, v]) => `${k}=${v}`)
    .join(', ')
}

function DestinationRuleView({
  dr,
  pods,
  onSaved,
}: {
  dr: DestinationRule
  pods: Pod[]
  onSaved: () => Promise<unknown>
}) {
  const { t } = useTranslation()
  const ns = dr.metadata.namespace ?? 'default'
  const tp = dr.spec?.trafficPolicy
  const currentSubsets = dr.spec?.subsets ?? []

  const [policyOpen, setPolicyOpen] = useState(false)
  const [subsetsOpen, setSubsetsOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  // Policy dialog state
  const [tlsMode, setTlsMode] = useState(tp?.tls?.mode ?? '__default__')
  const [lbSimple, setLbSimple] = useState(
    tp?.loadBalancer?.simple ?? '__default__'
  )
  const [maxConnections, setMaxConnections] = useState('')
  const [connectTimeout, setConnectTimeout] = useState('')
  const [consecutive5xx, setConsecutive5xx] = useState('')
  const [interval, setInterval] = useState('')
  const [baseEjectionTime, setBaseEjectionTime] = useState('')
  const [maxEjectionPercent, setMaxEjectionPercent] = useState('')

  // Subsets dialog state
  const [subsetsDraft, setSubsetsDraft] = useState<EditableSubset[]>([])

  const openPolicyDialog = () => {
    setTlsMode(tp?.tls?.mode ?? '__default__')
    setLbSimple(tp?.loadBalancer?.simple ?? '__default__')
    setMaxConnections(
      tp?.connectionPool?.tcp?.maxConnections !== undefined
        ? String(tp.connectionPool.tcp.maxConnections)
        : ''
    )
    setConnectTimeout(tp?.connectionPool?.tcp?.connectTimeout ?? '')
    setConsecutive5xx(
      tp?.outlierDetection?.consecutive5xxErrors !== undefined
        ? String(tp.outlierDetection.consecutive5xxErrors)
        : ''
    )
    setInterval(tp?.outlierDetection?.interval ?? '')
    setBaseEjectionTime(tp?.outlierDetection?.baseEjectionTime ?? '')
    setMaxEjectionPercent(
      tp?.outlierDetection?.maxEjectionPercent !== undefined
        ? String(tp.outlierDetection.maxEjectionPercent)
        : ''
    )
    setPolicyOpen(true)
  }

  const openSubsetsDialog = () => {
    setSubsetsDraft(
      currentSubsets.map((s) => ({
        name: s.name,
        labelsText: formatLabels(s.labels),
      }))
    )
    setSubsetsOpen(true)
  }

  const handleSavePolicy = async () => {
    setSaving(true)
    try {
      const nextPolicy: TrafficPolicy = {}
      if (tlsMode !== '__default__') {
        nextPolicy.tls = {
          mode: tlsMode as NonNullable<TrafficPolicy['tls']>['mode'],
        }
      }
      if (lbSimple !== '__default__') {
        nextPolicy.loadBalancer = { simple: lbSimple }
      }
      const tcpMax = Number.parseInt(maxConnections, 10)
      if ((Number.isFinite(tcpMax) && tcpMax > 0) || connectTimeout.trim()) {
        nextPolicy.connectionPool = {
          tcp: {
            ...(Number.isFinite(tcpMax) && tcpMax > 0
              ? { maxConnections: tcpMax }
              : {}),
            ...(connectTimeout.trim()
              ? { connectTimeout: connectTimeout.trim() }
              : {}),
          },
        }
      }
      const errCount = Number.parseInt(consecutive5xx, 10)
      const maxPct = Number.parseInt(maxEjectionPercent, 10)
      if (
        (Number.isFinite(errCount) && errCount > 0) ||
        interval.trim() ||
        baseEjectionTime.trim()
      ) {
        nextPolicy.outlierDetection = {
          ...(Number.isFinite(errCount) && errCount > 0
            ? { consecutive5xxErrors: errCount }
            : {}),
          ...(interval.trim() ? { interval: interval.trim() } : {}),
          ...(baseEjectionTime.trim()
            ? { baseEjectionTime: baseEjectionTime.trim() }
            : {}),
          ...(Number.isFinite(maxPct) && maxPct > 0
            ? { maxEjectionPercent: maxPct }
            : {}),
        }
      }

      await patchResource(
        istioResources.destinationrules,
        dr.metadata.name,
        {
          spec: {
            trafficPolicy:
              Object.keys(nextPolicy).length > 0 ? nextPolicy : null,
          },
        },
        { namespace: ns }
      )
      toast.success(t('detail.saved'))
      setPolicyOpen(false)
      await onSaved()
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('common.operationFailed')
      )
    } finally {
      setSaving(false)
    }
  }

  const handleSaveSubsets = async () => {
    setSaving(true)
    try {
      const nextSubsets = subsetsDraft
        .filter((s) => s.name.trim())
        .map((s) => ({
          name: s.name.trim(),
          labels: parseLabels(s.labelsText),
        }))
      await patchResource(
        istioResources.destinationrules,
        dr.metadata.name,
        { spec: { subsets: nextSubsets } },
        { namespace: ns }
      )
      toast.success(t('detail.saved'))
      setSubsetsOpen(false)
      await onSaved()
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('common.operationFailed')
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={styles.grid2Eq}>
      {/* Read-only Traffic Policy Summary */}
      <Card className={styles.card}>
        <div className={styles.cardHeader}>
          <div>
            <div className={styles.cardTitle}>
              {t('detail.trafficPolicySection')}
            </div>
            <div className={styles.cardSub}>{t('detail.drEditorDesc')}</div>
          </div>
          <Button variant="outline" size="sm" onClick={openPolicyDialog}>
            <IconEdit size={13} />
            {t('common.edit')}
          </Button>
        </div>
        <div className={styles.cardBody}>
          <div className={styles.kvRow}>
            <span className={styles.kvKey}>TLS</span>
            <span className={styles.kvVal}>
              <Badge variant="outline" className={styles.badgeBlue}>
                {tp?.tls?.mode ?? 'Mesh default'}
              </Badge>
            </span>
          </div>
          <div className={styles.kvRow}>
            <span className={styles.kvKey}>{t('detail.loadBalancer')}</span>
            <span className={`${styles.kvVal} ${styles.mono}`}>
              {tp?.loadBalancer?.simple ?? 'Default (ROUND_ROBIN)'}
            </span>
          </div>
          {tp?.connectionPool?.tcp && (
            <div className={styles.kvRow}>
              <span className={styles.kvKey}>TCP Pool</span>
              <span className={`${styles.kvVal} ${styles.mono}`}>
                {tp.connectionPool.tcp.maxConnections
                  ? `max ${tp.connectionPool.tcp.maxConnections}`
                  : ''}
                {tp.connectionPool.tcp.connectTimeout
                  ? ` · timeout ${tp.connectionPool.tcp.connectTimeout}`
                  : ''}
              </span>
            </div>
          )}
          <div className={styles.kvRow}>
            <span className={styles.kvKey}>{t('detail.circuitBreaker')}</span>
            <span className={`${styles.kvVal} ${styles.mono}`}>
              {tp?.outlierDetection
                ? `5xx≥${tp.outlierDetection.consecutive5xxErrors ?? '-'} · ${tp.outlierDetection.interval ?? '-'} · eject ${tp.outlierDetection.baseEjectionTime ?? '-'}`
                : '-'}
            </span>
          </div>
        </div>
      </Card>

      {/* Read-only Subsets Table */}
      <Card className={styles.card}>
        <div className={styles.cardHeader}>
          <div>
            <div className={styles.cardTitle}>
              {t('detail.subsetsSection')} ({currentSubsets.length})
            </div>
            <div className={styles.cardSub}>{t('detail.subsetsDesc')}</div>
          </div>
          <Button variant="outline" size="sm" onClick={openSubsetsDialog}>
            <IconEdit size={13} />
            {t('common.edit')}
          </Button>
        </div>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Subset</th>
                <th>Labels</th>
                <th>Pods</th>
              </tr>
            </thead>
            <tbody>
              {currentSubsets.map((s) => {
                const matched = pods.filter((p) =>
                  matchLabels(s.labels, p.metadata?.labels)
                ).length
                return (
                  <tr key={s.name}>
                    <td style={{ fontWeight: 600 }}>{s.name}</td>
                    <td className={styles.mono}>
                      {formatLabels(s.labels) || '-'}
                    </td>
                    <td>
                      <Badge
                        variant="outline"
                        className={
                          matched > 0 ? styles.badgeGreen : styles.badgeAmber
                        }
                      >
                        {matched} {matched === 1 ? 'pod' : 'pods'}
                      </Badge>
                    </td>
                  </tr>
                )
              })}
              {currentSubsets.length === 0 && (
                <tr>
                  <td colSpan={3} className={styles.empty}>
                    {t('detail.noSubsets')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Traffic Policy Edit Dialog */}
      <Dialog open={policyOpen} onOpenChange={setPolicyOpen}>
        <DialogContent style={{ maxWidth: 620 }}>
          <DialogHeader>
            <DialogTitle>{t('detail.trafficPolicySection')}</DialogTitle>
            <DialogDescription>{t('detail.drEditorDesc')}</DialogDescription>
          </DialogHeader>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className={styles.grid2Eq}>
              <div>
                <Label className={styles.fieldLabel}>TLS Mode</Label>
                <Select value={tlsMode} onValueChange={setTlsMode}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__default__">(mesh default)</SelectItem>
                    <SelectItem value="ISTIO_MUTUAL">ISTIO_MUTUAL</SelectItem>
                    <SelectItem value="SIMPLE">SIMPLE</SelectItem>
                    <SelectItem value="MUTUAL">MUTUAL</SelectItem>
                    <SelectItem value="DISABLE">DISABLE</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className={styles.fieldLabel}>
                  {t('detail.loadBalancer')}
                </Label>
                <Select value={lbSimple} onValueChange={setLbSimple}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__default__">(default)</SelectItem>
                    <SelectItem value="ROUND_ROBIN">ROUND_ROBIN</SelectItem>
                    <SelectItem value="LEAST_REQUEST">LEAST_REQUEST</SelectItem>
                    <SelectItem value="RANDOM">RANDOM</SelectItem>
                    <SelectItem value="PASSTHROUGH">PASSTHROUGH</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className={styles.grid2Eq}>
              <div>
                <Label className={styles.fieldLabel}>
                  {t('detail.maxConnections')}
                </Label>
                <Input
                  value={maxConnections}
                  onChange={(e) => setMaxConnections(e.target.value)}
                  placeholder="1024"
                />
              </div>
              <div>
                <Label className={styles.fieldLabel}>
                  {t('detail.connectTimeout')}
                </Label>
                <Input
                  value={connectTimeout}
                  onChange={(e) => setConnectTimeout(e.target.value)}
                  placeholder="3s"
                />
              </div>
            </div>

            <div
              style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}
            >
              <div className={styles.cardTitle} style={{ marginBottom: 8 }}>
                {t('detail.circuitBreaker')}
              </div>
              <div className={styles.grid2Eq}>
                <div>
                  <Label className={styles.fieldLabel}>
                    {t('detail.consecutive5xx')}
                  </Label>
                  <Input
                    value={consecutive5xx}
                    onChange={(e) => setConsecutive5xx(e.target.value)}
                    placeholder="5"
                  />
                </div>
                <div>
                  <Label className={styles.fieldLabel}>
                    {t('detail.interval')}
                  </Label>
                  <Input
                    value={interval}
                    onChange={(e) => setInterval(e.target.value)}
                    placeholder="10s"
                  />
                </div>
                <div>
                  <Label className={styles.fieldLabel}>
                    {t('detail.baseEjectionTime')}
                  </Label>
                  <Input
                    value={baseEjectionTime}
                    onChange={(e) => setBaseEjectionTime(e.target.value)}
                    placeholder="30s"
                  />
                </div>
                <div>
                  <Label className={styles.fieldLabel}>
                    {t('detail.maxEjectionPct')}
                  </Label>
                  <Input
                    value={maxEjectionPercent}
                    onChange={(e) => setMaxEjectionPercent(e.target.value)}
                    placeholder="50"
                  />
                </div>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPolicyOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              size="sm"
              disabled={saving}
              onClick={() => void handleSavePolicy()}
            >
              {saving ? t('common.saving') : t('detail.saveChanges')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Subsets Edit Dialog */}
      <Dialog open={subsetsOpen} onOpenChange={setSubsetsOpen}>
        <DialogContent style={{ maxWidth: 620 }}>
          <DialogHeader>
            <DialogTitle>{t('detail.subsetsSection')}</DialogTitle>
            <DialogDescription>{t('detail.subsetsDesc')}</DialogDescription>
          </DialogHeader>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {subsetsDraft.map((subset, idx) => (
              <div key={idx} className={styles.subsetRow}>
                <Input
                  value={subset.name}
                  onChange={(e) =>
                    setSubsetsDraft((prev) =>
                      prev.map((s, i) =>
                        i === idx ? { ...s, name: e.target.value } : s
                      )
                    )
                  }
                  placeholder="v1"
                />
                <Input
                  value={subset.labelsText}
                  onChange={(e) =>
                    setSubsetsDraft((prev) =>
                      prev.map((s, i) =>
                        i === idx ? { ...s, labelsText: e.target.value } : s
                      )
                    )
                  }
                  placeholder="version=v1"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setSubsetsDraft((prev) => prev.filter((_, i) => i !== idx))
                  }
                >
                  <IconTrash size={13} />
                </Button>
              </div>
            ))}
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setSubsetsDraft((prev) => [
                    ...prev,
                    {
                      name: `v${prev.length + 1}`,
                      labelsText: `version=v${prev.length + 1}`,
                    },
                  ])
                }
              >
                <IconPlus size={14} />
                {t('detail.addSubset')}
              </Button>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSubsetsOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              size="sm"
              disabled={saving}
              onClick={() => void handleSaveSubsets()}
            >
              {saving ? t('common.saving') : t('detail.saveChanges')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default function DestinationRuleDetailPage() {
  const { namespace = 'default', name = '' } = useParams()
  const navigate = useNavigate()
  const { t } = useTranslation()

  const query = useResource<DestinationRule>(
    istioResources.destinationrules,
    name,
    { namespace }
  )
  const pods = useResources<Pod>(coreResources.pods, { namespace })
  const services = useResources<Service>(coreResources.services, { namespace })

  return (
    <ResourceDetailShell
      resource={istioResources.destinationrules}
      resourceLabel="DestinationRule"
      name={name}
      namespace={namespace}
      data={query.data}
      isLoading={query.isLoading}
      error={query.error}
      onRefresh={() => query.refetch()}
      onDeleted={() =>
        navigate(resolveResourcePath(istioResources.destinationrules))
      }
      tabs={[
        {
          value: 'overview',
          label: t('detail.tabOverview'),
          content: ({ resource, onRefresh }) => (
            <ResourceOverview
              resource={istioResources.destinationrules}
              name={name}
              namespace={namespace}
              metadata={resource.metadata}
              relatedResources={null}
              fields={[
                {
                  label: 'Host',
                  value: shortHost(resource.spec?.host ?? '-'),
                  mono: true,
                },
                {
                  label: 'TLS Mode',
                  value: (
                    <Badge variant="outline" className={styles.badgeBlue}>
                      {resource.spec?.trafficPolicy?.tls?.mode ??
                        'Mesh default'}
                    </Badge>
                  ),
                },
                {
                  label: 'Subsets',
                  value: `${resource.spec?.subsets?.length ?? 0}`,
                },
              ]}
            >
              <DestinationRuleView
                dr={resource}
                pods={(() => {
                  const host = resource.spec?.host
                  if (!host) return pods.data ?? []
                  const norm = normalizeHost(host, namespace)
                  const svc = (services.data ?? []).find(
                    (s) =>
                      s.metadata?.name &&
                      normalizeHost(s.metadata.name, namespace) === norm
                  )
                  const sel = svc?.spec?.selector
                  if (!sel || Object.keys(sel).length === 0)
                    return pods.data ?? []
                  return (pods.data ?? []).filter((p) =>
                    matchLabels(sel, p.metadata?.labels)
                  )
                })()}
                onSaved={onRefresh}
              />
            </ResourceOverview>
          ),
        },
        {
          value: 'yaml',
          label: 'YAML',
          content: ({ resource, onRefresh }) => (
            <ResourceYaml
              value={resource}
              onSave={async (next) => {
                await updateResource(
                  istioResources.destinationrules,
                  name,
                  next,
                  { namespace }
                )
                await onRefresh()
              }}
            />
          ),
        },
        {
          value: 'events',
          label: t('detail.tabEvents'),
          content: (
            <ResourceEvents
              resource={istioResources.destinationrules}
              name={name}
              namespace={namespace}
            />
          ),
        },
        {
          value: 'history',
          label: t('detail.tabHistory'),
          content: ({ resource }) => (
            <ResourceHistoryTable
              resource={istioResources.destinationrules}
              name={name}
              namespace={namespace}
              currentResource={resource}
            />
          ),
        },
      ]}
    />
  )
}
