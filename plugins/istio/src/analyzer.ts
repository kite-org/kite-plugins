import {
  extractProxyVersion,
  getIstioProxyContainer,
  hasIstioSidecar,
  isAmbientPod,
  istioResources,
  matchLabels,
  normalizeHost,
  shortHost,
  type AuthorizationPolicy,
  type DestinationRule,
  type IstioResourceKey,
  type MeshDataSnapshot,
  type MtlsMode,
  type Namespace,
  type PeerAuthentication,
  type Pod,
  type Service,
  type VirtualService,
} from './resources'

export type DataplaneMode = 'sidecar' | 'ambient' | 'unmanaged'

export interface ControlPlaneSummary {
  istiodReady: number
  istiodTotal: number
  revisions: string[]
  versions: string[]
  ztunnelReady: number
  ztunnelTotal: number
  hasAmbient: boolean
  installed: boolean
  rootNamespace: string
}

export interface NamespaceMeshStatus {
  name: string
  namespace: Namespace
  mode: DataplaneMode
  revision?: string
  injectedPods: number
  ambientPods: number
  missingSidecarPods: number
  totalPods: number
  effectiveMtls: MtlsMode
  mtlsInherited: boolean
  hasWaypoint: boolean
}

export type DiagnosticSeverity = 'error' | 'warning'

export interface MeshDiagnostic {
  id: string
  code: string
  severity: DiagnosticSeverity
  namespace: string
  resourceKind: string
  resourceName: string
  resourceKey?: IstioResourceKey
  nativeResource?: 'services' | 'pods' | 'deployments' | 'namespaces'
  title: string
  detail: string
}

const VALID_PORT_PREFIXES = [
  'http',
  'http2',
  'https',
  'grpc',
  'grpc-web',
  'tcp',
  'tls',
  'mongo',
  'redis',
  'mysql',
  'udp',
]

function isValidPortName(name?: string, appProtocol?: string): boolean {
  if (appProtocol && appProtocol.trim().length > 0) return true
  if (!name) return false
  const lower = name.toLowerCase()
  return VALID_PORT_PREFIXES.some(
    (prefix) => lower === prefix || lower.startsWith(`${prefix}-`)
  )
}

function isWorkloadPod(pod: Pod): boolean {
  const phase = pod.status?.phase
  if (phase === 'Succeeded' || phase === 'Failed') return false
  if (pod.spec?.hostNetwork) return false
  return true
}

export function getNamespaceDataplaneMode(ns: Namespace): {
  mode: DataplaneMode
  revision?: string
} {
  const labels = ns.metadata?.labels ?? {}
  if (labels['istio.io/dataplane-mode'] === 'ambient') {
    return { mode: 'ambient' }
  }
  if (labels['istio.io/rev']) {
    return { mode: 'sidecar', revision: labels['istio.io/rev'] }
  }
  if (labels['istio-injection'] === 'enabled') {
    return { mode: 'sidecar', revision: 'default' }
  }
  return { mode: 'unmanaged' }
}

export function getControlPlaneSummary(
  pods: Pod[],
  namespaces: Namespace[]
): ControlPlaneSummary {
  const istiodPods = pods.filter(
    (p) =>
      p.metadata?.labels?.app === 'istiod' ||
      p.metadata?.labels?.istio === 'pilot'
  )
  const ztunnelPods = pods.filter(
    (p) =>
      p.metadata?.labels?.app === 'ztunnel' ||
      p.metadata?.name?.startsWith('ztunnel-')
  )

  const revisions = new Set<string>()
  const versions = new Set<string>()
  let istiodReady = 0
  let rootNamespace = 'istio-system'

  for (const pod of istiodPods) {
    if (pod.metadata?.namespace) rootNamespace = pod.metadata.namespace
    const rev = pod.metadata?.labels?.['istio.io/rev'] || 'default'
    revisions.add(rev)
    const container =
      pod.spec?.containers?.find((c) => c.name === 'discovery') ??
      pod.spec?.containers?.[0]
    const ver = extractProxyVersion(container?.image)
    if (ver) versions.add(ver)
    const ready = pod.status?.conditions?.some(
      (c) => c.type === 'Ready' && c.status === 'True'
    )
    if (ready) istiodReady++
  }

  let ztunnelReady = 0
  for (const pod of ztunnelPods) {
    const ready = pod.status?.conditions?.some(
      (c) => c.type === 'Ready' && c.status === 'True'
    )
    if (ready) ztunnelReady++
  }

  const hasAmbientNs = namespaces.some(
    (ns) => ns.metadata?.labels?.['istio.io/dataplane-mode'] === 'ambient'
  )

  return {
    istiodReady,
    istiodTotal: istiodPods.length,
    revisions: [...revisions].sort(),
    versions: [...versions].sort(),
    ztunnelReady,
    ztunnelTotal: ztunnelPods.length,
    hasAmbient: ztunnelPods.length > 0 || hasAmbientNs,
    installed: istiodPods.length > 0 || ztunnelPods.length > 0,
    rootNamespace,
  }
}

