import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@kite-dev/plugin-sdk/ui'

import {
  AccessNotice,
  ChartCard,
  KpiCard,
  TimeSeriesChart,
  type SeriesConfig,
} from '../components/charts'
import { sortRows, SortTh, useSortState } from '../components/sortable-table'
import {
  formatBytes,
  formatDurationMs,
  formatInteger,
  formatPercent,
  formatRate,
  formatTTL,
} from '../format'
import { useTranslation } from '../i18n'
import {
  classifyPrometheusError,
  getDurationMeta,
  mergeMatrixSeries,
  parseMatrixSeries,
  parseScalarValue,
  parseVectorRows,
  usePromInstant,
  usePromRange,
  type DurationKey,
  type MatrixPoint,
} from '../prometheus'
import styles from '../styles.module.css'

type ComponentId =
  | 'apiserver'
  | 'etcd'
  | 'controller-manager'
  | 'scheduler'
  | 'coredns'
  | 'kubelet'
  | 'kube-proxy'

type SectionFilter = 'all' | ComponentId

interface ComponentHealth {
  up: number
  total: number
}

interface ControlPlaneTabProps {
  duration: DurationKey
  refreshMs: number
}

interface SectionProps {
  duration: DurationKey
  refreshMs: number
  showHeading: boolean
  solo: boolean
  health?: ComponentHealth
  onEmptyChange?: (id: ComponentId, empty: boolean) => void
}

const formatReqPerSec = (v: number) => formatRate(v, ' req/s')
const formatPerSec = (v: number) => formatRate(v, '/s')
const formatPercentInt = (v: number) => `${Math.round(v)}%`
const PERCENT_DOMAIN: [number, number] = [0, 100]

const STATUS_CODE_SERIES: SeriesConfig[] = [
  { key: 'c2xx', label: '2xx', color: 'hsl(142, 65%, 45%)' },
  { key: 'c4xx', label: '4xx', color: 'hsl(38, 92%, 50%)' },
  { key: 'c5xx', label: '5xx', color: 'hsl(0, 72%, 51%)' },
]
const WEBHOOK_SERIES: SeriesConfig[] = [
  { key: 'p99', label: 'Webhook P99', color: 'hsl(25, 90%, 52%)' },
]
const ETCD_P99_SERIES: SeriesConfig[] = [
  { key: 'p99', label: 'etcd P99', color: 'hsl(25, 90%, 52%)' },
]
const ETCD_FSYNC_SERIES: SeriesConfig[] = [
  { key: 'fsync', label: 'WAL fsync P99', color: 'hsl(0, 72%, 51%)' },
]
const CM_QUEUE_P99_SERIES: SeriesConfig[] = [
  { key: 'p99', label: 'Queue P99', color: 'hsl(262, 70%, 55%)' },
]
const SCHED_ATTEMPT_SERIES: SeriesConfig[] = [
  { key: 'scheduled', label: 'Scheduled', color: 'hsl(142, 65%, 45%)' },
  { key: 'unschedulable', label: 'Unschedulable', color: 'hsl(38, 92%, 50%)' },
  { key: 'error', label: 'Error', color: 'hsl(0, 72%, 51%)' },
]
const SCHED_PENDING_SERIES: SeriesConfig[] = [
  { key: 'active', label: 'Active', color: 'hsl(217, 78%, 52%)' },
  { key: 'backoff', label: 'Backoff', color: 'hsl(38, 92%, 50%)' },
  { key: 'unschedulable', label: 'Unschedulable', color: 'hsl(0, 72%, 51%)' },
]
const SCHED_P99_SERIES: SeriesConfig[] = [
  { key: 'p99', label: 'Schedule P99', color: 'hsl(262, 70%, 55%)' },
]
const DNS_QPS_SERIES: SeriesConfig[] = [
  { key: 'qps', label: 'QPS', color: 'hsl(142, 65%, 45%)' },
]
const DNS_RESP_SERIES: SeriesConfig[] = [
  { key: 'NOERROR', label: 'NOERROR', color: 'hsl(142, 65%, 45%)' },
  { key: 'NXDOMAIN', label: 'NXDOMAIN', color: 'hsl(38, 92%, 50%)' },
  { key: 'SERVFAIL', label: 'SERVFAIL', color: 'hsl(0, 72%, 51%)' },
]
const DNS_P99_SERIES: SeriesConfig[] = [
  { key: 'p99', label: 'DNS P99', color: 'hsl(262, 70%, 55%)' },
]
const PLEG_P99_SERIES: SeriesConfig[] = [
  { key: 'pleg', label: 'PLEG P99', color: 'hsl(217, 78%, 52%)' },
]
const POD_START_SERIES: SeriesConfig[] = [
  { key: 'start', label: 'Pod Start P99', color: 'hsl(262, 70%, 55%)' },
]

interface HotApiRow {
  resource: string
  verb: string
  qps: number
  p99: number | null
  errors: number
}

type HotApiSortKey = 'resource' | 'verb' | 'qps' | 'p99' | 'errors'

const HOT_API_GETTERS: Record<
  HotApiSortKey,
  (r: HotApiRow) => string | number | null
> = {
  resource: (r) => r.resource,
  verb: (r) => r.verb,
  qps: (r) => r.qps,
  p99: (r) => r.p99,
  errors: (r) => r.errors,
}

interface WorkqueueRow {
  name: string
  job: string
  depth: number
  retries: number
}

type WorkqueueSortKey = 'name' | 'job' | 'depth' | 'retries'

const WORKQUEUE_GETTERS: Record<
  WorkqueueSortKey,
  (r: WorkqueueRow) => string | number
> = {
  name: (r) => r.name,
  job: (r) => r.job,
  depth: (r) => r.depth,
  retries: (r) => r.retries,
}

function classifyJob(job: string): ComponentId | null {
  const j = job.toLowerCase()
  if (j === 'kubernetes' || j.includes('apiserver')) return 'apiserver'
  if (j.includes('etcd')) return 'etcd'
  if (j.includes('controller-manager')) return 'controller-manager'
  if (j.includes('scheduler')) return 'scheduler'
  if (j.includes('coredns') || j.includes('kube-dns')) return 'coredns'
  if (j.includes('kubelet')) return 'kubelet'
  if (j.includes('kube-proxy')) return 'kube-proxy'
  return null
}

function groupByLabel(
  series: ReturnType<typeof parseMatrixSeries>,
  labelName: string
): Record<string, MatrixPoint[]> {
  const map: Record<string, MatrixPoint[]> = {}
  for (const s of series) {
    const k = s.metric[labelName]
    if (k) map[k] = s.points
  }
  return map
}

function isTargetConfirmedDown(health: ComponentHealth | undefined): boolean {
  return Boolean(health && health.total > 0 && health.up === 0)
}

function useReportEmpty(
  id: ComponentId,
  isEmpty: boolean,
  onEmptyChange?: (id: ComponentId, empty: boolean) => void
) {
  useEffect(() => {
    onEmptyChange?.(id, isEmpty)
  }, [id, isEmpty, onEmptyChange])
}

function ComponentEmptyNotice({
  component,
  health,
  hint,
}: {
  component: string
  health?: ComponentHealth
  hint: string
}) {
  const { t } = useTranslation()
  const isDown = Boolean(health && health.total > 0 && health.up === 0)
  return (
    <div className={styles.noticeCard}>
      <h3 className={styles.noticeTitle}>
        {isDown
          ? t('controlPlane.scrapeDownTitle', {
              component,
              up: health!.up,
              total: health!.total,
            })
          : t('controlPlane.componentNoDataTitle', { component })}
      </h3>
      <p className={styles.noticeText}>
        {isDown
          ? t('controlPlane.scrapeDownDesc', { hint })
          : t('controlPlane.componentNoDataDesc', { hint })}
      </p>
    </div>
  )
}

