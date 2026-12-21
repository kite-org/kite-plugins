import { useMemo, useState } from 'react'
import {
  resolveResourcePath,
  ResourceLink,
  useParams,
} from '@kite-dev/plugin-sdk/navigation'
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
import {
  IconAlertTriangle,
  IconBolt,
  IconChevronDown,
  IconChevronRight,
  IconClock,
  IconEdit,
  IconPlus,
  IconRefresh,
  IconTrash,
} from '@tabler/icons-react'
import { useNavigate } from 'react-router-dom'

import { useTranslation } from '../i18n'
import {
  istioResources,
  normalizeHost,
  shortHost,
  type DestinationRule,
  type HTTPRoute,
  type VirtualService,
} from '../resources'
import styles from '../styles/istio.module.css'

const BAR_COLORS = ['#3b82f6', '#10b981', '#8b5cf6', '#f59e0b', '#ec4899']

interface EditableRouteForm {
  name: string
  uriPrefix: string
  headerKey: string
  headerExact: string
  timeout: string
  retryAttempts: string
  retryOn: string
  faultDelay: string
  faultDelayPct: string
  faultAbortStatus: string
  faultAbortPct: string
  destinations: Array<{ host: string; subset: string; weight: number }>
}

function toEditableRoute(
  route: HTTPRoute,
  defaultHost: string
): EditableRouteForm {
  const firstMatch = route.match?.[0]
  const headerEntry = firstMatch?.headers
    ? Object.entries(firstMatch.headers)[0]
    : undefined
  const dests = (route.route ?? []).map((d) => ({
    host: d.destination.host || defaultHost,
    subset: d.destination.subset ?? '',
    weight:
      d.weight !== undefined
        ? d.weight
        : Math.round(100 / Math.max(1, route.route?.length ?? 1)),
  }))

  return {
    name: route.name ?? '',
    uriPrefix: firstMatch?.uri?.prefix ?? firstMatch?.uri?.exact ?? '',
    headerKey: headerEntry?.[0] ?? '',
    headerExact: headerEntry?.[1]?.exact ?? headerEntry?.[1]?.prefix ?? '',
    timeout: route.timeout ?? '',
    retryAttempts:
      route.retries?.attempts !== undefined
        ? String(route.retries.attempts)
        : '',
    retryOn: route.retries?.retryOn ?? '',
    faultDelay: route.fault?.delay?.fixedDelay ?? '',
    faultDelayPct:
      route.fault?.delay?.percentage?.value !== undefined
        ? String(route.fault.delay.percentage.value)
        : '',
    faultAbortStatus:
      route.fault?.abort?.httpStatus !== undefined
        ? String(route.fault.abort.httpStatus)
        : '',
    faultAbortPct:
      route.fault?.abort?.percentage?.value !== undefined
        ? String(route.fault.abort.percentage.value)
        : '',
    destinations:
      dests.length > 0
        ? dests
        : [{ host: defaultHost, subset: '', weight: 100 }],
  }
}

function fromEditableRoute(form: EditableRouteForm): HTTPRoute {
  const route: HTTPRoute = {}
  if (form.name.trim()) route.name = form.name.trim()

  const matchObj: NonNullable<HTTPRoute['match']>[number] = {}
  if (form.uriPrefix.trim()) {
    matchObj.uri = { prefix: form.uriPrefix.trim() }
  }
  if (form.headerKey.trim() && form.headerExact.trim()) {
    matchObj.headers = {
      [form.headerKey.trim()]: { exact: form.headerExact.trim() },
    }
  }
  if (Object.keys(matchObj).length > 0) {
    route.match = [matchObj]
  }

  if (form.timeout.trim()) route.timeout = form.timeout.trim()

  const attempts = Number.parseInt(form.retryAttempts, 10)
  if (Number.isFinite(attempts) && attempts > 0) {
    route.retries = {
      attempts,
      ...(form.retryOn.trim() ? { retryOn: form.retryOn.trim() } : {}),
    }
  }

  const delayPct = Number.parseFloat(form.faultDelayPct)
  const abortStatus = Number.parseInt(form.faultAbortStatus, 10)
  const abortPct = Number.parseFloat(form.faultAbortPct)
  const fault: NonNullable<HTTPRoute['fault']> = {}
  if (form.faultDelay.trim()) {
    fault.delay = {
      fixedDelay: form.faultDelay.trim(),
      percentage: { value: Number.isFinite(delayPct) ? delayPct : 100 },
    }
  }
  if (Number.isFinite(abortStatus) && abortStatus >= 100) {
    fault.abort = {
      httpStatus: abortStatus,
      percentage: { value: Number.isFinite(abortPct) ? abortPct : 100 },
    }
  }
  if (Object.keys(fault).length > 0) {
    route.fault = fault
  }

  route.route = form.destinations.map((d) => ({
    destination: {
      host: d.host.trim(),
      ...(d.subset.trim() ? { subset: d.subset.trim() } : {}),
    },
    weight: d.weight,
  }))

  return route
}

