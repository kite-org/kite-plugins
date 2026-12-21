import { useCluster } from '@kite-dev/plugin-sdk/hooks'
import {
  queryPrometheus,
  queryPrometheusRange,
  type PrometheusResult,
} from '@kite-dev/plugin-sdk/observability'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'

export const PROM_QUERY_PREFIX = 'cluster-monitor-prom'

export type DurationKey = '15m' | '30m' | '1h' | '6h' | '24h' | '7d'

export interface DurationMeta {
  duration: DurationKey
  seconds: number
  step: number
  rateWindow: string
  multiDay: boolean
}

const DURATION_CONFIG: Record<DurationKey, Omit<DurationMeta, 'duration'>> = {
  '15m': { seconds: 15 * 60, step: 15, rateWindow: '2m', multiDay: false },
  '30m': { seconds: 30 * 60, step: 30, rateWindow: '2m', multiDay: false },
  '1h': { seconds: 60 * 60, step: 60, rateWindow: '2m', multiDay: false },
  '6h': { seconds: 6 * 3600, step: 240, rateWindow: '5m', multiDay: false },
  '24h': { seconds: 24 * 3600, step: 900, rateWindow: '15m', multiDay: true },
  '7d': {
    seconds: 7 * 24 * 3600,
    step: 7200,
    rateWindow: '1h',
    multiDay: true,
  },
}

export const DURATION_OPTIONS: DurationKey[] = [
  '15m',
  '30m',
  '1h',
  '6h',
  '24h',
  '7d',
]

export function getDurationMeta(duration: DurationKey): DurationMeta {
  return { duration, ...DURATION_CONFIG[duration] }
}

export interface PromHookOptions {
  enabled?: boolean
  refreshInterval?: number
  staleTime?: number
}

export function usePromInstant(
  query: string,
  options: PromHookOptions = {}
): UseQueryResult<PrometheusResult, Error> {
  const { currentCluster } = useCluster()
  return useQuery<PrometheusResult, Error>({
    queryKey: [PROM_QUERY_PREFIX, 'instant', currentCluster, query],
    queryFn: ({ signal }) =>
      queryPrometheus(query, { cluster: currentCluster!, signal }),
    enabled: options.enabled !== false && !!currentCluster && !!query,
    staleTime: options.staleTime ?? 15000,
    refetchInterval: (q) => {
      const kind = classifyPrometheusError(q.state.error)
      if (kind === 'forbidden' || kind === 'unavailable') return false
      return options.refreshInterval || false
    },
    placeholderData: (prev, prevQuery) =>
      prevQuery?.queryKey[2] === currentCluster ? prev : undefined,
  })
}

export function usePromRange(
  query: string,
  duration: DurationKey,
  options: PromHookOptions = {}
): UseQueryResult<PrometheusResult, Error> {
  const { currentCluster } = useCluster()
  return useQuery<PrometheusResult, Error>({
    queryKey: [PROM_QUERY_PREFIX, 'range', currentCluster, duration, query],
    queryFn: ({ signal }) => {
      const cfg = DURATION_CONFIG[duration]
      const end = Math.floor(Date.now() / 1000 / cfg.step) * cfg.step
      return queryPrometheusRange(query, {
        cluster: currentCluster!,
        start: end - cfg.seconds,
        end,
        step: cfg.step,
        signal,
      })
    },
    enabled: options.enabled !== false && !!currentCluster && !!query,
    staleTime: options.staleTime ?? 15000,
    refetchInterval: (q) => {
      const kind = classifyPrometheusError(q.state.error)
      if (kind === 'forbidden' || kind === 'unavailable') return false
      return options.refreshInterval || false
    },
    placeholderData: (prev, prevQuery) =>
      prevQuery?.queryKey[2] === currentCluster ? prev : undefined,
  })
}

export const VIRTUAL_NET_DEVICES =
  'lo|veth.*|docker.*|flannel.*|cali.*|cbr.*|cni.*|cilium.*|lxc.*|virbr.*|br-.*|tunl.*|kube-ipvs.*|wg.*|tailscale.*|vxlan.*|genev.*|ovs.*|dummy.*'

export const PHYSICAL_DISK_DEVICES =
  '(/dev/)?(mmcblk[0-9]+|nvme[0-9]+n[0-9]+|rbd[0-9]+|sd[a-z]+|vd[a-z]+|xvd[a-z]+|dm-[0-9]+|md[0-9]+|dasd[a-z]+)'