export function resolveNamespaceMtls(
  namespace: string,
  peerAuths: PeerAuthentication[],
  rootNamespace = 'istio-system'
): { mode: MtlsMode; inherited: boolean } {
  const nsPolicy = peerAuths.find(
    (pa) =>
      pa.metadata.namespace === namespace &&
      !pa.spec?.selector?.matchLabels &&
      pa.spec?.mtls?.mode &&
      pa.spec.mtls.mode !== 'UNSET'
  )
  if (nsPolicy?.spec?.mtls?.mode) {
    return { mode: nsPolicy.spec.mtls.mode, inherited: false }
  }
  const meshPolicy = peerAuths.find(
    (pa) =>
      pa.metadata.namespace === rootNamespace &&
      !pa.spec?.selector?.matchLabels &&
      pa.spec?.mtls?.mode &&
      pa.spec.mtls.mode !== 'UNSET'
  )
  if (meshPolicy?.spec?.mtls?.mode) {
    return { mode: meshPolicy.spec.mtls.mode, inherited: true }
  }
  return { mode: 'PERMISSIVE', inherited: true }
}

export function buildNamespaceStatuses(
  data: MeshDataSnapshot,
  rootNamespace = 'istio-system'
): NamespaceMeshStatus[] {
  const podsByNs = new Map<string, Pod[]>()
  for (const pod of data.pods) {
    const ns = pod.metadata?.namespace
    if (!ns) continue
    const list = podsByNs.get(ns) ?? []
    list.push(pod)
    podsByNs.set(ns, list)
  }

  return data.namespaces
    .filter((ns) => {
      const name = ns.metadata?.name ?? ''
      return !name.startsWith('kube-')
    })
    .map((ns) => {
      const name = ns.metadata?.name ?? ''
      const { mode, revision } = getNamespaceDataplaneMode(ns)
      const nsPods = (podsByNs.get(name) ?? []).filter(isWorkloadPod)
      let injectedPods = 0
      let ambientPods = 0
      let missingSidecarPods = 0
      let hasWaypoint = false

      for (const pod of nsPods) {
        if (
          pod.metadata?.labels?.['gateway.istio.io/managed'] ===
          'istio.io-mesh-controller'
        ) {
          hasWaypoint = true
        }
        if (hasIstioSidecar(pod)) {
          injectedPods++
        } else if (isAmbientPod(pod, ns)) {
          ambientPods++
        } else if (
          mode === 'sidecar' &&
          pod.metadata?.annotations?.['sidecar.istio.io/inject'] !== 'false' &&
          pod.metadata?.labels?.['sidecar.istio.io/inject'] !== 'false'
        ) {
          missingSidecarPods++
        }
      }

      const mtls = resolveNamespaceMtls(
        name,
        data.peerAuthentications,
        rootNamespace
      )

      return {
        name,
        namespace: ns,
        mode,
        revision,
        injectedPods,
        ambientPods,
        missingSidecarPods,
        totalPods: nsPods.length,
        effectiveMtls: mtls.mode,
        mtlsInherited: mtls.inherited,
        hasWaypoint,
      }
    })
    .sort((a, b) => {
      const rank = (m: DataplaneMode) =>
        m === 'sidecar' ? 0 : m === 'ambient' ? 1 : 2
      return rank(a.mode) - rank(b.mode) || a.name.localeCompare(b.name)
    })
}