const ControlPlaneKpis = memo(function ControlPlaneKpis({
  refreshMs,
  apiUp,
  etcdDirectUp,
  dnsUp,
  kubeletUp,
}: {
  refreshMs: number
  apiUp: boolean
  etcdDirectUp: boolean
  dnsUp: boolean
  kubeletUp: boolean
}) {
  const { t } = useTranslation()
  const apiOpts = { enabled: apiUp, refreshInterval: refreshMs || undefined }
  const etcdOpts = {
    enabled: apiUp || etcdDirectUp,
    refreshInterval: refreshMs || undefined,
  }
  const dnsOpts = { enabled: dnsUp, refreshInterval: refreshMs || undefined }
  const kubeletOpts = {
    enabled: kubeletUp,
    refreshInterval: refreshMs || undefined,
  }

  const apiCodes = usePromInstant(
    `sum by (code_class) (label_replace(rate(apiserver_request_total[5m]), "code_class", "\${1}xx", "code", "([0-9])[0-9]{2}"))`,
    apiOpts
  )
  const apiReadP99 = usePromInstant(
    `histogram_quantile(0.99, sum by (le) (rate(apiserver_request_duration_seconds_bucket{verb=~"GET|LIST"}[5m])))`,
    apiOpts
  )
  const apiWriteP99 = usePromInstant(
    `histogram_quantile(0.99, sum by (le) (rate(apiserver_request_duration_seconds_bucket{verb=~"POST|PUT|PATCH|DELETE"}[5m])))`,
    apiOpts
  )
  const etcdDbSize = usePromInstant(
    `max(etcd_mvcc_db_total_size_in_bytes) or max(apiserver_storage_size_bytes)`,
    etcdOpts
  )
  const etcdP99 = usePromInstant(
    `histogram_quantile(0.99, sum by (le) (rate(etcd_request_duration_seconds_bucket[5m])))`,
    etcdOpts
  )
  const etcdLeaderChanges = usePromInstant(
    `max(increase(etcd_server_leader_changes_seen_total[24h]))`,
    { enabled: etcdDirectUp, refreshInterval: refreshMs || undefined }
  )
  const dnsQps = usePromInstant(
    `sum(rate(coredns_dns_requests_total[5m]))`,
    dnsOpts
  )
  const dnsCacheHit = usePromInstant(
    `(sum(rate(coredns_cache_hits_total[5m])) / ((sum(rate(coredns_cache_hits_total[5m])) + sum(rate(coredns_cache_misses_total[5m]))) > 0)) * 100`,
    dnsOpts
  )
  const plegP99 = usePromInstant(
    `histogram_quantile(0.99, sum by (le) (rate(kubelet_pleg_relist_duration_seconds_bucket[5m])))`,
    kubeletOpts
  )
  const certTtl = usePromInstant(
    `min(kubelet_certificate_manager_client_ttl_seconds)`,
    kubeletOpts
  )

  const codeMap = useMemo(() => {
    const m: Record<string, number> = {}
    for (const r of parseVectorRows(apiCodes.data)) {
      if (r.metric.code_class) m[r.metric.code_class] = r.value
    }
    return m
  }, [apiCodes.data])

  const apiTotal =
    (codeMap['2xx'] ?? 0) +
    (codeMap['3xx'] ?? 0) +
    (codeMap['4xx'] ?? 0) +
    (codeMap['5xx'] ?? 0)
  const hasApi = Object.keys(codeMap).length > 0
  const readP99Val = parseScalarValue(apiReadP99.data)
  const writeP99Val = parseScalarValue(apiWriteP99.data)
  const dbSizeVal = parseScalarValue(etcdDbSize.data)
  const etcdP99Val = parseScalarValue(etcdP99.data)
  const leaderChangesVal = parseScalarValue(etcdLeaderChanges.data)
  const dnsQpsVal = parseScalarValue(dnsQps.data)
  const dnsHitVal = parseScalarValue(dnsCacheHit.data)
  const plegVal = parseScalarValue(plegP99.data)
  const certTtlVal = parseScalarValue(certTtl.data)

  const hasAnyKpi =
    hasApi ||
    dbSizeVal !== null ||
    etcdP99Val !== null ||
    dnsQpsVal !== null ||
    plegVal !== null ||
    certTtlVal !== null

  if (!hasAnyKpi) return null

  return (
    <div className={styles.kpiGrid}>
      {hasApi && (
        <>
          <KpiCard
            label={t('controlPlane.apiQps')}
            value={formatRate(apiTotal, ' req/s')}
            sub={`4xx ${formatRate(codeMap['4xx'] ?? 0, '/s')} · 5xx ${formatRate(codeMap['5xx'] ?? 0, '/s')}`}
          />
          <KpiCard
            label={t('controlPlane.apiP99')}
            value={readP99Val !== null ? formatDurationMs(readP99Val) : '-'}
            sub={
              writeP99Val !== null
                ? `${t('controlPlane.writeP99')}: ${formatDurationMs(writeP99Val)}`
                : undefined
            }
          />
        </>
      )}
      {(dbSizeVal !== null || etcdP99Val !== null) && (
        <KpiCard
          label={t('controlPlane.etcdDbSize')}
          value={dbSizeVal !== null ? formatBytes(dbSizeVal) : '-'}
          sub={
            etcdP99Val !== null
              ? `P99 ${formatDurationMs(etcdP99Val)}${
                  leaderChangesVal !== null
                    ? ` · ${t('controlPlane.etcdLeaderChanges', { count: Math.round(leaderChangesVal) })}`
                    : ''
                }`
              : undefined
          }
        />
      )}
      {dnsQpsVal !== null && (
        <KpiCard
          label={t('controlPlane.dnsQps')}
          value={formatRate(dnsQpsVal, ' req/s')}
          sub={
            dnsHitVal !== null
              ? `${t('controlPlane.cacheHit')}: ${formatPercent(dnsHitVal)}`
              : undefined
          }
        />
      )}
      {(plegVal !== null || certTtlVal !== null) && (
        <KpiCard
          label={t('controlPlane.plegP99')}
          value={plegVal !== null ? formatDurationMs(plegVal) : '-'}
          sub={
            certTtlVal !== null
              ? `${t('controlPlane.certTtl')}: ${formatTTL(certTtlVal)}`
              : undefined
          }
        />
      )}
    </div>
  )
})

