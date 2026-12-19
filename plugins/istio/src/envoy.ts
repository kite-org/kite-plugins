import { execPodCommand } from '@kite-dev/plugin-sdk/resources'

export interface EnvoyRouteSummary {
  name: string
  domains: string
  match: string
  targets: string
}

export interface EnvoyClusterSummary {
  name: string
  direction: string
  port: string
  subset: string
  host: string
  healthy: number
  total: number
}

export interface EnvoyCertSummary {
  name: string
  subject: string
  issuer: string
  validUntil: string
  remainingHours: number | null
}

export interface ProxySyncStatus {
  proxy: string
  cds: string
  lds: string
  eds: string
  rds: string
  version: string
}

function parseJsonPayload<T>(raw: string): T {
  const start = raw.search(/[[{]/)
  if (start === -1) {
    throw new Error('Unexpected non-JSON response from Envoy proxy')
  }
  return JSON.parse(raw.slice(start)) as T
}

async function pilotAgentGet(
  namespace: string,
  podName: string,
  path: string,
  container = 'istio-proxy'
): Promise<string> {
  const res = await execPodCommand(namespace, podName, {
    container,
    command: ['pilot-agent', 'request', 'GET', path],
    timeoutSeconds: 10,
  })
  if (res.exitCode !== 0 && !res.stdout) {
    throw new Error(
      res.stderr || `pilot-agent exited with code ${res.exitCode}`
    )
  }
  return res.stdout
}

interface RawRouteConfig {
  name?: string
  virtual_hosts?: Array<{
    domains?: string[]
    routes?: Array<{
      match?: {
        prefix?: string
        path?: string
        safe_regex?: { regex?: string }
      }
      route?: {
        cluster?: string
        weighted_clusters?: {
          clusters?: Array<{ name?: string; weight?: number }>
        }
      }
    }>
  }>
}

export async function fetchEnvoyRoutes(
  namespace: string,
  podName: string,
  container = 'istio-proxy'
): Promise<EnvoyRouteSummary[]> {
  const raw = await pilotAgentGet(
    namespace,
    podName,
    '/config_dump?resource=dynamic_route_configs',
    container
  )
  const parsed = parseJsonPayload<{
    configs?: Array<{
      route_config?: RawRouteConfig
      dynamic_route_configs?: Array<{ route_config?: RawRouteConfig }>
    }>
  }>(raw)

  const routeConfigs: RawRouteConfig[] = []
  for (const cfg of parsed.configs ?? []) {
    if (cfg.route_config) routeConfigs.push(cfg.route_config)
    for (const dyn of cfg.dynamic_route_configs ?? []) {
      if (dyn.route_config) routeConfigs.push(dyn.route_config)
    }
  }

  const out: EnvoyRouteSummary[] = []
  for (const rc of routeConfigs) {
    const routeName = rc.name ?? '-'
    for (const vh of rc.virtual_hosts ?? []) {
      const domains = (vh.domains ?? []).slice(0, 2).join(', ')
      for (const r of vh.routes ?? []) {
        const match =
          r.match?.prefix ?? r.match?.path ?? r.match?.safe_regex?.regex ?? '*'
        let targets = r.route?.cluster ?? '-'
        const weighted = r.route?.weighted_clusters?.clusters
        if (weighted?.length) {
          targets = weighted
            .map((w) => `${w.name ?? '-'} (${w.weight ?? 0}%)`)
            .join(', ')
        }
        out.push({ name: routeName, domains, match, targets })
        if (out.length >= 100) return out
      }
    }
  }
  return out
}

export async function fetchEnvoyClusters(
  namespace: string,
  podName: string,
  container = 'istio-proxy'
): Promise<EnvoyClusterSummary[]> {
  const raw = await pilotAgentGet(
    namespace,
    podName,
    '/clusters?format=json',
    container
  )
  const parsed = parseJsonPayload<{
    cluster_statuses?: Array<{
      name?: string
      host_statuses?: Array<{
        health_status?: { eds_health_status?: string }
      }>
    }>
  }>(raw)

  return (parsed.cluster_statuses ?? [])
    .filter(
      (c) =>
        c.name &&
        (c.name.startsWith('outbound|') || c.name.startsWith('inbound|'))
    )
    .slice(0, 100)
    .map((c) => {
      const name = c.name ?? ''
      const [direction = '', port = '', subset = '', rawHost = ''] =
        name.split('|')
      const host =
        rawHost ||
        (direction === 'inbound' ? `127.0.0.1:${port || '*'} (local)` : name)
      const hosts = c.host_statuses ?? []
      const healthy = hosts.filter(
        (h) =>
          !h.health_status?.eds_health_status ||
          h.health_status.eds_health_status === 'HEALTHY'
      ).length
      return {
        name,
        direction,
        port: port || '-',
        subset: subset || '-',
        host,
        healthy,
        total: hosts.length,
      }
    })
}

export async function fetchEnvoyCerts(
  namespace: string,
  podName: string,
  container = 'istio-proxy'
): Promise<EnvoyCertSummary[]> {
  const raw = await pilotAgentGet(namespace, podName, '/certs', container)
  const parsed = parseJsonPayload<{
    certificates?: Array<{
      ca_cert?: Array<{
        path?: string
        subject_alt_names?: Array<{ uri?: string }>
        valid_from?: string
        expiration_time?: string
      }>
      cert_chain?: Array<{
        path?: string
        subject_alt_names?: Array<{ uri?: string }>
        valid_from?: string
        expiration_time?: string
      }>
    }>
  }>(raw)

  const seen = new Set<string>()
  const out: EnvoyCertSummary[] = []

  const pushUnique = (item: EnvoyCertSummary) => {
    const key = `${item.issuer}|${item.subject}|${item.validUntil}`
    if (seen.has(key)) return
    seen.add(key)
    out.push(item)
  }

  for (const entry of parsed.certificates ?? []) {
    for (const cert of entry.cert_chain ?? []) {
      const exp = cert.expiration_time ? Date.parse(cert.expiration_time) : NaN
      const remainingHours = Number.isFinite(exp)
        ? Math.max(0, Math.round((exp - Date.now()) / 3600000))
        : null
      const subject =
        cert.subject_alt_names
          ?.map((s) => s.uri)
          .filter(Boolean)
          .join(', ') || '-'
      pushUnique({
        name:
          !cert.path || cert.path === '<inline>' ? 'Workload Leaf' : cert.path,
        subject,
        issuer: 'Istiod CA',
        validUntil: cert.expiration_time ?? '-',
        remainingHours,
      })
    }
    for (const ca of entry.ca_cert ?? []) {
      const exp = ca.expiration_time ? Date.parse(ca.expiration_time) : NaN
      const remainingHours = Number.isFinite(exp)
        ? Math.max(0, Math.round((exp - Date.now()) / 3600000))
        : null
      const subject =
        ca.subject_alt_names
          ?.map((s) => s.uri)
          .filter(Boolean)
          .join(', ') || 'Trust Anchor'
      pushUnique({
        name: !ca.path || ca.path === '<inline>' ? 'Root CA' : ca.path,
        subject,
        issuer: 'Root CA',
        validUntil: ca.expiration_time ?? '-',
        remainingHours,
      })
    }
  }
  return out
}

export async function fetchProxySyncStatus(
  istiodNamespace: string,
  istiodPodName: string,
  targetPodName: string,
  targetNamespace: string
): Promise<ProxySyncStatus | null> {
  const res = await execPodCommand(istiodNamespace, istiodPodName, {
    container: 'discovery',
    command: ['pilot-discovery', 'request', 'GET', '/debug/syncz'],
    timeoutSeconds: 10,
  })
  if (res.exitCode !== 0 && !res.stdout) return null

  const items = parseJsonPayload<
    Array<{
      proxy?: string
      cluster_sent?: string
      cluster_acked?: string
      listener_sent?: string
      listener_acked?: string
      endpoint_sent?: string
      endpoint_acked?: string
      route_sent?: string
      route_acked?: string
      proxy_version?: string
      istio_version?: string
    }>
  >(res.stdout)
  const needle = `${targetPodName}.${targetNamespace}`
  const match = items.find((item) => item.proxy === needle)
  if (!match) return null

  const status = (sent?: string, acked?: string) => {
    if (!sent) return 'NOT SENT'
    return sent === acked ? 'SYNCED' : 'STALE'
  }
  return {
    proxy: match.proxy ?? needle,
    cds: status(match.cluster_sent, match.cluster_acked),
    lds: status(match.listener_sent, match.listener_acked),
    eds: status(match.endpoint_sent, match.endpoint_acked),
    rds: status(match.route_sent, match.route_acked),
    version: match.istio_version ?? match.proxy_version ?? '-',
  }
}
