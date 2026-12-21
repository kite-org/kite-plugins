import { memo, useMemo, useState } from 'react'
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@kite-dev/plugin-sdk/ui'
import { Link } from 'react-router-dom'

import { AccessNotice, UsageBar } from '../components/charts'
import { sortRows, SortTh, useSortState } from '../components/sortable-table'
import { formatBytes, formatCores, formatInteger } from '../format'
import { useTranslation } from '../i18n'
import {
  classifyPrometheusError,
  CONTAINER_FILTER,
  parseVectorRows,
  usePromInstant,
  type DurationKey,
} from '../prometheus'
import styles from '../styles.module.css'

interface ResourcesTabProps {
  duration: DurationKey
  refreshMs: number
}

type RankMode = 'usage' | 'near-limit' | 'underutilized'

interface ThrottlingRow {
  namespace: string
  pod: string
  container: string
  value: number
}

type ThrottlingSortKey = 'pod' | 'namespace' | 'value'

const THROTTLING_GETTERS: Record<
  ThrottlingSortKey,
  (r: ThrottlingRow) => string | number
> = {
  pod: (r) => `${r.pod}/${r.container}`,
  namespace: (r) => r.namespace,
  value: (r) => r.value,
}

interface RestartRow {
  namespace: string
  pod: string
  container: string
  restarts: number
  oom: boolean
}

type RestartSortKey = 'pod' | 'namespace' | 'restarts' | 'oom'

const RESTART_GETTERS: Record<
  RestartSortKey,
  (r: RestartRow) => string | number | boolean
> = {
  pod: (r) => `${r.pod}/${r.container}`,
  namespace: (r) => r.namespace,
  restarts: (r) => r.restarts,
  oom: (r) => r.oom,
}

interface NamespaceRow {
  name: string
  cpuUsage: number
  cpuReq: number
  memUsage: number
  memReq: number
  pods: number
}

type NamespaceSortKey =
  'name' | 'cpuUsage' | 'cpuReq' | 'memUsage' | 'memReq' | 'pods'

const NS_SORT_GETTERS: Record<
  NamespaceSortKey,
  (r: NamespaceRow) => string | number
> = {
  name: (r) => r.name,
  cpuUsage: (r) => r.cpuUsage,
  cpuReq: (r) => r.cpuReq,
  memUsage: (r) => r.memUsage,
  memReq: (r) => r.memReq,
  pods: (r) => r.pods,
}

interface ContainerResourceRow {
  namespace: string
  pod: string
  container: string
  used: number
  request: number | null
  limit: number | null
  limitPct: number | null
  requestPct: number | null
}

type UsageSortKey = 'pod' | 'namespace' | 'used' | 'request' | 'limit'
type LimitSortKey = 'pod' | 'namespace' | 'used' | 'limit' | 'limitPct'
type ReqSortKey = 'pod' | 'namespace' | 'used' | 'request' | 'requestPct'

const USAGE_GETTERS: Record<
  UsageSortKey,
  (r: ContainerResourceRow) => string | number | null
> = {
  pod: (r) => `${r.pod}/${r.container}`,
  namespace: (r) => r.namespace,
  used: (r) => r.used,
  request: (r) => r.request,
  limit: (r) => r.limit,
}

const LIMIT_GETTERS: Record<
  LimitSortKey,
  (r: ContainerResourceRow) => string | number | null
> = {
  pod: (r) => `${r.pod}/${r.container}`,
  namespace: (r) => r.namespace,
  used: (r) => r.used,
  limit: (r) => r.limit,
  limitPct: (r) => r.limitPct,
}

const REQ_GETTERS: Record<
  ReqSortKey,
  (r: ContainerResourceRow) => string | number | null
> = {
  pod: (r) => `${r.pod}/${r.container}`,
  namespace: (r) => r.namespace,
  used: (r) => r.used,
  request: (r) => r.request,
  requestPct: (r) => r.requestPct,
}