const ApiServerSection = memo(function ApiServerSection({
  duration,
  refreshMs,
  showHeading,
  solo,
  health,
  onEmptyChange,
}: SectionProps) {
  const { t } = useTranslation()
  const apiSort = useSortState<HotApiSortKey>('qps', 'desc')
  const win = getDurationMeta(duration)
  const rw = win.rateWindow
  const confirmedDown = isTargetConfirmedDown(health)
  const opts = {
    enabled: !confirmedDown,
    refreshInterval: refreshMs || undefined,
  }

  const apiCodes = usePromRange(
    `sum by (code_class) (label_replace(rate(apiserver_request_total[${rw}]), "code_class", "\${1}xx", "code", "([0-9])[0-9]{2}"))`,
    duration,
    opts
  )
  const apiReadP99 = usePromRange(
    `histogram_quantile(0.99, sum by (le) (rate(apiserver_request_duration_seconds_bucket{verb=~"GET|LIST"}[${rw}])))`,
    duration,
    opts
  )
  const apiWriteP99 = usePromRange(
    `histogram_quantile(0.99, sum by (le) (rate(apiserver_request_duration_seconds_bucket{verb=~"POST|PUT|PATCH|DELETE"}[${rw}])))`,
    duration,
    opts
  )
  const apiInflight = usePromRange(
    `sum by (request_kind) (apiserver_current_inflight_requests)`,
    duration,
    opts
  )
  const apiQueued = usePromRange(
    `sum(apiserver_flowcontrol_current_inqueue_requests)`,
    duration,
    opts
  )
  const apiWebhookP99 = usePromRange(
    `histogram_quantile(0.99, sum by (le) (rate(apiserver_admission_webhook_admission_duration_seconds_bucket[${rw}])))`,
    duration,
    opts
  )
  const hotApiQps = usePromInstant(
    `topk(10, sum by (resource, verb) (rate(apiserver_request_total{resource!=""}[5m])))`,
    opts
  )
  const hotApiP99 = usePromInstant(
    `histogram_quantile(0.99, sum by (resource, verb, le) (rate(apiserver_request_duration_seconds_bucket{resource!="",verb!~"WATCH|CONNECT"}[5m])))`,
    opts
  )
  const hotApiErr = usePromInstant(
    `sum by (resource, verb) (rate(apiserver_request_total{resource!="",code=~"[45].."}[5m]))`,
    opts
  )

  const apiCodeData = useMemo(() => {
    const byClass = groupByLabel(parseMatrixSeries(apiCodes.data), 'code_class')
    return mergeMatrixSeries({
      c2xx: byClass['2xx'],
      c4xx: byClass['4xx'],
      c5xx: byClass['5xx'],
    })
  }, [apiCodes.data])

  const apiLatencyData = useMemo(
    () =>
      mergeMatrixSeries({
        read: parseMatrixSeries(apiReadP99.data)[0]?.points,
        write: parseMatrixSeries(apiWriteP99.data)[0]?.points,
      }),
    [apiReadP99.data, apiWriteP99.data]
  )
  const latencySeries = useMemo<SeriesConfig[]>(
    () => [
      {
        key: 'read',
        label: t('controlPlane.readP99'),
        color: 'hsl(217, 78%, 52%)',
      },
      {
        key: 'write',
        label: t('controlPlane.writeP99'),
        color: 'hsl(262, 70%, 55%)',
      },
    ],
    [t]
  )

  const apiInflightData = useMemo(() => {
    const map = groupByLabel(
      parseMatrixSeries(apiInflight.data),
      'request_kind'
    )
    const queued = parseMatrixSeries(apiQueued.data)[0]?.points
    if (queued) map.queued = queued
    return mergeMatrixSeries(map)
  }, [apiInflight.data, apiQueued.data])
  const inflightSeries = useMemo<SeriesConfig[]>(
    () => [
      { key: 'readOnly', label: 'ReadOnly', color: 'hsl(217, 78%, 52%)' },
      { key: 'mutating', label: 'Mutating', color: 'hsl(38, 92%, 50%)' },
      {
        key: 'queued',
        label: t('controlPlane.apfQueued'),
        color: 'hsl(0, 72%, 51%)',
        dashed: true,
      },
    ],
    [t]
  )

  const apiWebhookData = useMemo(
    () =>
      mergeMatrixSeries({
        p99: parseMatrixSeries(apiWebhookP99.data)[0]?.points,
      }),
    [apiWebhookP99.data]
  )

  const hotApiRows = useMemo(() => {
    const p99Map = new Map<string, number>()
    for (const r of parseVectorRows(hotApiP99.data)) {
      p99Map.set(`${r.metric.resource}/${r.metric.verb}`, r.value)
    }
    const errMap = new Map<string, number>()
    for (const r of parseVectorRows(hotApiErr.data)) {
      errMap.set(`${r.metric.resource}/${r.metric.verb}`, r.value)
    }
    const rows: HotApiRow[] = parseVectorRows(hotApiQps.data).map((r) => {
      const key = `${r.metric.resource}/${r.metric.verb}`
      return {
        resource: r.metric.resource,
        verb: r.metric.verb,
        qps: r.value,
        p99: p99Map.get(key) ?? null,
        errors: errMap.get(key) ?? 0,
      }
    })
    return sortRows(rows, apiSort.sort, HOT_API_GETTERS)
  }, [hotApiQps.data, hotApiP99.data, hotApiErr.data, apiSort.sort])

  const hasData =
    apiCodeData.length > 0 ||
    apiLatencyData.length > 0 ||
    apiInflightData.length > 0 ||
    apiWebhookData.length > 0 ||
    hotApiRows.length > 0
  const anyPending =
    apiCodes.isPending ||
    apiReadP99.isPending ||
    apiWriteP99.isPending ||
    apiInflight.isPending ||
    hotApiQps.isPending
  const anyError =
    apiCodes.error ||
    apiReadP99.error ||
    apiWriteP99.error ||
    apiInflight.error ||
    hotApiQps.error
  const isEmpty = confirmedDown || (!anyPending && !hasData && !anyError)
  useReportEmpty('apiserver', isEmpty, onEmptyChange)

  if (isEmpty) {
    return solo ? (
      <ComponentEmptyNotice
        component="API Server"
        health={health}
        hint="apiserver_request_total"
      />
    ) : null
  }

  return (
    <>
      {showHeading && <h2 className={styles.sectionHeading}>API Server</h2>}
      <div className={styles.chartGrid}>
        <ChartCard
          title={t('controlPlane.apiRequests')}
          isLoading={apiCodes.isPending}
          error={apiCodes.error}
          isEmpty={apiCodeData.length === 0}
        >
          <TimeSeriesChart
            data={apiCodeData}
            multiDay={win.multiDay}
            valueFormatter={formatReqPerSec}
            series={STATUS_CODE_SERIES}
          />
        </ChartCard>

        <ChartCard
          title={t('controlPlane.apiLatency')}
          isLoading={apiReadP99.isPending && apiWriteP99.isPending}
          error={
            apiLatencyData.length === 0
              ? apiReadP99.error || apiWriteP99.error
              : null
          }
          isEmpty={apiLatencyData.length === 0}
        >
          <TimeSeriesChart
            data={apiLatencyData}
            multiDay={win.multiDay}
            variant="line"
            valueFormatter={formatDurationMs}
            series={latencySeries}
          />
        </ChartCard>

        <ChartCard
          title={t('controlPlane.apiInflight')}
          isLoading={apiInflight.isPending}
          error={
            apiInflightData.length === 0
              ? apiInflight.error || apiQueued.error
              : null
          }
          isEmpty={apiInflightData.length === 0}
        >
          <TimeSeriesChart
            data={apiInflightData}
            multiDay={win.multiDay}
            variant="line"
            valueFormatter={formatInteger}
            series={inflightSeries}
          />
        </ChartCard>

        {apiWebhookData.length > 0 && (
          <ChartCard
            title={t('controlPlane.webhookLatency')}
            isLoading={apiWebhookP99.isPending}
            error={apiWebhookP99.error}
            isEmpty={apiWebhookData.length === 0}
          >
            <TimeSeriesChart
              data={apiWebhookData}
              multiDay={win.multiDay}
              valueFormatter={formatDurationMs}
              series={WEBHOOK_SERIES}
            />
          </ChartCard>
        )}
      </div>

      {hotApiRows.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className={styles.chartTitle}>
              {t('controlPlane.hotApis')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <SortTh
                      label={t('controlPlane.resource')}
                      sortKey="resource"
                      sort={apiSort.sort}
                      onToggle={apiSort.toggle}
                      defaultDir="asc"
                    />
                    <SortTh
                      label="Verb"
                      sortKey="verb"
                      sort={apiSort.sort}
                      onToggle={apiSort.toggle}
                      defaultDir="asc"
                    />
                    <SortTh
                      label="QPS"
                      sortKey="qps"
                      sort={apiSort.sort}
                      onToggle={apiSort.toggle}
                      align="right"
                    />
                    <SortTh
                      label="P99"
                      sortKey="p99"
                      sort={apiSort.sort}
                      onToggle={apiSort.toggle}
                      align="right"
                    />
                    <SortTh
                      label={t('controlPlane.errRate')}
                      sortKey="errors"
                      sort={apiSort.sort}
                      onToggle={apiSort.toggle}
                      align="right"
                    />
                  </tr>
                </thead>
                <tbody>
                  {hotApiRows.map((r) => (
                    <tr key={`${r.resource}/${r.verb}`}>
                      <td className={styles.mono}>{r.resource}</td>
                      <td>
                        <Badge variant="secondary">{r.verb}</Badge>
                      </td>
                      <td className={styles.alignRight}>
                        {formatRate(r.qps, ' req/s')}
                      </td>
                      <td className={styles.alignRight}>
                        {r.p99 !== null ? formatDurationMs(r.p99) : '-'}
                      </td>
                      <td className={styles.alignRight}>
                        {r.errors > 0 ? formatRate(r.errors, '/s') : '0'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </>
  )
})

const EtcdSection = memo(function EtcdSection({
  duration,
  refreshMs,
  showHeading,
  solo,
  health,
  apiUp,
  onEmptyChange,
}: SectionProps & { apiUp: boolean }) {
  const { t } = useTranslation()
  const win = getDurationMeta(duration)
  const rw = win.rateWindow
  const directEtcdUp = !isTargetConfirmedDown(health)
  const opts = {
    enabled: apiUp || directEtcdUp,
    refreshInterval: refreshMs || undefined,
  }

  const etcdReadOps = usePromRange(
    `sum(rate(etcd_requests_total{operation=~"get.*|list.*|count"}[${rw}]))`,
    duration,
    opts
  )
  const etcdWriteOps = usePromRange(
    `sum(rate(etcd_requests_total{operation=~"create|update|delete|patch"}[${rw}]))`,
    duration,
    opts
  )
  const etcdErrors = usePromRange(
    `sum(rate(etcd_request_errors_total[${rw}]))`,
    duration,
    opts
  )
  const etcdReqP99 = usePromRange(
    `histogram_quantile(0.99, sum by (le) (rate(etcd_request_duration_seconds_bucket[${rw}])))`,
    duration,
    opts
  )
  const etcdFsyncP99 = usePromRange(
    `histogram_quantile(0.99, sum by (le) (rate(etcd_disk_wal_fsync_duration_seconds_bucket[${rw}])))`,
    duration,
    { enabled: directEtcdUp, refreshInterval: refreshMs || undefined }
  )

  const etcdOpsData = useMemo(
    () =>
      mergeMatrixSeries({
        read: parseMatrixSeries(etcdReadOps.data)[0]?.points,
        write: parseMatrixSeries(etcdWriteOps.data)[0]?.points,
        errors: parseMatrixSeries(etcdErrors.data)[0]?.points,
      }),
    [etcdReadOps.data, etcdWriteOps.data, etcdErrors.data]
  )
  const opsSeries = useMemo<SeriesConfig[]>(
    () => [
      { key: 'read', label: t('common.read'), color: 'hsl(217, 78%, 52%)' },
      { key: 'write', label: t('common.write'), color: 'hsl(262, 70%, 55%)' },
      { key: 'errors', label: t('nodes.errors'), color: 'hsl(0, 72%, 51%)' },
    ],
    [t]
  )
  const etcdReqP99Data = useMemo(
    () =>
      mergeMatrixSeries({
        p99: parseMatrixSeries(etcdReqP99.data)[0]?.points,
      }),
    [etcdReqP99.data]
  )
  const etcdFsyncData = useMemo(
    () =>
      mergeMatrixSeries({
        fsync: parseMatrixSeries(etcdFsyncP99.data)[0]?.points,
      }),
    [etcdFsyncP99.data]
  )

  const hasData =
    etcdOpsData.length > 0 ||
    etcdReqP99Data.length > 0 ||
    etcdFsyncData.length > 0
  const anyPending =
    etcdReadOps.isPending ||
    etcdWriteOps.isPending ||
    etcdReqP99.isPending ||
    (directEtcdUp && etcdFsyncP99.isPending)
  const anyError =
    etcdReadOps.error ||
    etcdWriteOps.error ||
    etcdErrors.error ||
    etcdReqP99.error
  const isEmpty =
    (!apiUp && !directEtcdUp) || (!anyPending && !hasData && !anyError)
  useReportEmpty('etcd', isEmpty, onEmptyChange)

  if (isEmpty) {
    return solo ? (
      <ComponentEmptyNotice
        component="etcd"
        health={health}
        hint="--listen-metrics-urls=http://0.0.0.0:2381"
      />
    ) : null
  }

  return (
    <>
      {showHeading && <h2 className={styles.sectionHeading}>etcd</h2>}
      <div className={styles.chartGrid}>
        <ChartCard
          title={t('controlPlane.etcdOps')}
          isLoading={etcdReadOps.isPending && etcdWriteOps.isPending}
          error={
            etcdOpsData.length === 0
              ? etcdReadOps.error || etcdWriteOps.error || etcdErrors.error
              : null
          }
          isEmpty={etcdOpsData.length === 0}
        >
          <TimeSeriesChart
            data={etcdOpsData}
            multiDay={win.multiDay}
            valueFormatter={formatReqPerSec}
            series={opsSeries}
          />
        </ChartCard>

        <ChartCard
          title={t('controlPlane.etcdLatency')}
          isLoading={etcdReqP99.isPending}
          error={etcdReqP99.error}
          isEmpty={etcdReqP99Data.length === 0}
        >
          <TimeSeriesChart
            data={etcdReqP99Data}
            multiDay={win.multiDay}
            valueFormatter={formatDurationMs}
            series={ETCD_P99_SERIES}
          />
        </ChartCard>

        {etcdFsyncData.length > 0 && (
          <ChartCard
            title={t('controlPlane.etcdWalFsync')}
            isLoading={etcdFsyncP99.isPending}
            error={etcdFsyncP99.error}
            isEmpty={etcdFsyncData.length === 0}
          >
            <TimeSeriesChart
              data={etcdFsyncData}
              multiDay={win.multiDay}
              valueFormatter={formatDurationMs}
              series={ETCD_FSYNC_SERIES}
            />
          </ChartCard>
        )}
      </div>
    </>
  )
})

const ControllerManagerSection = memo(function ControllerManagerSection({
  duration,
  refreshMs,
  showHeading,
  solo,
  health,
  onEmptyChange,
}: SectionProps) {
  const { t } = useTranslation()
  const win = getDurationMeta(duration)
  const rw = win.rateWindow
  const confirmedDown = isTargetConfirmedDown(health)
  const opts = {
    enabled: !confirmedDown,
    refreshInterval: refreshMs || undefined,
  }

  const cmWqDepth = usePromRange(
    `sum(workqueue_depth{job=~".*controller-manager.*"})`,
    duration,
    opts
  )
  const cmWqAdds = usePromRange(
    `sum(rate(workqueue_adds_total{job=~".*controller-manager.*"}[${rw}]))`,
    duration,
    opts
  )
  const cmWqRetries = usePromRange(
    `sum(rate(workqueue_retries_total{job=~".*controller-manager.*"}[${rw}]))`,
    duration,
    opts
  )
  const cmWqLatencyP99 = usePromRange(
    `histogram_quantile(0.99, sum by (le) (rate(workqueue_queue_duration_seconds_bucket{job=~".*controller-manager.*"}[${rw}])))`,
    duration,
    opts
  )
  const cmApiCodes = usePromRange(
    `sum by (code_class) (label_replace(rate(rest_client_requests_total{job=~".*controller-manager.*"}[${rw}]), "code_class", "\${1}xx", "code", "([0-9])[0-9]{2}"))`,
    duration,
    opts
  )

  const depthData = useMemo(
    () =>
      mergeMatrixSeries({
        depth: parseMatrixSeries(cmWqDepth.data)[0]?.points,
      }),
    [cmWqDepth.data]
  )
  const rateData = useMemo(
    () =>
      mergeMatrixSeries({
        adds: parseMatrixSeries(cmWqAdds.data)[0]?.points,
        retries: parseMatrixSeries(cmWqRetries.data)[0]?.points,
      }),
    [cmWqAdds.data, cmWqRetries.data]
  )
  const latencyData = useMemo(
    () =>
      mergeMatrixSeries({
        p99: parseMatrixSeries(cmWqLatencyP99.data)[0]?.points,
      }),
    [cmWqLatencyP99.data]
  )
  const apiData = useMemo(() => {
    const byClass = groupByLabel(
      parseMatrixSeries(cmApiCodes.data),
      'code_class'
    )
    return mergeMatrixSeries({
      c2xx: byClass['2xx'],
      c4xx: byClass['4xx'],
      c5xx: byClass['5xx'],
    })
  }, [cmApiCodes.data])

  const depthSeries = useMemo<SeriesConfig[]>(
    () => [
      {
        key: 'depth',
        label: t('controlPlane.depth'),
        color: 'hsl(217, 78%, 52%)',
      },
    ],
    [t]
  )
  const rateSeries = useMemo<SeriesConfig[]>(
    () => [
      {
        key: 'adds',
        label: t('controlPlane.adds'),
        color: 'hsl(142, 65%, 45%)',
      },
      {
        key: 'retries',
        label: t('controlPlane.retries'),
        color: 'hsl(0, 72%, 51%)',
      },
    ],
    [t]
  )

  const hasData =
    depthData.length > 0 ||
    rateData.length > 0 ||
    latencyData.length > 0 ||
    apiData.length > 0
  const anyPending =
    cmWqDepth.isPending ||
    cmWqAdds.isPending ||
    cmWqLatencyP99.isPending ||
    cmApiCodes.isPending
  const anyError =
    cmWqDepth.error ||
    cmWqAdds.error ||
    cmWqRetries.error ||
    cmWqLatencyP99.error ||
    cmApiCodes.error
  const isEmpty = confirmedDown || (!anyPending && !hasData && !anyError)
  useReportEmpty('controller-manager', isEmpty, onEmptyChange)

  if (isEmpty) {
    return solo ? (
      <ComponentEmptyNotice
        component="Controller Manager"
        health={health}
        hint="--bind-address=0.0.0.0 (port 10257)"
      />
    ) : null
  }

  return (
    <>
      {showHeading && (
        <h2 className={styles.sectionHeading}>Controller Manager</h2>
      )}
      <div className={styles.chartGrid}>
        <ChartCard
          title={t('controlPlane.cmWorkqueueDepth')}
          isLoading={cmWqDepth.isPending}
          error={cmWqDepth.error}
          isEmpty={depthData.length === 0}
        >
          <TimeSeriesChart
            data={depthData}
            multiDay={win.multiDay}
            valueFormatter={formatInteger}
            series={depthSeries}
          />
        </ChartCard>

        <ChartCard
          title={t('controlPlane.cmWorkqueueRate')}
          isLoading={cmWqAdds.isPending && cmWqRetries.isPending}
          error={
            rateData.length === 0 ? cmWqAdds.error || cmWqRetries.error : null
          }
          isEmpty={rateData.length === 0}
        >
          <TimeSeriesChart
            data={rateData}
            multiDay={win.multiDay}
            variant="line"
            valueFormatter={formatPerSec}
            series={rateSeries}
          />
        </ChartCard>

        <ChartCard
          title={t('controlPlane.cmWorkqueueLatency')}
          isLoading={cmWqLatencyP99.isPending}
          error={cmWqLatencyP99.error}
          isEmpty={latencyData.length === 0}
        >
          <TimeSeriesChart
            data={latencyData}
            multiDay={win.multiDay}
            valueFormatter={formatDurationMs}
            series={CM_QUEUE_P99_SERIES}
          />
        </ChartCard>

        <ChartCard
          title={t('controlPlane.clientRequests', {
            component: 'Controller Manager',
          })}
          isLoading={cmApiCodes.isPending}
          error={cmApiCodes.error}
          isEmpty={apiData.length === 0}
        >
          <TimeSeriesChart
            data={apiData}
            multiDay={win.multiDay}
            valueFormatter={formatReqPerSec}
            series={STATUS_CODE_SERIES}
          />
        </ChartCard>
      </div>
    </>
  )
})

const SchedulerSection = memo(function SchedulerSection({
  duration,
  refreshMs,
  showHeading,
  solo,
  health,
  onEmptyChange,
}: SectionProps) {
  const { t } = useTranslation()
  const win = getDurationMeta(duration)
  const rw = win.rateWindow
  const confirmedDown = isTargetConfirmedDown(health)
  const opts = {
    enabled: !confirmedDown,
    refreshInterval: refreshMs || undefined,
  }

  const schedAttempts = usePromRange(
    `sum by (result) (rate(scheduler_schedule_attempts_total[${rw}]))`,
    duration,
    opts
  )
  const schedPending = usePromRange(
    `sum by (queue) (scheduler_pending_pods)`,
    duration,
    opts
  )
  const schedLatencyP99 = usePromRange(
    `histogram_quantile(0.99, sum by (le) (rate(scheduler_scheduling_attempt_duration_seconds_bucket[${rw}]))) or histogram_quantile(0.99, sum by (le) (rate(scheduler_e2e_scheduling_duration_seconds_bucket[${rw}])))`,
    duration,
    opts
  )
  const schedApiCodes = usePromRange(
    `sum by (code_class) (label_replace(rate(rest_client_requests_total{job=~".*scheduler.*"}[${rw}]), "code_class", "\${1}xx", "code", "([0-9])[0-9]{2}"))`,
    duration,
    opts
  )

  const attemptsData = useMemo(
    () =>
      mergeMatrixSeries(
        groupByLabel(parseMatrixSeries(schedAttempts.data), 'result')
      ),
    [schedAttempts.data]
  )
  const pendingData = useMemo(
    () =>
      mergeMatrixSeries(
        groupByLabel(parseMatrixSeries(schedPending.data), 'queue')
      ),
    [schedPending.data]
  )
  const latencyData = useMemo(
    () =>
      mergeMatrixSeries({
        p99: parseMatrixSeries(schedLatencyP99.data)[0]?.points,
      }),
    [schedLatencyP99.data]
  )
  const apiData = useMemo(() => {
    const byClass = groupByLabel(
      parseMatrixSeries(schedApiCodes.data),
      'code_class'
    )
    return mergeMatrixSeries({
      c2xx: byClass['2xx'],
      c4xx: byClass['4xx'],
      c5xx: byClass['5xx'],
    })
  }, [schedApiCodes.data])

  const hasData =
    attemptsData.length > 0 ||
    pendingData.length > 0 ||
    latencyData.length > 0 ||
    apiData.length > 0
  const anyPending =
    schedAttempts.isPending ||
    schedPending.isPending ||
    schedLatencyP99.isPending ||
    schedApiCodes.isPending
  const anyError =
    schedAttempts.error ||
    schedPending.error ||
    schedLatencyP99.error ||
    schedApiCodes.error
  const isEmpty = confirmedDown || (!anyPending && !hasData && !anyError)
  useReportEmpty('scheduler', isEmpty, onEmptyChange)

  if (isEmpty) {
    return solo ? (
      <ComponentEmptyNotice
        component="Scheduler"
        health={health}
        hint="--bind-address=0.0.0.0 (port 10259)"
      />
    ) : null
  }

  return (
    <>
      {showHeading && <h2 className={styles.sectionHeading}>Scheduler</h2>}
      <div className={styles.chartGrid}>
        <ChartCard
          title={t('controlPlane.schedAttempts')}
          isLoading={schedAttempts.isPending}
          error={schedAttempts.error}
          isEmpty={attemptsData.length === 0}
        >
          <TimeSeriesChart
            data={attemptsData}
            multiDay={win.multiDay}
            variant="line"
            valueFormatter={formatPerSec}
            series={SCHED_ATTEMPT_SERIES}
          />
        </ChartCard>

        <ChartCard
          title={t('controlPlane.schedPending')}
          isLoading={schedPending.isPending}
          error={schedPending.error}
          isEmpty={pendingData.length === 0}
        >
          <TimeSeriesChart
            data={pendingData}
            multiDay={win.multiDay}
            variant="line"
            valueFormatter={formatInteger}
            series={SCHED_PENDING_SERIES}
          />
        </ChartCard>

        <ChartCard
          title={t('controlPlane.schedLatency')}
          isLoading={schedLatencyP99.isPending}
          error={schedLatencyP99.error}
          isEmpty={latencyData.length === 0}
        >
          <TimeSeriesChart
            data={latencyData}
            multiDay={win.multiDay}
            valueFormatter={formatDurationMs}
            series={SCHED_P99_SERIES}
          />
        </ChartCard>

        <ChartCard
          title={t('controlPlane.clientRequests', { component: 'Scheduler' })}
          isLoading={schedApiCodes.isPending}
          error={schedApiCodes.error}
          isEmpty={apiData.length === 0}
        >
          <TimeSeriesChart
            data={apiData}
            multiDay={win.multiDay}
            valueFormatter={formatReqPerSec}
            series={STATUS_CODE_SERIES}
          />
        </ChartCard>
      </div>
    </>
  )
})

const CoreDnsSection = memo(function CoreDnsSection({
  duration,
  refreshMs,
  showHeading,
  solo,
  health,
  onEmptyChange,
}: SectionProps) {
  const { t } = useTranslation()
  const win = getDurationMeta(duration)
  const rw = win.rateWindow
  const confirmedDown = isTargetConfirmedDown(health)
  const opts = {
    enabled: !confirmedDown,
    refreshInterval: refreshMs || undefined,
  }

  const dnsQps = usePromRange(
    `sum(rate(coredns_dns_requests_total[${rw}]))`,
    duration,
    opts
  )
  const dnsResponses = usePromRange(
    `sum by (rcode) (rate(coredns_dns_responses_total{rcode=~"NOERROR|NXDOMAIN|SERVFAIL"}[${rw}]))`,
    duration,
    opts
  )
  const dnsP99 = usePromRange(
    `histogram_quantile(0.99, sum by (le) (rate(coredns_dns_request_duration_seconds_bucket[${rw}])))`,
    duration,
    opts
  )
  const dnsCacheHit = usePromRange(
    `(sum(rate(coredns_cache_hits_total[${rw}])) / ((sum(rate(coredns_cache_hits_total[${rw}])) + sum(rate(coredns_cache_misses_total[${rw}]))) > 0)) * 100`,
    duration,
    opts
  )

  const qpsData = useMemo(
    () => mergeMatrixSeries({ qps: parseMatrixSeries(dnsQps.data)[0]?.points }),
    [dnsQps.data]
  )
  const respData = useMemo(
    () =>
      mergeMatrixSeries(
        groupByLabel(parseMatrixSeries(dnsResponses.data), 'rcode')
      ),
    [dnsResponses.data]
  )
  const p99Data = useMemo(
    () => mergeMatrixSeries({ p99: parseMatrixSeries(dnsP99.data)[0]?.points }),
    [dnsP99.data]
  )
  const cacheHitData = useMemo(
    () =>
      mergeMatrixSeries({
        hit: parseMatrixSeries(dnsCacheHit.data)[0]?.points,
      }),
    [dnsCacheHit.data]
  )
  const cacheHitSeries = useMemo<SeriesConfig[]>(
    () => [
      {
        key: 'hit',
        label: t('controlPlane.cacheHit'),
        color: 'hsl(217, 78%, 52%)',
      },
    ],
    [t]
  )

  const hasData =
    qpsData.length > 0 ||
    respData.length > 0 ||
    p99Data.length > 0 ||
    cacheHitData.length > 0
  const anyPending =
    dnsQps.isPending ||
    dnsResponses.isPending ||
    dnsP99.isPending ||
    dnsCacheHit.isPending
  const anyError =
    dnsQps.error || dnsResponses.error || dnsP99.error || dnsCacheHit.error
  const isEmpty = confirmedDown || (!anyPending && !hasData && !anyError)
  useReportEmpty('coredns', isEmpty, onEmptyChange)

  if (isEmpty) {
    return solo ? (
      <ComponentEmptyNotice
        component="CoreDNS"
        health={health}
        hint="coredns_dns_requests_total (port 9153)"
      />
    ) : null
  }

  return (
    <>
      {showHeading && <h2 className={styles.sectionHeading}>CoreDNS</h2>}
      <div className={styles.chartGrid}>
        <ChartCard
          title={t('controlPlane.dnsTraffic')}
          isLoading={dnsQps.isPending}
          error={dnsQps.error}
          isEmpty={qpsData.length === 0}
        >
          <TimeSeriesChart
            data={qpsData}
            multiDay={win.multiDay}
            valueFormatter={formatReqPerSec}
            series={DNS_QPS_SERIES}
          />
        </ChartCard>

        <ChartCard
          title={t('controlPlane.dnsResponses')}
          isLoading={dnsResponses.isPending}
          error={dnsResponses.error}
          isEmpty={respData.length === 0}
        >
          <TimeSeriesChart
            data={respData}
            multiDay={win.multiDay}
            variant="line"
            valueFormatter={formatPerSec}
            series={DNS_RESP_SERIES}
          />
        </ChartCard>

        <ChartCard
          title={t('controlPlane.dnsLatency')}
          isLoading={dnsP99.isPending}
          error={dnsP99.error}
          isEmpty={p99Data.length === 0}
        >
          <TimeSeriesChart
            data={p99Data}
            multiDay={win.multiDay}
            valueFormatter={formatDurationMs}
            series={DNS_P99_SERIES}
          />
        </ChartCard>

        <ChartCard
          title={t('controlPlane.dnsCacheHit')}
          isLoading={dnsCacheHit.isPending}
          error={dnsCacheHit.error}
          isEmpty={cacheHitData.length === 0}
        >
          <TimeSeriesChart
            data={cacheHitData}
            multiDay={win.multiDay}
            valueFormatter={formatPercent}
            yAxisFormatter={formatPercentInt}
            yDomain={PERCENT_DOMAIN}
            series={cacheHitSeries}
          />
        </ChartCard>
      </div>
    </>
  )
})

const KubeletSection = memo(function KubeletSection({
  duration,
  refreshMs,
  showHeading,
  solo,
  health,
  onEmptyChange,
}: SectionProps) {
  const { t } = useTranslation()
  const win = getDurationMeta(duration)
  const rw = win.rateWindow
  const confirmedDown = isTargetConfirmedDown(health)
  const opts = {
    enabled: !confirmedDown,
    refreshInterval: refreshMs || undefined,
  }

  const kubeletPlegP99 = usePromRange(
    `histogram_quantile(0.99, sum by (le) (rate(kubelet_pleg_relist_duration_seconds_bucket[${rw}])))`,
    duration,
    opts
  )
  const kubeletCriOps = usePromRange(
    `sum(rate(kubelet_runtime_operations_total[${rw}]))`,
    duration,
    opts
  )
  const kubeletCriErr = usePromRange(
    `sum(rate(kubelet_runtime_operations_errors_total[${rw}]))`,
    duration,
    opts
  )
  const kubeletPodStartP99 = usePromRange(
    `histogram_quantile(0.99, sum by (le) (rate(kubelet_pod_start_duration_seconds_bucket[${rw}])))`,
    duration,
    opts
  )

  const plegData = useMemo(
    () =>
      mergeMatrixSeries({
        pleg: parseMatrixSeries(kubeletPlegP99.data)[0]?.points,
      }),
    [kubeletPlegP99.data]
  )
  const criData = useMemo(
    () =>
      mergeMatrixSeries({
        ops: parseMatrixSeries(kubeletCriOps.data)[0]?.points,
        errors: parseMatrixSeries(kubeletCriErr.data)[0]?.points,
      }),
    [kubeletCriOps.data, kubeletCriErr.data]
  )
  const criSeries = useMemo<SeriesConfig[]>(
    () => [
      {
        key: 'ops',
        label: t('controlPlane.criTotal'),
        color: 'hsl(142, 65%, 45%)',
      },
      { key: 'errors', label: t('nodes.errors'), color: 'hsl(0, 72%, 51%)' },
    ],
    [t]
  )
  const podStartData = useMemo(
    () =>
      mergeMatrixSeries({
        start: parseMatrixSeries(kubeletPodStartP99.data)[0]?.points,
      }),
    [kubeletPodStartP99.data]
  )

  const hasData =
    plegData.length > 0 || criData.length > 0 || podStartData.length > 0
  const anyPending =
    kubeletPlegP99.isPending ||
    kubeletCriOps.isPending ||
    kubeletPodStartP99.isPending
  const anyError =
    kubeletPlegP99.error ||
    kubeletCriOps.error ||
    kubeletCriErr.error ||
    kubeletPodStartP99.error
  const isEmpty = confirmedDown || (!anyPending && !hasData && !anyError)
  useReportEmpty('kubelet', isEmpty, onEmptyChange)

  if (isEmpty) {
    return solo ? (
      <ComponentEmptyNotice
        component="Kubelet"
        health={health}
        hint="kubelet_pleg_relist_duration_seconds_bucket (port 10250)"
      />
    ) : null
  }

  return (
    <>
      {showHeading && <h2 className={styles.sectionHeading}>Kubelet</h2>}
      <div className={styles.chartGrid}>
        <ChartCard
          title={t('controlPlane.plegLatency')}
          isLoading={kubeletPlegP99.isPending}
          error={kubeletPlegP99.error}
          isEmpty={plegData.length === 0}
        >
          <TimeSeriesChart
            data={plegData}
            multiDay={win.multiDay}
            valueFormatter={formatDurationMs}
            series={PLEG_P99_SERIES}
          />
        </ChartCard>

        <ChartCard
          title={t('controlPlane.criOps')}
          isLoading={kubeletCriOps.isPending && kubeletCriErr.isPending}
          error={
            criData.length === 0
              ? kubeletCriOps.error || kubeletCriErr.error
              : null
          }
          isEmpty={criData.length === 0}
        >
          <TimeSeriesChart
            data={criData}
            multiDay={win.multiDay}
            valueFormatter={formatPerSec}
            series={criSeries}
          />
        </ChartCard>

        <ChartCard
          title={t('controlPlane.podStartLatency')}
          isLoading={kubeletPodStartP99.isPending}
          error={kubeletPodStartP99.error}
          isEmpty={podStartData.length === 0}
        >
          <TimeSeriesChart
            data={podStartData}
            multiDay={win.multiDay}
            valueFormatter={formatDurationMs}
            series={POD_START_SERIES}
          />
        </ChartCard>
      </div>
    </>
  )
})

const WorkqueueBacklogCard = memo(function WorkqueueBacklogCard({
  refreshMs,
}: {
  refreshMs: number
}) {
  const { t } = useTranslation()
  const wqSort = useSortState<WorkqueueSortKey>('depth', 'desc')
  const opts = { refreshInterval: refreshMs || undefined }

  const wqDepth = usePromInstant(
    `topk(10, max by (name, job) (workqueue_depth) > 0)`,
    opts
  )
  const wqRetries = usePromInstant(
    `sum by (name, job) (rate(workqueue_retries_total[5m]))`,
    opts
  )

  const workqueueRows = useMemo(() => {
    const retryMap = new Map<string, number>()
    for (const r of parseVectorRows(wqRetries.data)) {
      retryMap.set(`${r.metric.job}/${r.metric.name}`, r.value)
    }
    const rows: WorkqueueRow[] = parseVectorRows(wqDepth.data).map((r) => ({
      name: r.metric.name,
      job: r.metric.job || '-',
      depth: r.value,
      retries: retryMap.get(`${r.metric.job}/${r.metric.name}`) ?? 0,
    }))
    return sortRows(rows, wqSort.sort, WORKQUEUE_GETTERS)
  }, [wqDepth.data, wqRetries.data, wqSort.sort])

  if (workqueueRows.length === 0) return null

  return (
    <Card>
      <CardHeader>
        <CardTitle className={styles.chartTitle}>
          {t('controlPlane.workqueueBacklog')}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <SortTh
                  label={t('controlPlane.queue')}
                  sortKey="name"
                  sort={wqSort.sort}
                  onToggle={wqSort.toggle}
                  defaultDir="asc"
                />
                <SortTh
                  label="Job"
                  sortKey="job"
                  sort={wqSort.sort}
                  onToggle={wqSort.toggle}
                  defaultDir="asc"
                />
                <SortTh
                  label={t('controlPlane.depth')}
                  sortKey="depth"
                  sort={wqSort.sort}
                  onToggle={wqSort.toggle}
                  align="right"
                />
                <SortTh
                  label={t('controlPlane.retries')}
                  sortKey="retries"
                  sort={wqSort.sort}
                  onToggle={wqSort.toggle}
                  align="right"
                />
              </tr>
            </thead>
            <tbody>
              {workqueueRows.map((r) => (
                <tr key={`${r.job}/${r.name}`}>
                  <td className={styles.mono}>{r.name}</td>
                  <td className={styles.muted}>{r.job}</td>
                  <td className={styles.alignRight}>
                    {formatInteger(r.depth)}
                  </td>
                  <td className={styles.alignRight}>
                    {r.retries > 0 ? formatRate(r.retries, '/s') : '0'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  )
})

const KubeProxySection = memo(function KubeProxySection({
  duration,
  refreshMs,
  showHeading,
  solo,
  health,
  onEmptyChange,
}: SectionProps) {
  const { t } = useTranslation()
  const win = getDurationMeta(duration)
  const rw = win.rateWindow
  const confirmedDown = isTargetConfirmedDown(health)
  const opts = {
    enabled: !confirmedDown,
    refreshInterval: refreshMs || undefined,
  }

  const proxySyncP99 = usePromRange(
    `histogram_quantile(0.99, sum by (le) (rate(kubeproxy_sync_proxy_rules_duration_seconds_bucket[${rw}])))`,
    duration,
    opts
  )
  const proxySyncRate = usePromRange(
    `sum(rate(kubeproxy_sync_proxy_rules_duration_seconds_count[${rw}]))`,
    duration,
    opts
  )
  const proxyNetProgP99 = usePromRange(
    `histogram_quantile(0.99, sum by (le) (rate(kubeproxy_network_programming_duration_seconds_bucket[${rw}])))`,
    duration,
    opts
  )

  const latencyData = useMemo(
    () =>
      mergeMatrixSeries({
        sync: parseMatrixSeries(proxySyncP99.data)[0]?.points,
        netProg: parseMatrixSeries(proxyNetProgP99.data)[0]?.points,
      }),
    [proxySyncP99.data, proxyNetProgP99.data]
  )
  const latencySeries = useMemo<SeriesConfig[]>(
    () => [
      {
        key: 'sync',
        label: t('controlPlane.proxySyncP99'),
        color: 'hsl(217, 78%, 52%)',
      },
      {
        key: 'netProg',
        label: t('controlPlane.proxyNetProgP99'),
        color: 'hsl(262, 70%, 55%)',
      },
    ],
    [t]
  )
  const rateData = useMemo(
    () =>
      mergeMatrixSeries({
        rate: parseMatrixSeries(proxySyncRate.data)[0]?.points,
      }),
    [proxySyncRate.data]
  )
  const rateSeries = useMemo<SeriesConfig[]>(
    () => [
      {
        key: 'rate',
        label: t('controlPlane.proxySyncRate'),
        color: 'hsl(142, 65%, 45%)',
      },
    ],
    [t]
  )

  const hasData = latencyData.length > 0 || rateData.length > 0
  const anyPending =
    proxySyncP99.isPending ||
    proxySyncRate.isPending ||
    proxyNetProgP99.isPending
  const anyError =
    proxySyncP99.error || proxySyncRate.error || proxyNetProgP99.error
  const isEmpty = confirmedDown || (!anyPending && !hasData && !anyError)
  useReportEmpty('kube-proxy', isEmpty, onEmptyChange)

  if (isEmpty) {
    return solo ? (
      <ComponentEmptyNotice
        component="kube-proxy"
        health={health}
        hint="metricsBindAddress: 0.0.0.0:10249"
      />
    ) : null
  }

  return (
    <>
      {showHeading && <h2 className={styles.sectionHeading}>kube-proxy</h2>}
      <div className={styles.chartGrid}>
        <ChartCard
          title={t('controlPlane.proxyLatency')}
          isLoading={proxySyncP99.isPending && proxyNetProgP99.isPending}
          error={
            latencyData.length === 0
              ? proxySyncP99.error || proxyNetProgP99.error
              : null
          }
          isEmpty={latencyData.length === 0}
        >
          <TimeSeriesChart
            data={latencyData}
            multiDay={win.multiDay}
            variant="line"
            valueFormatter={formatDurationMs}
            series={latencySeries}
          />
        </ChartCard>

        <ChartCard
          title={t('controlPlane.proxySyncRate')}
          isLoading={proxySyncRate.isPending}
          error={proxySyncRate.error}
          isEmpty={rateData.length === 0}
        >
          <TimeSeriesChart
            data={rateData}
            multiDay={win.multiDay}
            valueFormatter={formatPerSec}
            series={rateSeries}
          />
        </ChartCard>
      </div>
    </>
  )
})

const COMPONENTS: Array<{ id: ComponentId; label: string }> = [
  { id: 'apiserver', label: 'API Server' },
  { id: 'etcd', label: 'etcd' },
  { id: 'controller-manager', label: 'Controller Manager' },
  { id: 'scheduler', label: 'Scheduler' },
  { id: 'coredns', label: 'CoreDNS' },
  { id: 'kubelet', label: 'Kubelet' },
  { id: 'kube-proxy', label: 'kube-proxy' },
]

export const ControlPlaneTab = memo(function ControlPlaneTab({
  duration,
  refreshMs,
}: ControlPlaneTabProps) {
  const { t } = useTranslation()
  const [section, setSection] = useState<SectionFilter>('all')
  const [emptySections, setEmptySections] = useState<
    Partial<Record<ComponentId, boolean>>
  >({})

  const handleEmptyChange = useCallback((id: ComponentId, empty: boolean) => {
    setEmptySections((prev) =>
      prev[id] === empty ? prev : { ...prev, [id]: empty }
    )
  }, [])

  const upQuery = usePromInstant(
    `min by (job, instance) (up{job=~".*(apiserver|etcd|controller-manager|scheduler|coredns|kube-dns|kubelet|kube-proxy).*|kubernetes"})`,
    { refreshInterval: refreshMs || undefined }
  )

  const errorKind = classifyPrometheusError(upQuery.error)

  const healthMap = useMemo(() => {
    const map: Partial<Record<ComponentId, ComponentHealth>> = {}
    for (const r of parseVectorRows(upQuery.data)) {
      const id = classifyJob(r.metric.job ?? '')
      if (!id) continue
      const entry = map[id] ?? { up: 0, total: 0 }
      entry.total += 1
      if (r.value >= 1) entry.up += 1
      map[id] = entry
    }
    return map
  }, [upQuery.data])

  if (errorKind) {
    return <AccessNotice kind={errorKind} message={upQuery.error?.message} />
  }

  const upResolved = !upQuery.isPending
  const apiUp = !isTargetConfirmedDown(healthMap.apiserver)
  const etcdDirectUp = !isTargetConfirmedDown(healthMap.etcd)
  const dnsUp = !isTargetConfirmedDown(healthMap.coredns)
  const kubeletUp = !isTargetConfirmedDown(healthMap.kubelet)
  const showHeading = section === 'all'
  const allEmpty =
    section === 'all' &&
    upResolved &&
    COMPONENTS.every((c) => emptySections[c.id] === true)

  const dotClass = (h?: ComponentHealth) => {
    if (!h || h.total === 0) return styles.dotNone
    if (h.up === h.total) return styles.dotUp
    if (h.up > 0) return styles.dotWarn
    return styles.dotDown
  }

  return (
    <div className={styles.sectionStack}>
      <div className={styles.filterGroup} role="group">
        <button
          type="button"
          className={`${styles.componentPill} ${
            section === 'all' ? styles.componentPillActive : ''
          }`}
          onClick={() => setSection('all')}
        >
          {t('controlPlane.filterAll')}
        </button>
        {COMPONENTS.map((comp) => {
          const h = healthMap[comp.id]
          const active = section === comp.id
          return (
            <button
              key={comp.id}
              type="button"
              className={`${styles.componentPill} ${
                active ? styles.componentPillActive : ''
              }`}
              onClick={() => setSection(active ? 'all' : comp.id)}
            >
              <span className={`${styles.statusDot} ${dotClass(h)}`} />
              <span>{comp.label}</span>
              {h && h.total > 0 && (
                <span className={styles.pillCount}>
                  {h.up}/{h.total}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {!upResolved ? (
        <div className={styles.chartGrid}>
          <div className={styles.chartSkeleton} />
          <div className={styles.chartSkeleton} />
        </div>
      ) : (
        <>
          {section === 'all' && (
            <ControlPlaneKpis
              refreshMs={refreshMs}
              apiUp={apiUp}
              etcdDirectUp={etcdDirectUp}
              dnsUp={dnsUp}
              kubeletUp={kubeletUp}
            />
          )}

          {(section === 'all' || section === 'apiserver') && (
            <ApiServerSection
              duration={duration}
              refreshMs={refreshMs}
              showHeading={showHeading}
              solo={section === 'apiserver'}
              health={healthMap.apiserver}
              onEmptyChange={handleEmptyChange}
            />
          )}

          {(section === 'all' || section === 'etcd') && (
            <EtcdSection
              duration={duration}
              refreshMs={refreshMs}
              showHeading={showHeading}
              solo={section === 'etcd'}
              health={healthMap.etcd}
              apiUp={apiUp}
              onEmptyChange={handleEmptyChange}
            />
          )}

          {(section === 'all' || section === 'controller-manager') && (
            <ControllerManagerSection
              duration={duration}
              refreshMs={refreshMs}
              showHeading={showHeading}
              solo={section === 'controller-manager'}
              health={healthMap['controller-manager']}
              onEmptyChange={handleEmptyChange}
            />
          )}

          {(section === 'all' || section === 'scheduler') && (
            <SchedulerSection
              duration={duration}
              refreshMs={refreshMs}
              showHeading={showHeading}
              solo={section === 'scheduler'}
              health={healthMap.scheduler}
              onEmptyChange={handleEmptyChange}
            />
          )}

          {(section === 'all' || section === 'coredns') && (
            <CoreDnsSection
              duration={duration}
              refreshMs={refreshMs}
              showHeading={showHeading}
              solo={section === 'coredns'}
              health={healthMap.coredns}
              onEmptyChange={handleEmptyChange}
            />
          )}

          {(section === 'all' || section === 'kubelet') && (
            <KubeletSection
              duration={duration}
              refreshMs={refreshMs}
              showHeading={showHeading}
              solo={section === 'kubelet'}
              health={healthMap.kubelet}
              onEmptyChange={handleEmptyChange}
            />
          )}

          {(section === 'all' || section === 'kube-proxy') && (
            <KubeProxySection
              duration={duration}
              refreshMs={refreshMs}
              showHeading={showHeading}
              solo={section === 'kube-proxy'}
              health={healthMap['kube-proxy']}
              onEmptyChange={handleEmptyChange}
            />
          )}

          {section === 'all' && <WorkqueueBacklogCard refreshMs={refreshMs} />}

          {allEmpty && (
            <div className={styles.noticeCard}>
              <h3 className={styles.noticeTitle}>
                {t('controlPlane.noMetricsTitle')}
              </h3>
              <p className={styles.noticeText}>
                {t('controlPlane.noMetricsDesc')}
              </p>
            </div>
          )}
        </>
      )}
    </div>
  )
})