export function analyzeMesh(
  data: MeshDataSnapshot,
  rootNamespace = 'istio-system'
): MeshDiagnostic[] {
  const diagnostics: MeshDiagnostic[] = []
  const nsMap = new Map(data.namespaces.map((n) => [n.metadata?.name ?? '', n]))

  // Index known hosts (Services + ServiceEntries)
  const knownHosts = new Set<string>()
  for (const svc of data.services) {
    const name = svc.metadata?.name
    const ns = svc.metadata?.namespace
    if (name && ns) knownHosts.add(normalizeHost(name, ns))
  }
  for (const se of data.serviceEntries) {
    for (const host of se.spec?.hosts ?? []) {
      knownHosts.add(normalizeHost(host, se.metadata.namespace))
    }
  }

  // Index DestinationRules by normalized host
  const drByHost = new Map<string, DestinationRule[]>()
  for (const dr of data.destinationRules) {
    const host = dr.spec?.host
    if (!host) continue
    const key = normalizeHost(host, dr.metadata.namespace)
    const list = drByHost.get(key) ?? []
    list.push(dr)
    drByHost.set(key, list)
  }

  // Index Gateways by "ns/name" and "name"
  const gatewayKeys = new Set<string>()
  for (const gw of data.gateways) {
    const ns = gw.metadata.namespace ?? ''
    gatewayKeys.add(`${ns}/${gw.metadata.name}`)
    gatewayKeys.add(gw.metadata.name)
  }

  // Track VirtualService host+gateway bindings for conflict detection
  const vsBindings = new Map<string, VirtualService[]>()

  for (const vs of data.virtualServices) {
    const ns = vs.metadata.namespace ?? 'default'
    const vsName = vs.metadata.name

    // 1. IST0102: Missing Gateway reference
    for (const gwRef of vs.spec?.gateways ?? []) {
      if (gwRef === 'mesh') continue
      const normalized = gwRef.includes('/') ? gwRef : `${ns}/${gwRef}`
      if (!gatewayKeys.has(normalized) && !gatewayKeys.has(gwRef)) {
        diagnostics.push({
          id: `IST0102:${ns}:${vsName}:${gwRef}`,
          code: 'IST0102',
          severity: 'error',
          namespace: ns,
          resourceKind: 'VirtualService',
          resourceName: vsName,
          resourceKey: 'virtualservices',
          title: `Referenced Gateway "${gwRef}" not found`,
          detail: `VirtualService ${ns}/${vsName} attaches to Gateway "${gwRef}", which does not exist in the cluster.`,
        })
      }
    }

    // 2. IST0105: Conflicting VirtualServices on same host + gateway
    const gws = vs.spec?.gateways?.length ? vs.spec.gateways : ['mesh']
    for (const host of vs.spec?.hosts ?? []) {
      const normHost = normalizeHost(host, ns)
      for (const gw of gws) {
        const bindKey = `${gw}::${normHost}`
        const list = vsBindings.get(bindKey) ?? []
        list.push(vs)
        vsBindings.set(bindKey, list)
      }
    }

    // 3. IST0101 / IST0104: Destination subset or host missing
    const allDestinations = [
      ...(vs.spec?.http ?? []).flatMap((r) => r.route ?? []),
      ...(vs.spec?.tcp ?? []).flatMap((r) => r.route ?? []),
      ...(vs.spec?.tls ?? []).flatMap((r) => r.route ?? []),
    ]
    for (const routeDest of allDestinations) {
      const host = routeDest.destination?.host
      if (!host) continue
      const normHost = normalizeHost(host, ns)

      if (!knownHosts.has(normHost) && !host.includes('*')) {
        diagnostics.push({
          id: `IST0104:${ns}:${vsName}:${normHost}`,
          code: 'IST0104',
          severity: 'warning',
          namespace: ns,
          resourceKind: 'VirtualService',
          resourceName: vsName,
          resourceKey: 'virtualservices',
          title: `Destination host "${shortHost(normHost)}" has no matching Service`,
          detail: `VirtualService ${ns}/${vsName} routes traffic to "${host}", which matches no Kubernetes Service or ServiceEntry.`,
        })
      }

      const subset = routeDest.destination?.subset
      if (subset) {
        const matchingDrs = drByHost.get(normHost) ?? []
        const hasSubset = matchingDrs.some((dr) =>
          dr.spec?.subsets?.some((s) => s.name === subset)
        )
        if (!hasSubset) {
          diagnostics.push({
            id: `IST0101:${ns}:${vsName}:${normHost}:${subset}`,
            code: 'IST0101',
            severity: 'error',
            namespace: ns,
            resourceKind: 'VirtualService',
            resourceName: vsName,
            resourceKey: 'virtualservices',
            title: `Missing DestinationRule subset "${subset}"`,
            detail: `VirtualService ${ns}/${vsName} routes to subset "${subset}" on "${shortHost(normHost)}", but no DestinationRule defines it (traffic will return 503).`,
          })
        }
      }
    }
  }

  for (const [bindKey, list] of vsBindings) {
    if (list.length > 1) {
      const [gw, host] = bindKey.split('::')
      const names = list
        .map((v) => `${v.metadata.namespace}/${v.metadata.name}`)
        .join(', ')
      const first = list[0]
      diagnostics.push({
        id: `IST0105:${bindKey}`,
        code: 'IST0105',
        severity: 'error',
        namespace: first.metadata.namespace ?? 'default',
        resourceKind: 'VirtualService',
        resourceName: first.metadata.name,
        resourceKey: 'virtualservices',
        title: `Conflicting VirtualServices for "${shortHost(host)}"`,
        detail: `${list.length} VirtualServices (${names}) bind host "${shortHost(host)}" on gateway "${gw}".`,
      })
    }
  }

  // 4. IST0103: Pods missing sidecar in injection-enabled namespaces
  const missingByNs = new Map<string, Pod[]>()
  for (const pod of data.pods) {
    if (!isWorkloadPod(pod)) continue
    const nsName = pod.metadata?.namespace
    if (!nsName) continue
    const ns = nsMap.get(nsName)
    if (!ns) continue
    const { mode } = getNamespaceDataplaneMode(ns)
    if (mode !== 'sidecar') continue
    if (
      pod.metadata?.annotations?.['sidecar.istio.io/inject'] === 'false' ||
      pod.metadata?.labels?.['sidecar.istio.io/inject'] === 'false'
    )
      continue
    if (!hasIstioSidecar(pod)) {
      const list = missingByNs.get(nsName) ?? []
      list.push(pod)
      missingByNs.set(nsName, list)
    }
  }
  for (const [nsName, pods] of missingByNs) {
    diagnostics.push({
      id: `IST0103:${nsName}`,
      code: 'IST0103',
      severity: 'warning',
      namespace: nsName,
      resourceKind: 'Namespace',
      resourceName: nsName,
      nativeResource: 'namespaces',
      title: `${pods.length} running Pod(s) missing istio-proxy sidecar`,
      detail: `Namespace "${nsName}" has automatic sidecar injection enabled, but ${pods
        .slice(0, 3)
        .map((p) => p.metadata?.name)
        .join(
          ', '
        )}${pods.length > 3 ? '…' : ''} lack an Envoy sidecar and need a rolling restart.`,
    })
  }

  // 5. IST0118: Service port naming in mesh-enabled namespaces
  for (const svc of data.services) {
    const nsName = svc.metadata?.namespace
    const svcName = svc.metadata?.name
    if (!nsName || !svcName || svcName === 'kubernetes') continue
    const ns = nsMap.get(nsName)
    if (!ns || getNamespaceDataplaneMode(ns).mode === 'unmanaged') continue
    const badPorts = (svc.spec?.ports ?? []).filter(
      (p) => !isValidPortName(p.name, p.appProtocol)
    )
    if (badPorts.length > 0) {
      const portList = badPorts
        .map((p) => (p.name ? `${p.name}:${p.port}` : `:${p.port}`))
        .join(', ')
      diagnostics.push({
        id: `IST0118:${nsName}:${svcName}`,
        code: 'IST0118',
        severity: 'warning',
        namespace: nsName,
        resourceKind: 'Service',
        resourceName: svcName,
        nativeResource: 'services',
        title: `Service port(s) missing Istio protocol prefix (${portList})`,
        detail: `Use protocol prefixes like "http-" or set appProtocol so Envoy can enable L7 routing and HTTP metrics.`,
      })
    }
  }

  // 6. IST0120: DestinationRule TLS DISABLE conflicts with STRICT PeerAuthentication
  for (const dr of data.destinationRules) {
    if (dr.spec?.trafficPolicy?.tls?.mode !== 'DISABLE') continue
    const ns = dr.metadata.namespace ?? 'default'
    const host = dr.spec?.host ?? ''
    const hostParts = shortHost(normalizeHost(host, ns)).split('.')
    const targetNs = hostParts[1] ?? ns
    const mtls = resolveNamespaceMtls(
      targetNs,
      data.peerAuthentications,
      rootNamespace
    )
    if (mtls.mode === 'STRICT') {
      diagnostics.push({
        id: `IST0120:${ns}:${dr.metadata.name}`,
        code: 'IST0120',
        severity: 'error',
        namespace: ns,
        resourceKind: 'DestinationRule',
        resourceName: dr.metadata.name,
        resourceKey: 'destinationrules',
        title: `TLS DISABLE conflicts with STRICT mTLS in "${targetNs}"`,
        detail: `DestinationRule ${ns}/${dr.metadata.name} disables client TLS for "${host}", while "${targetNs}" enforces STRICT mTLS.`,
      })
    }
  }

  // 7. IST0125: Gateway or AuthorizationPolicy selector matches 0 Pods
  for (const gw of data.gateways) {
    const selector = gw.spec?.selector
    if (!selector || Object.keys(selector).length === 0) continue
    const matched = data.pods.some((p) =>
      matchLabels(selector, p.metadata?.labels)
    )
    if (!matched) {
      diagnostics.push({
        id: `IST0125:gw:${gw.metadata.namespace}:${gw.metadata.name}`,
        code: 'IST0125',
        severity: 'warning',
        namespace: gw.metadata.namespace ?? 'default',
        resourceKind: 'Gateway',
        resourceName: gw.metadata.name,
        resourceKey: 'gateways',
        title: `Gateway selector matches 0 Pods`,
        detail: `Gateway ${gw.metadata.namespace}/${gw.metadata.name} selector (${Object.entries(
          selector
        )
          .map(([k, v]) => `${k}=${v}`)
          .join(', ')}) does not match any Pod in the cluster.`,
      })
    }
  }

  for (const ap of data.authorizationPolicies) {
    const selector = ap.spec?.selector?.matchLabels
    if (!selector || Object.keys(selector).length === 0) continue
    const ns = ap.metadata.namespace ?? 'default'
    const matched = data.pods.some(
      (p) =>
        p.metadata?.namespace === ns &&
        matchLabels(selector, p.metadata?.labels)
    )
    if (!matched) {
      diagnostics.push({
        id: `IST0125:ap:${ns}:${ap.metadata.name}`,
        code: 'IST0125',
        severity: 'warning',
        namespace: ns,
        resourceKind: 'AuthorizationPolicy',
        resourceName: ap.metadata.name,
        resourceKey: 'authorizationpolicies',
        title: `AuthorizationPolicy selector matches 0 Pods`,
        detail: `AuthorizationPolicy ${ns}/${ap.metadata.name} selector matches no Pods in namespace "${ns}".`,
      })
    }
  }

  return diagnostics.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'error' ? -1 : 1
    return a.code.localeCompare(b.code) || a.id.localeCompare(b.id)
  })
}

