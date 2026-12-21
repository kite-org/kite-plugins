import { useMemo } from 'react'
import {
  useOverview,
  usePrometheusQuery,
  type PrometheusResult,
} from '@kite-dev/plugin-sdk/observability'

export interface LiveTrafficEdge {
  sourceWorkload: string
  sourceNamespace: string
  destService: string
  destWorkload: string
  destNamespace: string
  rps: number
  errorRps: number
  errorRate: number
  mtls: boolean
}

export interface ServiceRedMetrics {
  rps: number
  errorRate: number
  successRate: number
  p99Ms: number | null
}

function vectorSamples(result?: PrometheusResult) {
  if (!result || result.resultType !== 'vector') return []
  return result.result
}

function parseSampleValue(sample?: [number, string]): number {
  if (!sample) return 0
  const n = Number.parseFloat(sample[1])
  return Number.isFinite(n) ? n : 0
}

function sanitizePromLabel(value: string): string {
  return value.replace(/[^a-zA-Z0-9_.-]/g, '')
}

export function useLiveTrafficEdges(options: {
  namespace?: string
  window?: string
  enabled?: boolean
}) {
  const overview = useOverview()
  const promEnabled =
    (overview.data?.prometheusEnabled ?? false) && (options.enabled ?? true)
  const window = options.window ?? '5m'
  const ns =
    options.namespace && options.namespace !== '_all'
      ? sanitizePromLabel(options.namespace)
      : ''

  const selector = ns
    ? `reporter="destination",destination_workload_namespace="${ns}"`
    : `reporter="destination"`

  const query = `sum(rate(istio_requests_total{${selector}}[${window}])) by (source_workload, source_workload_namespace, destination_service_name, destination_workload, destination_workload_namespace, response_code, connection_security_policy)`

  const result = usePrometheusQuery(query, {
    enabled: promEnabled,
    refreshInterval: 15000,
    staleTime: 10000,
  })

  const edges = useMemo<LiveTrafficEdge[]>(() => {
    const grouped = new Map<string, LiveTrafficEdge>()
    for (const item of vectorSamples(result.data)) {
      const m = item.metric
      const rps = parseSampleValue(item.value)
      if (rps <= 0) continue

      const sourceWorkload = m.source_workload || 'unknown'
      const sourceNamespace = m.source_workload_namespace || 'unknown'
      const destService =
        m.destination_service_name || m.destination_workload || 'unknown'
      const destWorkload = m.destination_workload || destService
      const destNamespace = m.destination_workload_namespace || 'unknown'
      const code = Number.parseInt(m.response_code || '200', 10)
      const isError = code >= 500
      const isMtls = m.connection_security_policy === 'mutual_tls'

      const key = `${sourceNamespace}/${sourceWorkload}->${destNamespace}/${destWorkload}:${destService}`
      const existing = grouped.get(key)
      if (existing) {
        existing.rps += rps
        if (isError) existing.errorRps += rps
        existing.mtls = existing.mtls || isMtls
      } else {
        grouped.set(key, {
          sourceWorkload,
          sourceNamespace,
          destService,
          destWorkload,
          destNamespace,
          rps,
          errorRps: isError ? rps : 0,
          errorRate: 0,
          mtls: isMtls,
        })
      }
    }

    return [...grouped.values()].map((edge) => ({
      ...edge,
      errorRate: edge.rps > 0 ? (edge.errorRps / edge.rps) * 100 : 0,
    }))
  }, [result.data])

  return {
    prometheusEnabled: overview.data?.prometheusEnabled ?? false,
    edges,
    isLoading: result.isLoading,
    error: result.error,
    refetch: result.refetch,
  }
}

export function useServiceRedMetrics(
  namespace: string,
  serviceName: string,
  window = '5m'
) {
  const overview = useOverview()
  const promEnabled = overview.data?.prometheusEnabled ?? false
  const ns = sanitizePromLabel(namespace)
  const svc = sanitizePromLabel(serviceName)

  const rpsQuery = `sum(rate(istio_requests_total{reporter="destination",destination_service_namespace="${ns}",destination_service_name="${svc}"}[${window}]))`
  const errQuery = `sum(rate(istio_requests_total{reporter="destination",destination_service_namespace="${ns}",destination_service_name="${svc}",response_code=~"5.."}[${window}]))`
  const p99Query = `histogram_quantile(0.99, sum(rate(istio_request_duration_milliseconds_bucket{reporter="destination",destination_service_namespace="${ns}",destination_service_name="${svc}"}[${window}])) by (le))`

  const rpsRes = usePrometheusQuery(rpsQuery, {
    enabled: promEnabled && !!ns && !!svc,
    refreshInterval: 15000,
  })
  const errRes = usePrometheusQuery(errQuery, {
    enabled: promEnabled && !!ns && !!svc,
    refreshInterval: 15000,
  })
  const p99Res = usePrometheusQuery(p99Query, {
    enabled: promEnabled && !!ns && !!svc,
    refreshInterval: 15000,
  })

  const metrics = useMemo<ServiceRedMetrics | null>(() => {
    if (!promEnabled) return null
    const rps = parseSampleValue(vectorSamples(rpsRes.data)[0]?.value)
    const errRps = parseSampleValue(vectorSamples(errRes.data)[0]?.value)
    const p99Sample = vectorSamples(p99Res.data)[0]?.value
    const p99Val = p99Sample ? Number.parseFloat(p99Sample[1]) : Number.NaN
    const errorRate = rps > 0 ? (errRps / rps) * 100 : 0
    return {
      rps,
      errorRate,
      successRate: Math.max(0, 100 - errorRate),
      p99Ms: Number.isFinite(p99Val) ? p99Val : null,
    }
  }, [promEnabled, rpsRes.data, errRes.data, p99Res.data])

  return {
    prometheusEnabled: promEnabled,
    metrics,
    isLoading: rpsRes.isLoading || errRes.isLoading || p99Res.isLoading,
  }
}

export interface SubsetHealthMetric {
  rps: number
  errorRate: number
}

export function useCanarySubsetMetrics(namespace?: string) {
  const overview = useOverview()
  const promEnabled = overview.data?.prometheusEnabled ?? false
  const ns =
    namespace && namespace !== '_all' ? sanitizePromLabel(namespace) : ''
  const selector = ns
    ? `reporter="destination",destination_service_namespace="${ns}"`
    : `reporter="destination"`

  const query = `sum(rate(istio_requests_total{${selector}}[5m])) by (destination_service_namespace, destination_service_name, destination_version, response_code)`
  const res = usePrometheusQuery(query, {
    enabled: promEnabled,
    refreshInterval: 15000,
    staleTime: 10000,
  })

  const byKey = useMemo(() => {
    const acc = new Map<string, { rps: number; err: number }>()
    for (const item of vectorSamples(res.data)) {
      const m = item.metric
      const val = parseSampleValue(item.value)
      if (val <= 0) continue
      const key = `${m.destination_service_namespace || ''}/${m.destination_service_name || ''}/${m.destination_version || ''}`
      const code = Number.parseInt(m.response_code || '200', 10)
      const cur = acc.get(key) ?? { rps: 0, err: 0 }
      cur.rps += val
      if (code >= 500) cur.err += val
      acc.set(key, cur)
    }
    const out = new Map<string, SubsetHealthMetric>()
    for (const [k, v] of acc) {
      out.set(k, {
        rps: v.rps,
        errorRate: v.rps > 0 ? (v.err / v.rps) * 100 : 0,
      })
    }
    return out
  }, [res.data])

  return {
    prometheusEnabled: promEnabled,
    byKey,
    refetch: res.refetch,
  }
}