function RouteEditDialog({
  open,
  onOpenChange,
  initial,
  isNew,
  namespace,
  defaultHost,
  availableSubsets,
  saving,
  onSubmit,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  initial: EditableRouteForm
  isNew: boolean
  namespace: string
  defaultHost: string
  availableSubsets: Map<string, string[]>
  saving: boolean
  onSubmit: (form: EditableRouteForm) => Promise<void>
}) {
  const { t } = useTranslation()
  const [form, setForm] = useState<EditableRouteForm>(initial)
  const [showAdvanced, setShowAdvanced] = useState(
    Boolean(
      initial.headerKey ||
      initial.timeout ||
      initial.retryAttempts ||
      initial.faultDelay ||
      initial.faultAbortStatus
    )
  )

  const total = form.destinations.reduce((s, d) => s + d.weight, 0)

  const updateDestWeight = (dIdx: number, nextWeight: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(nextWeight)))
    setForm((prev) => {
      const next = prev.destinations.map((d) => ({ ...d }))
      next[dIdx].weight = clamped
      if (next.length === 2) {
        next[1 - dIdx].weight = 100 - clamped
      }
      return { ...prev, destinations: next }
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        style={{ maxWidth: 680, maxHeight: '85vh', overflowY: 'auto' }}
      >
        <DialogHeader>
          <DialogTitle>
            {isNew
              ? t('detail.addRoute')
              : `${t('detail.editRoute')} · ${form.name || 'HTTP'}`}
          </DialogTitle>
          <DialogDescription>{t('detail.vsRoutesDesc')}</DialogDescription>
        </DialogHeader>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className={styles.grid2Eq}>
            <div>
              <Label className={styles.fieldLabel}>{t('common.name')}</Label>
              <Input
                value={form.name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, name: e.target.value }))
                }
                placeholder="canary-route"
              />
            </div>
            <div>
              <Label className={styles.fieldLabel}>
                {t('detail.uriPrefix')}
              </Label>
              <Input
                value={form.uriPrefix}
                onChange={(e) =>
                  setForm((f) => ({ ...f, uriPrefix: e.target.value }))
                }
                placeholder="/api/v1"
              />
            </div>
          </div>

          {/* Destinations & Weights */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className={styles.cardTitle}>
                  {t('detail.destinationsAndWeights')}
                </span>
                {form.destinations.length > 1 && (
                  <Badge
                    variant="outline"
                    className={
                      total === 100 ? styles.badgeGreen : styles.badgeRed
                    }
                  >
                    {total}%
                  </Badge>
                )}
              </div>
              <div className={styles.actions}>
                {form.destinations.length === 2 && (
                  <>
                    {[100, 80, 50, 0].map((v) => (
                      <Button
                        key={v}
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => updateDestWeight(0, v)}
                      >
                        {v}/{100 - v}
                      </Button>
                    ))}
                  </>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      destinations: [
                        ...f.destinations,
                        { host: defaultHost, subset: '', weight: 0 },
                      ],
                    }))
                  }
                >
                  <IconPlus size={13} />
                  {t('detail.addDestination')}
                </Button>
              </div>
            </div>

            <div className={styles.weightBar}>
              {form.destinations.map((d, dIdx) => (
                <div
                  key={dIdx}
                  style={{
                    width: `${d.weight}%`,
                    background: BAR_COLORS[dIdx % BAR_COLORS.length],
                    transition: 'width 0.15s ease',
                  }}
                />
              ))}
            </div>

            {form.destinations.map((dest, dIdx) => {
              const subsets =
                availableSubsets.get(normalizeHost(dest.host, namespace)) ?? []
              const subsetMissing =
                dest.subset.trim().length > 0 &&
                subsets.length > 0 &&
                !subsets.includes(dest.subset.trim())

              return (
                <div key={dIdx} className={styles.destRow}>
                  <Input
                    value={dest.host}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        destinations: f.destinations.map((item, i) =>
                          i === dIdx ? { ...item, host: e.target.value } : item
                        ),
                      }))
                    }
                    placeholder="service"
                  />
                  {subsets.length > 0 ? (
                    <Select
                      value={dest.subset || '__none__'}
                      onValueChange={(val) =>
                        setForm((f) => ({
                          ...f,
                          destinations: f.destinations.map((item, i) =>
                            i === dIdx
                              ? {
                                  ...item,
                                  subset: val === '__none__' ? '' : val,
                                }
                              : item
                          ),
                        }))
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="subset" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">(all pods)</SelectItem>
                        {subsets.map((s) => (
                          <SelectItem key={s} value={s}>
                            {s}
                          </SelectItem>
                        ))}
                        {subsetMissing && (
                          <SelectItem value={dest.subset}>
                            ⚠ {dest.subset}
                          </SelectItem>
                        )}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      value={dest.subset}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          destinations: f.destinations.map((item, i) =>
                            i === dIdx
                              ? { ...item, subset: e.target.value }
                              : item
                          ),
                        }))
                      }
                      placeholder="subset"
                    />
                  )}
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={dest.weight}
                    onChange={(e) =>
                      updateDestWeight(dIdx, Number(e.target.value))
                    }
                    className={styles.rangeInput}
                  />
                  <span
                    className={styles.mono}
                    style={{ textAlign: 'right', fontWeight: 600 }}
                  >
                    {dest.weight}%
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={form.destinations.length <= 1}
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        destinations: f.destinations.filter(
                          (_, i) => i !== dIdx
                        ),
                      }))
                    }
                  >
                    <IconTrash size={13} />
                  </Button>
                </div>
              )
            })}
          </div>

          {/* Collapsible Advanced Options */}
          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
            <button
              type="button"
              className={styles.collapseBtn}
              onClick={() => setShowAdvanced((v) => !v)}
            >
              {showAdvanced ? (
                <IconChevronDown size={15} />
              ) : (
                <IconChevronRight size={15} />
              )}
              <span>{t('detail.advancedOptions')}</span>
            </button>

            {showAdvanced && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                  marginTop: 10,
                }}
              >
                <div className={styles.grid2Eq}>
                  <div>
                    <Label className={styles.fieldLabel}>
                      {t('detail.canaryHeaderKey')}
                    </Label>
                    <Input
                      value={form.headerKey}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, headerKey: e.target.value }))
                      }
                      placeholder="x-canary"
                    />
                  </div>
                  <div>
                    <Label className={styles.fieldLabel}>
                      {t('detail.canaryHeaderVal')}
                    </Label>
                    <Input
                      value={form.headerExact}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, headerExact: e.target.value }))
                      }
                      placeholder="true"
                    />
                  </div>
                </div>

                <div className={styles.formGrid3}>
                  <div>
                    <Label className={styles.fieldLabel}>
                      {t('detail.timeout')}
                    </Label>
                    <Input
                      value={form.timeout}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, timeout: e.target.value }))
                      }
                      placeholder="3s"
                    />
                  </div>
                  <div>
                    <Label className={styles.fieldLabel}>
                      {t('detail.retryAttempts')}
                    </Label>
                    <Input
                      value={form.retryAttempts}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          retryAttempts: e.target.value,
                        }))
                      }
                      placeholder="2"
                    />
                  </div>
                  <div>
                    <Label className={styles.fieldLabel}>
                      {t('detail.retryOn')}
                    </Label>
                    <Input
                      value={form.retryOn}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, retryOn: e.target.value }))
                      }
                      placeholder="5xx"
                    />
                  </div>
                </div>

                <div className={styles.formGrid4}>
                  <div>
                    <Label className={styles.fieldLabel}>
                      {t('detail.faultDelay')}
                    </Label>
                    <Input
                      value={form.faultDelay}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, faultDelay: e.target.value }))
                      }
                      placeholder="2s"
                    />
                  </div>
                  <div>
                    <Label className={styles.fieldLabel}>
                      {t('detail.faultDelayPct')}
                    </Label>
                    <Input
                      value={form.faultDelayPct}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          faultDelayPct: e.target.value,
                        }))
                      }
                      placeholder="10"
                    />
                  </div>
                  <div>
                    <Label className={styles.fieldLabel}>
                      {t('detail.faultAbortStatus')}
                    </Label>
                    <Input
                      value={form.faultAbortStatus}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          faultAbortStatus: e.target.value,
                        }))
                      }
                      placeholder="500"
                    />
                  </div>
                  <div>
                    <Label className={styles.fieldLabel}>
                      {t('detail.faultAbortPct')}
                    </Label>
                    <Input
                      value={form.faultAbortPct}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          faultAbortPct: e.target.value,
                        }))
                      }
                      placeholder="5"
                    />
                  </div>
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
            disabled={saving || (form.destinations.length > 1 && total !== 100)}
            onClick={() => void onSubmit(form)}
          >
            {saving ? t('common.saving') : t('detail.saveChanges')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function VirtualServiceRoutesView({
  vs,
  destinationRules,
  onSaved,
}: {
  vs: VirtualService
  destinationRules: DestinationRule[]
  onSaved: () => Promise<unknown>
}) {
  const { t } = useTranslation()
  const ns = vs.metadata.namespace ?? 'default'
  const defaultHost = vs.spec?.hosts?.[0] ?? vs.metadata.name
  const httpRoutes = useMemo(() => vs.spec?.http ?? [], [vs.spec?.http])

  const availableSubsets = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const dr of destinationRules) {
      if (!dr.spec?.host) continue
      const key = normalizeHost(dr.spec.host, dr.metadata.namespace)
      map.set(
        key,
        (dr.spec.subsets ?? []).map((s) => s.name)
      )
    }
    return map
  }, [destinationRules])

  const [editingIndex, setEditingIndex] = useState<number | 'new' | null>(null)
  const [saving, setSaving] = useState(false)

  const persistRoutes = async (nextRoutes: HTTPRoute[]) => {
    setSaving(true)
    try {
      await patchResource(
        istioResources.virtualservices,
        vs.metadata.name,
        { spec: { http: nextRoutes } },
        { namespace: ns }
      )
      toast.success(t('detail.saved'))
      setEditingIndex(null)
      await onSaved()
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('common.operationFailed')
      )
    } finally {
      setSaving(false)
    }
  }

  const handleSaveRoute = async (form: EditableRouteForm) => {
    const built = fromEditableRoute(form)
    const next =
      editingIndex === 'new'
        ? [...httpRoutes, built]
        : httpRoutes.map((r, i) => (i === editingIndex ? built : r))
    await persistRoutes(next)
  }

  const handleDeleteRoute = async (idx: number) => {
    await persistRoutes(httpRoutes.filter((_, i) => i !== idx))
  }

  const dialogInitial = useMemo(() => {
    if (editingIndex === 'new') {
      return toEditableRoute(
        {
          name: `route-${httpRoutes.length + 1}`,
          match: [{ uri: { prefix: '/' } }],
          route: [{ destination: { host: defaultHost }, weight: 100 }],
        },
        defaultHost
      )
    }
    if (typeof editingIndex === 'number' && httpRoutes[editingIndex]) {
      return toEditableRoute(httpRoutes[editingIndex], defaultHost)
    }
    return null
  }, [editingIndex, httpRoutes, defaultHost])

  return (
    <div className={styles.page} style={{ paddingBottom: 0 }}>
      <div className={styles.pageHeader}>
        <div>
          <div className={styles.cardTitle}>
            {t('detail.vsRoutesTitle')} ({httpRoutes.length})
          </div>
          <div className={styles.cardSub}>{t('detail.vsRoutesDesc')}</div>
        </div>
        <Button size="sm" onClick={() => setEditingIndex('new')}>
          <IconPlus size={14} />
          {t('detail.addRoute')}
        </Button>
      </div>

      {httpRoutes.length === 0 && (
        <Card className={styles.card}>
          <div className={styles.empty}>{t('detail.noHttpRoutes')}</div>
        </Card>
      )}

      {httpRoutes.map((route, rIdx) => {
        const dests = route.route ?? []
        const firstMatch = route.match?.[0]
        const uri = firstMatch?.uri?.prefix ?? firstMatch?.uri?.exact
        const headers = firstMatch?.headers
          ? Object.entries(firstMatch.headers)
          : []

        return (
          <Card key={rIdx} className={styles.card}>
            <div className={styles.cardHeader}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <Badge variant="outline" className={styles.badgeBlue}>
                  HTTP #{rIdx + 1}
                </Badge>
                <span className={styles.cardTitle}>
                  {route.name || `route-${rIdx + 1}`}
                </span>
                {uri && (
                  <Badge variant="secondary" className={styles.mono}>
                    {uri}
                  </Badge>
                )}
                {headers.map(([k, v]) => (
                  <Badge
                    key={k}
                    variant="outline"
                    className={styles.badgePurple}
                  >
                    {k}={v.exact ?? v.prefix ?? v.regex}
                  </Badge>
                ))}
                {route.timeout && (
                  <Badge variant="outline">
                    <IconClock size={11} /> {route.timeout}
                  </Badge>
                )}
                {route.retries?.attempts && (
                  <Badge variant="outline">
                    <IconRefresh size={11} /> {route.retries.attempts}x
                    {route.retries.retryOn ? ` (${route.retries.retryOn})` : ''}
                  </Badge>
                )}
                {route.fault?.delay?.fixedDelay && (
                  <Badge variant="outline" className={styles.badgeAmber}>
                    <IconBolt size={11} /> delay {route.fault.delay.fixedDelay}
                  </Badge>
                )}
                {route.fault?.abort?.httpStatus && (
                  <Badge variant="outline" className={styles.badgeRed}>
                    <IconBolt size={11} /> abort {route.fault.abort.httpStatus}
                  </Badge>
                )}
              </div>
              <div className={styles.actions}>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setEditingIndex(rIdx)}
                >
                  <IconEdit size={13} />
                  {t('common.edit')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={saving}
                  onClick={() => void handleDeleteRoute(rIdx)}
                >
                  <IconTrash size={13} />
                </Button>
              </div>
            </div>

            <div className={styles.cardBody}>
              <div className={styles.weightBar}>
                {dests.map((d, dIdx) => {
                  const w =
                    d.weight ?? Math.round(100 / Math.max(1, dests.length))
                  return (
                    <div
                      key={dIdx}
                      style={{
                        width: `${w}%`,
                        background: BAR_COLORS[dIdx % BAR_COLORS.length],
                      }}
                    />
                  )
                })}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {dests.map((d, dIdx) => {
                  const w =
                    d.weight ?? Math.round(100 / Math.max(1, dests.length))
                  const subsets =
                    availableSubsets.get(
                      normalizeHost(d.destination.host, ns)
                    ) ?? []
                  const missing =
                    Boolean(d.destination.subset) &&
                    !subsets.includes(d.destination.subset!)

                  return (
                    <div key={dIdx} className={styles.routeSummaryRow}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          flexWrap: 'wrap',
                        }}
                      >
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            background: BAR_COLORS[dIdx % BAR_COLORS.length],
                          }}
                        />
                        <span className={styles.mono}>
                          {shortHost(d.destination.host)}
                        </span>
                        {d.destination.subset && (
                          <Badge
                            variant="outline"
                            className={
                              missing ? styles.badgeRed : styles.badgeGreen
                            }
                          >
                            {missing && <IconAlertTriangle size={11} />}
                            {d.destination.subset}
                            {missing ? ' (missing)' : ''}
                          </Badge>
                        )}
                      </div>
                      <span className={styles.mono} style={{ fontWeight: 600 }}>
                        {w}%
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          </Card>
        )
      })}

      {dialogInitial && (
        <RouteEditDialog
          key={String(editingIndex)}
          open={editingIndex !== null}
          onOpenChange={(open) => {
            if (!open) setEditingIndex(null)
          }}
          initial={dialogInitial}
          isNew={editingIndex === 'new'}
          namespace={ns}
          defaultHost={defaultHost}
          availableSubsets={availableSubsets}
          saving={saving}
          onSubmit={handleSaveRoute}
        />
      )}
    </div>
  )
}