export function getDiagnosticsForResource(
  diagnostics: MeshDiagnostic[],
  resourceKey: IstioResourceKey,
  namespace: string | undefined,
  name: string
): MeshDiagnostic[] {
  return diagnostics.filter(
    (d) =>
      d.resourceKey === resourceKey &&
      d.resourceName === name &&
      (!namespace || d.namespace === namespace)
  )
}

export function summarizeAuthZPolicy(policy: AuthorizationPolicy): string[] {
  const action = policy.spec?.action ?? 'ALLOW'
  const rules = policy.spec?.rules ?? []
  if (rules.length === 0) {
    return [
      action === 'ALLOW'
        ? 'ALLOW nothing (deny-all default when rules are empty)'
        : `${action} all matching traffic`,
    ]
  }
  return rules.map((rule) => {
    const sources = (rule.from ?? [])
      .map((f) => {
        const s = f.source
        if (!s) return '*'
        const parts: string[] = []
        if (s.principals?.length)
          parts.push(
            s.principals
              .map((p) => p.replace(/^cluster\.local\/ns\//, ''))
              .join(', ')
          )
        if (s.namespaces?.length) parts.push(`ns:${s.namespaces.join(',')}`)
        if (s.ipBlocks?.length) parts.push(`ip:${s.ipBlocks.join(',')}`)
        return parts.join(' & ') || '*'
      })
      .join(' | ')

    const ops = (rule.to ?? [])
      .map((t) => {
        const op = t.operation
        if (!op) return '*'
        const methods = op.methods?.join(',') ?? ''
        const paths = op.paths?.join(',') ?? ''
        const ports = op.ports?.length ? `:${op.ports.join(',')}` : ''
        return `${methods} ${paths}${ports}`.trim() || '*'
      })
      .join(' | ')

    return `${action}: ${sources || 'any source'} → ${ops || 'any operation'}`
  })
}

export function resolvePodMeshInfo(
  pod: Pod,
  namespace: Namespace | undefined,
  peerAuths: PeerAuthentication[],
  authPolicies: AuthorizationPolicy[],
  rootNamespace = 'istio-system'
) {
  const ns = pod.metadata?.namespace ?? 'default'
  const proxyContainer = getIstioProxyContainer(pod)
  const hasSidecar = Boolean(proxyContainer)
  const ambient = isAmbientPod(pod, namespace)
  const proxyVersion = extractProxyVersion(proxyContainer?.image)
  const sa = pod.spec?.serviceAccountName ?? 'default'
  const spiffe = `spiffe://cluster.local/ns/${ns}/sa/${sa}`

  const workloadPeerAuth = peerAuths.find(
    (pa) =>
      pa.metadata.namespace === ns &&
      pa.spec?.selector?.matchLabels &&
      matchLabels(pa.spec.selector.matchLabels, pod.metadata?.labels)
  )
  const nsMtls = resolveNamespaceMtls(ns, peerAuths, rootNamespace)
  const effectiveMtls: MtlsMode =
    workloadPeerAuth?.spec?.mtls?.mode &&
    workloadPeerAuth.spec.mtls.mode !== 'UNSET'
      ? workloadPeerAuth.spec.mtls.mode
      : nsMtls.mode

  const matchingAuthPolicies = authPolicies.filter((ap) => {
    if (
      ap.metadata.namespace !== ns &&
      ap.metadata.namespace !== rootNamespace
    ) {
      return false
    }
    const sel = ap.spec?.selector?.matchLabels
    if (!sel || Object.keys(sel).length === 0) return true
    return (
      ap.metadata.namespace === ns && matchLabels(sel, pod.metadata?.labels)
    )
  })

  return {
    hasSidecar,
    ambient,
    mode: hasSidecar ? 'sidecar' : ambient ? 'ambient' : 'unmanaged',
    proxyContainerName: proxyContainer?.name,
    proxyVersion,
    spiffe,
    effectiveMtls,
    matchingAuthPolicies,
  } as const
}

export function resolveServiceIstioPolicies(
  service: Service,
  virtualServices: VirtualService[],
  destinationRules: DestinationRule[],
  peerAuths: PeerAuthentication[],
  authPolicies: AuthorizationPolicy[],
  pods: Pod[],
  rootNamespace = 'istio-system'
) {
  const ns = service.metadata?.namespace ?? 'default'
  const name = service.metadata?.name ?? ''
  const fqdn = normalizeHost(name, ns)

  const matchingVS = virtualServices.filter((vs) => {
    const vsNs = vs.metadata.namespace ?? 'default'
    const hostMatch = (vs.spec?.hosts ?? []).some(
      (h) => normalizeHost(h, vsNs) === fqdn
    )
    const routeMatch = (vs.spec?.http ?? []).some((r) =>
      (r.route ?? []).some(
        (d) => normalizeHost(d.destination.host, vsNs) === fqdn
      )
    )
    return hostMatch || routeMatch
  })

  const matchingDR = destinationRules.filter((dr) => {
    if (!dr.spec?.host) return false
    return normalizeHost(dr.spec.host, dr.metadata.namespace) === fqdn
  })

  const servicePods = pods.filter(
    (p) =>
      p.metadata?.namespace === ns &&
      service.spec?.selector &&
      Object.keys(service.spec.selector).length > 0 &&
      matchLabels(service.spec.selector, p.metadata?.labels)
  )

  const mtls = resolveNamespaceMtls(ns, peerAuths, rootNamespace)

  const matchingAuthPolicies = authPolicies.filter((ap) => {
    if (ap.metadata.namespace !== ns && ap.metadata.namespace !== rootNamespace)
      return false
    const sel = ap.spec?.selector?.matchLabels
    if (!sel || Object.keys(sel).length === 0) return true
    return (
      ap.metadata.namespace === ns &&
      servicePods.some((p) => matchLabels(sel, p.metadata?.labels))
    )
  })

  return {
    fqdn,
    matchingVS,
    matchingDR,
    servicePods,
    mtls,
    matchingAuthPolicies,
    istioResources,
  }
}