export const EXCLUDED_FS_TYPES =
  'tmpfs|ramfs|overlay|squashfs|nsfs|autofs|cgroup2?|devtmpfs|proc|sysfs|tracefs|fuse(\\\\..*)?|nfs4?|cifs|smb3|ceph|glusterfs|lustre|9p|virtiofs'

export const EXCLUDED_PSEUDO_FS_TYPES =
  'tmpfs|ramfs|overlay|squashfs|nsfs|autofs|cgroup2?|devtmpfs|proc|sysfs|tracefs'

export const CONTAINER_FILTER =
  'namespace!="",pod!="",container!="POD",container!="",image!=""'

export function escapePromQL(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')
}

export function nodeJoinClause(nodeName: string): string {
  const n = escapePromQL(nodeName)
  return ` * on(instance) group_left() max by (instance) (node_uname_info{nodename="${n}"} or node_uname_info{node="${n}"} or node_uname_info{instance="${n}"})`
}

export function nodeNameJoinClause(): string {
  return ` * on(instance) group_left(nodename) max by (instance, nodename) (node_uname_info)`
}

export interface VectorRow {
  metric: Record<string, string>
  value: number
}

export interface MatrixPoint {
  ts: number
  value: number
}

export interface MatrixSeries {
  metric: Record<string, string>
  points: MatrixPoint[]
}

export function parseScalarValue(result?: PrometheusResult): number | null {
  if (!result) return null
  if (result.resultType === 'scalar') {
    const v = Number(result.result[1])
    return Number.isFinite(v) ? v : null
  }
  if (result.resultType === 'vector') {
    for (const item of result.result) {
      if (!item.value) continue
      const v = Number(item.value[1])
      if (Number.isFinite(v)) return v
    }
  }
  return null
}

export function parseVectorRows(result?: PrometheusResult): VectorRow[] {
  if (!result || result.resultType !== 'vector') return []
  const rows: VectorRow[] = []
  for (const item of result.result) {
    if (!item.value) continue
    const v = Number(item.value[1])
    if (!Number.isFinite(v)) continue
    rows.push({ metric: item.metric, value: v })
  }
  return rows
}

export function parseMatrixSeries(result?: PrometheusResult): MatrixSeries[] {
  if (!result || result.resultType !== 'matrix') return []
  const series: MatrixSeries[] = []
  for (const item of result.result) {
    if (!item.values || item.values.length === 0) continue
    const points: MatrixPoint[] = []
    for (const [ts, raw] of item.values) {
      const v = Number(raw)
      if (!Number.isFinite(v)) continue
      points.push({ ts, value: v })
    }
    if (points.length > 0) {
      series.push({ metric: item.metric, points })
    }
  }
  return series
}

export function mergeMatrixSeries(
  namedSeries: Record<string, MatrixPoint[] | undefined>
): Array<Record<string, number>> {
  const byTs = new Map<number, Record<string, number>>()
  for (const [key, points] of Object.entries(namedSeries)) {
    if (!points) continue
    for (const pt of points) {
      let row = byTs.get(pt.ts)
      if (!row) {
        row = { ts: pt.ts }
        byTs.set(pt.ts, row)
      }
      row[key] = pt.value
    }
  }
  return Array.from(byTs.values()).sort((a, b) => a.ts - b.ts)
}

export function latestValue(points?: MatrixPoint[]): number | null {
  if (!points || points.length === 0) return null
  return points[points.length - 1].value
}

export function peakValue(points?: MatrixPoint[]): number | null {
  if (!points || points.length === 0) return null
  let max = -Infinity
  for (const pt of points) {
    if (pt.value > max) max = pt.value
  }
  return Number.isFinite(max) ? max : null
}

export function classifyPrometheusError(
  error: Error | null | undefined
): 'forbidden' | 'unavailable' | 'other' | null {
  if (!error) return null
  const msg = error.message.toLowerCase()
  if (
    msg.includes('403') ||
    msg.includes('forbidden') ||
    msg.includes('access denied') ||
    msg.includes('permission')
  ) {
    return 'forbidden'
  }
  if (
    msg.includes('503') ||
    msg.includes('not available') ||
    msg.includes('not configured') ||
    msg.includes('unavailable')
  ) {
    return 'unavailable'
  }
  return 'other'
}