export default function VirtualServiceDetailPage() {
  const { namespace = 'default', name = '' } = useParams()
  const navigate = useNavigate()
  const { t } = useTranslation()

  const query = useResource<VirtualService>(
    istioResources.virtualservices,
    name,
    { namespace }
  )
  const drs = useResources<DestinationRule>(istioResources.destinationrules, {
    namespace: '_all',
  })

  return (
    <ResourceDetailShell
      resource={istioResources.virtualservices}
      resourceLabel="VirtualService"
      name={name}
      namespace={namespace}
      data={query.data}
      isLoading={query.isLoading}
      error={query.error}
      onRefresh={() => query.refetch()}
      onDeleted={() =>
        navigate(resolveResourcePath(istioResources.virtualservices))
      }
      tabs={[
        {
          value: 'overview',
          label: t('detail.tabOverview'),
          content: ({ resource, onRefresh }) => {
            const hosts = (resource.spec?.hosts ?? []).map(shortHost)
            const gateways = resource.spec?.gateways ?? ['mesh']
            const missingSubsets = (resource.spec?.http ?? []).flatMap((r) =>
              (r.route ?? []).flatMap((d) => {
                if (!d.destination.subset) return []
                const norm = normalizeHost(d.destination.host, namespace)
                const exists = (drs.data ?? []).some(
                  (dr) =>
                    dr.spec?.host &&
                    normalizeHost(dr.spec.host, dr.metadata.namespace) ===
                      norm &&
                    dr.spec.subsets?.some(
                      (s) => s.name === d.destination.subset
                    )
                )
                return exists
                  ? []
                  : [`${shortHost(norm)} / ${d.destination.subset}`]
              })
            )

            return (
              <ResourceOverview
                resource={istioResources.virtualservices}
                name={name}
                namespace={namespace}
                metadata={resource.metadata}
                relatedResources={null}
                fields={[
                  {
                    label: 'Hosts',
                    value: hosts.join(', ') || '*',
                    mono: true,
                  },
                  {
                    label: 'Gateways',
                    value: (
                      <div className={styles.actions}>
                        {gateways.map((gw) =>
                          gw === 'mesh' ? (
                            <Badge key={gw} variant="secondary">
                              mesh
                            </Badge>
                          ) : (
                            <ResourceLink
                              key={gw}
                              resource={istioResources.gateways}
                              namespace={
                                gw.includes('/') ? gw.split('/')[0] : namespace
                              }
                              name={gw.includes('/') ? gw.split('/')[1] : gw}
                              className={styles.link}
                            >
                              {gw}
                            </ResourceLink>
                          )
                        )}
                      </div>
                    ),
                  },
                  {
                    label: t('config.validation'),
                    value:
                      missingSubsets.length > 0 ? (
                        <Badge
                          variant="outline"
                          className={styles.badgeRed}
                          title={`Missing subset: ${missingSubsets.join(', ')}`}
                        >
                          <IconAlertTriangle size={12} />
                          {missingSubsets.length} missing subset
                        </Badge>
                      ) : (
                        <Badge variant="outline" className={styles.badgeGreen}>
                          OK
                        </Badge>
                      ),
                  },
                ]}
              >
                <VirtualServiceRoutesView
                  vs={resource}
                  destinationRules={drs.data ?? []}
                  onSaved={onRefresh}
                />
              </ResourceOverview>
            )
          },
        },
        {
          value: 'yaml',
          label: 'YAML',
          content: ({ resource, onRefresh }) => (
            <ResourceYaml
              value={resource}
              onSave={async (next) => {
                await updateResource(
                  istioResources.virtualservices,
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
              resource={istioResources.virtualservices}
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
              resource={istioResources.virtualservices}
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