const ThrottlingCard = memo(function ThrottlingCard({
  refreshMs,
}: {
  refreshMs: number
}) {
  const { t } = useTranslation()
  const throttleSort = useSortState<ThrottlingSortKey>('value', 'desc')
  const throttling = usePromInstant(
    `topk(10, (sum by (namespace, pod, container) (max by (namespace, pod, container, instance) (increase(container_cpu_cfs_throttled_periods_total{${CONTAINER_FILTER}}[5m]))) / clamp_min(sum by (namespace, pod, container) (max by (namespace, pod, container, instance) (increase(container_cpu_cfs_periods_total{${CONTAINER_FILTER}}[5m]))), 1)) * 100 > 1)`,
    { refreshInterval: refreshMs || undefined }
  )

  const rows = useMemo(() => {
    const parsed: ThrottlingRow[] = parseVectorRows(throttling.data).map(
      (r) => ({
        namespace: r.metric.namespace,
        pod: r.metric.pod,
        container: r.metric.container,
        value: r.value,
      })
    )
    return sortRows(parsed, throttleSort.sort, THROTTLING_GETTERS)
  }, [throttling.data, throttleSort.sort])

  return (
    <Card>
      <CardHeader>
        <CardTitle className={styles.chartTitle}>
          {t('resources.cpuThrottling')}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {throttling.isPending && rows.length === 0 ? (
          <div className={styles.chartSkeleton} />
        ) : throttling.error && rows.length === 0 ? (
          <div className={styles.emptyTable}>{throttling.error.message}</div>
        ) : rows.length === 0 ? (
          <div className={styles.emptyTable}>{t('resources.noThrottling')}</div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <SortTh
                    label="Pod / Container"
                    sortKey="pod"
                    sort={throttleSort.sort}
                    onToggle={throttleSort.toggle}
                    defaultDir="asc"
                  />
                  <SortTh
                    label={t('common.namespace')}
                    sortKey="namespace"
                    sort={throttleSort.sort}
                    onToggle={throttleSort.toggle}
                    defaultDir="asc"
                  />
                  <SortTh
                    label={t('resources.throttled')}
                    sortKey="value"
                    sort={throttleSort.sort}
                    onToggle={throttleSort.toggle}
                  />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.namespace}/${r.pod}/${r.container}`}>
                    <td>
                      <Link
                        to={`/pods/${encodeURIComponent(r.namespace)}/${encodeURIComponent(r.pod)}`}
                        className={styles.link}
                      >
                        {r.pod}
                      </Link>
                      <div className={styles.muted}>{r.container}</div>
                    </td>
                    <td>{r.namespace}</td>
                    <td>
                      <UsageBar percent={r.value} warnAt={25} critAt={50} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  )
})

const RestartsCard = memo(function RestartsCard({
  duration,
  refreshMs,
}: {
  duration: DurationKey
  refreshMs: number
}) {
  const { t } = useTranslation()
  const restartSort = useSortState<RestartSortKey>('restarts', 'desc')
  const queryOpts = { refreshInterval: refreshMs || undefined }

  const recentRestarts = usePromInstant(
    `topk(10, max by (namespace, pod, container) (increase(kube_pod_container_status_restarts_total[${duration}])) >= 0.5)`,
    queryOpts
  )
  const oomKilled = usePromInstant(
    `max by (namespace, pod, container) (kube_pod_container_status_last_terminated_reason{reason="OOMKilled"} == 1)`,
    queryOpts
  )

  const rows = useMemo(() => {
    const oomSet = new Set(
      parseVectorRows(oomKilled.data).map(
        (r) => `${r.metric.namespace}/${r.metric.pod}/${r.metric.container}`
      )
    )
    const map = new Map<string, RestartRow>()
    for (const r of parseVectorRows(recentRestarts.data)) {
      const key = `${r.metric.namespace}/${r.metric.pod}/${r.metric.container}`
      map.set(key, {
        namespace: r.metric.namespace,
        pod: r.metric.pod,
        container: r.metric.container,
        restarts: Math.round(r.value),
        oom: oomSet.has(key),
      })
    }
    for (const r of parseVectorRows(oomKilled.data)) {
      const key = `${r.metric.namespace}/${r.metric.pod}/${r.metric.container}`
      if (!map.has(key)) {
        map.set(key, {
          namespace: r.metric.namespace,
          pod: r.metric.pod,
          container: r.metric.container,
          restarts: 0,
          oom: true,
        })
      }
    }
    const top10 = Array.from(map.values())
      .sort((a, b) => b.restarts - a.restarts || Number(b.oom) - Number(a.oom))
      .slice(0, 10)
    return sortRows(top10, restartSort.sort, RESTART_GETTERS)
  }, [recentRestarts.data, oomKilled.data, restartSort.sort])

  const restartError = recentRestarts.error || oomKilled.error

  return (
    <Card>
      <CardHeader>
        <CardTitle className={styles.chartTitle}>
          {t('resources.restartsAndOom', { duration })}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {recentRestarts.isPending &&
        oomKilled.isPending &&
        rows.length === 0 ? (
          <div className={styles.chartSkeleton} />
        ) : restartError && rows.length === 0 ? (
          <div className={styles.emptyTable}>{restartError.message}</div>
        ) : rows.length === 0 ? (
          <div className={styles.emptyTable}>{t('resources.noRestarts')}</div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <SortTh
                    label="Pod / Container"
                    sortKey="pod"
                    sort={restartSort.sort}
                    onToggle={restartSort.toggle}
                    defaultDir="asc"
                  />
                  <SortTh
                    label={t('common.namespace')}
                    sortKey="namespace"
                    sort={restartSort.sort}
                    onToggle={restartSort.toggle}
                    defaultDir="asc"
                  />
                  <SortTh
                    label={t('resources.restarts')}
                    sortKey="restarts"
                    sort={restartSort.sort}
                    onToggle={restartSort.toggle}
                    align="right"
                  />
                  <SortTh
                    label={t('common.status')}
                    sortKey="oom"
                    sort={restartSort.sort}
                    onToggle={restartSort.toggle}
                  />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.namespace}/${r.pod}/${r.container}`}>
                    <td>
                      <Link
                        to={`/pods/${encodeURIComponent(r.namespace)}/${encodeURIComponent(r.pod)}`}
                        className={styles.link}
                      >
                        {r.pod}
                      </Link>
                      <div className={styles.muted}>{r.container}</div>
                    </td>
                    <td>{r.namespace}</td>
                    <td className={styles.alignRight}>
                      {formatInteger(r.restarts)}
                    </td>
                    <td>
                      {r.oom ? (
                        <Badge variant="destructive">OOMKilled</Badge>
                      ) : (
                        <Badge variant="secondary">
                          {t('resources.restarted')}
                        </Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  )
})

const MetricRankCard = memo(function MetricRankCard({
  title,
  allRows,
  formatValue,
  isLoading,
  error,
}: {
  title: string
  allRows: ContainerResourceRow[]
  formatValue: (v: number) => string
  isLoading: boolean
  error: Error | null
}) {
  const { t } = useTranslation()
  const [mode, setMode] = useState<RankMode>('usage')
  const usageSort = useSortState<UsageSortKey>('used', 'desc')
  const limitSort = useSortState<LimitSortKey>('limitPct', 'desc')
  const reqSort = useSortState<ReqSortKey>('requestPct', 'asc')

  const usageRows = useMemo(() => {
    const top10 = [...allRows].sort((a, b) => b.used - a.used).slice(0, 10)
    return sortRows(top10, usageSort.sort, USAGE_GETTERS)
  }, [allRows, usageSort.sort])

  const nearLimitRows = useMemo(() => {
    const top10 = allRows
      .filter((r) => r.limitPct !== null)
      .sort((a, b) => (b.limitPct ?? 0) - (a.limitPct ?? 0))
      .slice(0, 10)
    return sortRows(top10, limitSort.sort, LIMIT_GETTERS)
  }, [allRows, limitSort.sort])

  const underutilizedRows = useMemo(() => {
    const bottom10 = allRows
      .filter((r) => r.requestPct !== null)
      .sort((a, b) => (a.requestPct ?? 0) - (b.requestPct ?? 0))
      .slice(0, 10)
    return sortRows(bottom10, reqSort.sort, REQ_GETTERS)
  }, [allRows, reqSort.sort])

  const modes: Array<{ id: RankMode; label: string }> = [
    { id: 'usage', label: t('resources.modeUsage') },
    { id: 'near-limit', label: t('resources.modeNearLimit') },
    { id: 'underutilized', label: t('resources.modeUnderutilized') },
  ]

  const activeRows =
    mode === 'usage'
      ? usageRows
      : mode === 'near-limit'
        ? nearLimitRows
        : underutilizedRows

  return (
    <Card>
      <CardHeader>
        <div className={styles.chartHeader}>
          <CardTitle className={styles.chartTitle}>{title}</CardTitle>
          <div className={styles.durationGroup} role="group">
            {modes.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`${styles.durationBtn} ${
                  mode === m.id ? styles.durationBtnActive : ''
                }`}
                onClick={() => setMode(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {isLoading && activeRows.length === 0 ? (
          <div className={styles.chartSkeleton} />
        ) : error && activeRows.length === 0 ? (
          <div className={styles.emptyTable}>{error.message}</div>
        ) : activeRows.length === 0 ? (
          <div className={styles.emptyTable}>{t('common.noData')}</div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                {mode === 'usage' ? (
                  <tr>
                    <SortTh
                      label="Pod / Container"
                      sortKey="pod"
                      sort={usageSort.sort}
                      onToggle={usageSort.toggle}
                      defaultDir="asc"
                    />
                    <SortTh
                      label={t('common.namespace')}
                      sortKey="namespace"
                      sort={usageSort.sort}
                      onToggle={usageSort.toggle}
                      defaultDir="asc"
                    />
                    <SortTh
                      label={t('common.used')}
                      sortKey="used"
                      sort={usageSort.sort}
                      onToggle={usageSort.toggle}
                      align="right"
                    />
                    <SortTh
                      label="Request"
                      sortKey="request"
                      sort={usageSort.sort}
                      onToggle={usageSort.toggle}
                      align="right"
                    />
                    <SortTh
                      label={t('common.limit')}
                      sortKey="limit"
                      sort={usageSort.sort}
                      onToggle={usageSort.toggle}
                      align="right"
                    />
                  </tr>
                ) : mode === 'near-limit' ? (
                  <tr>
                    <SortTh
                      label="Pod / Container"
                      sortKey="pod"
                      sort={limitSort.sort}
                      onToggle={limitSort.toggle}
                      defaultDir="asc"
                    />
                    <SortTh
                      label={t('common.namespace')}
                      sortKey="namespace"
                      sort={limitSort.sort}
                      onToggle={limitSort.toggle}
                      defaultDir="asc"
                    />
                    <SortTh
                      label={t('common.used')}
                      sortKey="used"
                      sort={limitSort.sort}
                      onToggle={limitSort.toggle}
                      align="right"
                    />
                    <SortTh
                      label={t('common.limit')}
                      sortKey="limit"
                      sort={limitSort.sort}
                      onToggle={limitSort.toggle}
                      align="right"
                    />
                    <SortTh
                      label={t('resources.ofLimit')}
                      sortKey="limitPct"
                      sort={limitSort.sort}
                      onToggle={limitSort.toggle}
                    />
                  </tr>
                ) : (
                  <tr>
                    <SortTh
                      label="Pod / Container"
                      sortKey="pod"
                      sort={reqSort.sort}
                      onToggle={reqSort.toggle}
                      defaultDir="asc"
                    />
                    <SortTh
                      label={t('common.namespace')}
                      sortKey="namespace"
                      sort={reqSort.sort}
                      onToggle={reqSort.toggle}
                      defaultDir="asc"
                    />
                    <SortTh
                      label={t('common.used')}
                      sortKey="used"
                      sort={reqSort.sort}
                      onToggle={reqSort.toggle}
                      align="right"
                    />
                    <SortTh
                      label="Request"
                      sortKey="request"
                      sort={reqSort.sort}
                      onToggle={reqSort.toggle}
                      align="right"
                    />
                    <SortTh
                      label={t('resources.ofRequest')}
                      sortKey="requestPct"
                      sort={reqSort.sort}
                      onToggle={reqSort.toggle}
                      defaultDir="asc"
                    />
                  </tr>
                )}
              </thead>
              <tbody>
                {activeRows.map((r) => (
                  <tr key={`${r.namespace}/${r.pod}/${r.container}`}>
                    <td>
                      <Link
                        to={`/pods/${encodeURIComponent(r.namespace)}/${encodeURIComponent(r.pod)}`}
                        className={styles.link}
                      >
                        {r.pod}
                      </Link>
                      <div className={styles.muted}>{r.container}</div>
                    </td>
                    <td>{r.namespace}</td>
                    <td className={styles.alignRight}>{formatValue(r.used)}</td>
                    {mode === 'usage' ? (
                      <>
                        <td className={styles.alignRight}>
                          {r.request !== null ? formatValue(r.request) : '-'}
                        </td>
                        <td className={styles.alignRight}>
                          {r.limit !== null ? formatValue(r.limit) : '-'}
                        </td>
                      </>
                    ) : mode === 'near-limit' ? (
                      <>
                        <td className={styles.alignRight}>
                          {r.limit !== null ? formatValue(r.limit) : '-'}
                        </td>
                        <td>
                          <UsageBar
                            percent={r.limitPct}
                            warnAt={75}
                            critAt={90}
                          />
                        </td>
                      </>
                    ) : (
                      <>
                        <td className={styles.alignRight}>
                          {r.request !== null ? formatValue(r.request) : '-'}
                        </td>
                        <td>
                          <UsageBar
                            percent={r.requestPct}
                            warnAt={Infinity}
                            critAt={Infinity}
                          />
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  )
})

const NamespaceSummaryCard = memo(function NamespaceSummaryCard({
  cpuRows,
  memRows,
  refreshMs,
}: {
  cpuRows: ContainerResourceRow[]
  memRows: ContainerResourceRow[]
  refreshMs: number
}) {
  const { t } = useTranslation()
  const nsSort = useSortState<NamespaceSortKey>('memUsage', 'desc')
  const queryOpts = { refreshInterval: refreshMs || undefined }

  const nsCpuReq = usePromInstant(
    `sum by (namespace) (max by (namespace, pod, container) (kube_pod_container_resource_requests{resource="cpu"}) * on (namespace, pod) group_left() max by (namespace, pod) (kube_pod_status_phase{phase=~"Pending|Running"} == 1))`,
    queryOpts
  )
  const nsMemReq = usePromInstant(
    `sum by (namespace) (max by (namespace, pod, container) (kube_pod_container_resource_requests{resource="memory"}) * on (namespace, pod) group_left() max by (namespace, pod) (kube_pod_status_phase{phase=~"Pending|Running"} == 1))`,
    queryOpts
  )
  const nsPods = usePromInstant(
    `count by (namespace) (max by (namespace, pod) (kube_pod_status_phase{phase="Running"}) == 1)`,
    queryOpts
  )

  const namespaceRows = useMemo(() => {
    const map = new Map<string, NamespaceRow>()
    const ensure = (name: string) => {
      let row = map.get(name)
      if (!row) {
        row = { name, cpuUsage: 0, cpuReq: 0, memUsage: 0, memReq: 0, pods: 0 }
        map.set(name, row)
      }
      return row
    }
    for (const r of cpuRows) {
      if (r.namespace) ensure(r.namespace).cpuUsage += r.used
    }
    for (const r of memRows) {
      if (r.namespace) ensure(r.namespace).memUsage += r.used
    }
    for (const r of parseVectorRows(nsCpuReq.data)) {
      if (r.metric.namespace) ensure(r.metric.namespace).cpuReq = r.value
    }
    for (const r of parseVectorRows(nsMemReq.data)) {
      if (r.metric.namespace) ensure(r.metric.namespace).memReq = r.value
    }
    for (const r of parseVectorRows(nsPods.data)) {
      if (r.metric.namespace) ensure(r.metric.namespace).pods = r.value
    }
    return sortRows(Array.from(map.values()), nsSort.sort, NS_SORT_GETTERS)
  }, [cpuRows, memRows, nsCpuReq.data, nsMemReq.data, nsPods.data, nsSort.sort])

  return (
    <Card>
      <CardHeader>
        <CardTitle className={styles.chartTitle}>
          {t('cluster.topNamespaces')}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {namespaceRows.length === 0 ? (
          <div className={styles.emptyTable}>{t('common.noData')}</div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <SortTh
                    label={t('common.namespace')}
                    sortKey="name"
                    sort={nsSort.sort}
                    onToggle={nsSort.toggle}
                    defaultDir="asc"
                  />
                  <SortTh
                    label={t('common.cpuUsage')}
                    sortKey="cpuUsage"
                    sort={nsSort.sort}
                    onToggle={nsSort.toggle}
                    align="right"
                  />
                  <SortTh
                    label={t('common.cpuRequests')}
                    sortKey="cpuReq"
                    sort={nsSort.sort}
                    onToggle={nsSort.toggle}
                    align="right"
                  />
                  <SortTh
                    label={t('common.memoryUsage')}
                    sortKey="memUsage"
                    sort={nsSort.sort}
                    onToggle={nsSort.toggle}
                    align="right"
                  />
                  <SortTh
                    label={t('common.memoryRequests')}
                    sortKey="memReq"
                    sort={nsSort.sort}
                    onToggle={nsSort.toggle}
                    align="right"
                  />
                  <SortTh
                    label={t('common.runningPods')}
                    sortKey="pods"
                    sort={nsSort.sort}
                    onToggle={nsSort.toggle}
                    align="right"
                  />
                </tr>
              </thead>
              <tbody>
                {namespaceRows.map((ns) => (
                  <tr key={ns.name}>
                    <td>
                      <Link
                        to={`/namespaces/${encodeURIComponent(ns.name)}`}
                        className={styles.link}
                      >
                        {ns.name}
                      </Link>
                    </td>
                    <td className={styles.alignRight}>
                      {formatCores(ns.cpuUsage)}
                    </td>
                    <td className={styles.alignRight}>
                      {ns.cpuReq > 0 ? formatCores(ns.cpuReq) : '-'}
                    </td>
                    <td className={styles.alignRight}>
                      {formatBytes(ns.memUsage)}
                    </td>
                    <td className={styles.alignRight}>
                      {ns.memReq > 0 ? formatBytes(ns.memReq) : '-'}
                    </td>
                    <td className={styles.alignRight}>
                      {formatInteger(ns.pods)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  )
})

function buildContainerMap(
  rows: ReturnType<typeof parseVectorRows>
): Map<string, number> {
  const map = new Map<string, number>()
  for (const r of rows) {
    map.set(
      `${r.metric.namespace}/${r.metric.pod}/${r.metric.container}`,
      r.value
    )
  }
  return map
}

export const ResourcesTab = memo(function ResourcesTab({
  duration,
  refreshMs,
}: ResourcesTabProps) {
  const { t } = useTranslation()
  const queryOpts = { refreshInterval: refreshMs || undefined }

  const cpuUsage = usePromInstant(
    `max by (namespace, pod, container) (rate(container_cpu_usage_seconds_total{${CONTAINER_FILTER}}[5m]))`,
    queryOpts
  )
  const cpuLimits = usePromInstant(
    `max by (namespace, pod, container) (kube_pod_container_resource_limits{resource="cpu"}) > 0`,
    queryOpts
  )
  const cpuRequests = usePromInstant(
    `max by (namespace, pod, container) (kube_pod_container_resource_requests{resource="cpu"}) > 0`,
    queryOpts
  )

  const memUsage = usePromInstant(
    `max by (namespace, pod, container) (container_memory_working_set_bytes{${CONTAINER_FILTER}})`,
    queryOpts
  )
  const memLimits = usePromInstant(
    `max by (namespace, pod, container) (kube_pod_container_resource_limits{resource="memory"}) > 0`,
    queryOpts
  )
  const memRequests = usePromInstant(
    `max by (namespace, pod, container) (kube_pod_container_resource_requests{resource="memory"}) > 0`,
    queryOpts
  )

  const firstError = cpuUsage.error || memUsage.error
  const errorKind = classifyPrometheusError(firstError)

  const cpuRows = useMemo<ContainerResourceRow[]>(() => {
    const reqMap = buildContainerMap(parseVectorRows(cpuRequests.data))
    const limMap = buildContainerMap(parseVectorRows(cpuLimits.data))
    return parseVectorRows(cpuUsage.data).map((r) => {
      const key = `${r.metric.namespace}/${r.metric.pod}/${r.metric.container}`
      const request = reqMap.get(key) ?? null
      const limit = limMap.get(key) ?? null
      return {
        namespace: r.metric.namespace,
        pod: r.metric.pod,
        container: r.metric.container,
        used: r.value,
        request,
        limit,
        limitPct: limit && limit > 0 ? (r.value / limit) * 100 : null,
        requestPct: request && request > 0 ? (r.value / request) * 100 : null,
      }
    })
  }, [cpuUsage.data, cpuRequests.data, cpuLimits.data])

  const memRows = useMemo<ContainerResourceRow[]>(() => {
    const reqMap = buildContainerMap(parseVectorRows(memRequests.data))
    const limMap = buildContainerMap(parseVectorRows(memLimits.data))
    return parseVectorRows(memUsage.data).map((r) => {
      const key = `${r.metric.namespace}/${r.metric.pod}/${r.metric.container}`
      const request = reqMap.get(key) ?? null
      const limit = limMap.get(key) ?? null
      return {
        namespace: r.metric.namespace,
        pod: r.metric.pod,
        container: r.metric.container,
        used: r.value,
        request,
        limit,
        limitPct: limit && limit > 0 ? (r.value / limit) * 100 : null,
        requestPct: request && request > 0 ? (r.value / request) * 100 : null,
      }
    })
  }, [memUsage.data, memRequests.data, memLimits.data])

  if (
    errorKind === 'forbidden' ||
    errorKind === 'unavailable' ||
    (cpuUsage.error && memUsage.error)
  ) {
    return (
      <AccessNotice kind={errorKind ?? 'other'} message={firstError?.message} />
    )
  }

  return (
    <div className={styles.sectionStack}>
      <div className={styles.chartGrid}>
        <ThrottlingCard refreshMs={refreshMs} />
        <RestartsCard duration={duration} refreshMs={refreshMs} />
        <MetricRankCard
          title={t('resources.cpuRank')}
          allRows={cpuRows}
          formatValue={formatCores}
          isLoading={cpuUsage.isPending}
          error={cpuUsage.error}
        />
        <MetricRankCard
          title={t('resources.memoryRank')}
          allRows={memRows}
          formatValue={formatBytes}
          isLoading={memUsage.isPending}
          error={memUsage.error}
        />
      </div>

      <NamespaceSummaryCard
        cpuRows={cpuRows}
        memRows={memRows}
        refreshMs={refreshMs}
      />
    </div>
  )
})
