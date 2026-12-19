import type {
  KubernetesResource,
  ResourceReference,
} from '@kite-dev/plugin-sdk/resources'
import type { Deployment } from 'kubernetes-types/apps/v1.js'
import type { Namespace, Pod, Service } from 'kubernetes-types/core/v1.js'

export type { Deployment, Namespace, Pod, Service }

export const coreResources = {
  namespaces: { group: '', resource: 'namespaces', scope: 'Cluster' },
  pods: { group: '', resource: 'pods', scope: 'Namespaced' },
  services: { group: '', resource: 'services', scope: 'Namespaced' },
  deployments: { group: 'apps', resource: 'deployments', scope: 'Namespaced' },
} as const satisfies Record<string, ResourceReference>

export const istioResources = {
  virtualservices: {
    group: 'networking.istio.io',
    resource: 'virtualservices',
    scope: 'Namespaced',
  },
  destinationrules: {
    group: 'networking.istio.io',
    resource: 'destinationrules',
    scope: 'Namespaced',
  },
  gateways: {
    group: 'networking.istio.io',
    resource: 'gateways',
    scope: 'Namespaced',
  },
  serviceentries: {
    group: 'networking.istio.io',
    resource: 'serviceentries',
    scope: 'Namespaced',
  },
  sidecars: {
    group: 'networking.istio.io',
    resource: 'sidecars',
    scope: 'Namespaced',
  },
  peerauthentications: {
    group: 'security.istio.io',
    resource: 'peerauthentications',
    scope: 'Namespaced',
  },
  authorizationpolicies: {
    group: 'security.istio.io',
    resource: 'authorizationpolicies',
    scope: 'Namespaced',
  },
  requestauthentications: {
    group: 'security.istio.io',
    resource: 'requestauthentications',
    scope: 'Namespaced',
  },
} as const satisfies Record<string, ResourceReference>

export type IstioResourceKey = keyof typeof istioResources

export interface WorkloadSelector {
  matchLabels?: Record<string, string>
}

export interface Destination {
  host: string
  subset?: string
  port?: { number?: number }
}

export interface HTTPRouteDestination {
  destination: Destination
  weight?: number
}

export interface HTTPStringMatch {
  exact?: string
  prefix?: string
  regex?: string
}

export interface HTTPMatchRequest {
  name?: string
  uri?: HTTPStringMatch
  method?: HTTPStringMatch
  headers?: Record<string, HTTPStringMatch>
  port?: number
}

export interface HTTPRoute {
  name?: string
  match?: HTTPMatchRequest[]
  route?: HTTPRouteDestination[]
  timeout?: string
  retries?: {
    attempts?: number
    perTryTimeout?: string
    retryOn?: string
  }
  fault?: {
    delay?: { fixedDelay?: string; percentage?: { value?: number } }
    abort?: { httpStatus?: number; percentage?: { value?: number } }
  }
}

export interface VirtualService extends KubernetesResource {
  spec?: {
    hosts?: string[]
    gateways?: string[]
    http?: HTTPRoute[]
    tcp?: Array<{ route?: HTTPRouteDestination[] }>
    tls?: Array<{ route?: HTTPRouteDestination[] }>
    exportTo?: string[]
  }
}

export interface TrafficPolicy {
  tls?: {
    mode?: 'DISABLE' | 'SIMPLE' | 'MUTUAL' | 'ISTIO_MUTUAL'
    credentialName?: string
  }
  loadBalancer?: {
    simple?: string
    consistentHash?: Record<string, unknown>
  }
  connectionPool?: {
    tcp?: { maxConnections?: number; connectTimeout?: string }
    http?: {
      http1MaxPendingRequests?: number
      http2MaxRequests?: number
      maxRequestsPerConnection?: number
    }
  }
  outlierDetection?: {
    consecutive5xxErrors?: number
    consecutiveGatewayErrors?: number
    interval?: string
    baseEjectionTime?: string
    maxEjectionPercent?: number
  }
}

export interface Subset {
  name: string
  labels?: Record<string, string>
  trafficPolicy?: TrafficPolicy
}

export interface DestinationRule extends KubernetesResource {
  spec?: {
    host?: string
    trafficPolicy?: TrafficPolicy
    subsets?: Subset[]
    exportTo?: string[]
  }
}

export interface GatewayServer {
  port?: { number?: number; name?: string; protocol?: string }
  hosts?: string[]
  tls?: { mode?: string; credentialName?: string }
}

export interface IstioGateway extends KubernetesResource {
  spec?: {
    selector?: Record<string, string>
    servers?: GatewayServer[]
  }
}

export interface ServiceEntry extends KubernetesResource {
  spec?: {
    hosts?: string[]
    addresses?: string[]
    ports?: Array<{ number?: number; name?: string; protocol?: string }>
    location?: string
    resolution?: string
  }
}

export interface IstioSidecar extends KubernetesResource {
  spec?: {
    workloadSelector?: { labels?: Record<string, string> }
    egress?: Array<{ hosts?: string[] }>
    ingress?: Array<{ port?: { number?: number; protocol?: string } }>
  }
}

export type MtlsMode = 'UNSET' | 'DISABLE' | 'PERMISSIVE' | 'STRICT'

export interface PeerAuthentication extends KubernetesResource {
  spec?: {
    selector?: WorkloadSelector
    mtls?: { mode?: MtlsMode }
    portLevelMtls?: Record<string, { mode?: MtlsMode }>
  }
}

export interface AuthZRule {
  from?: Array<{
    source?: {
      principals?: string[]
      notPrincipals?: string[]
      namespaces?: string[]
      notNamespaces?: string[]
      ipBlocks?: string[]
    }
  }>
  to?: Array<{
    operation?: {
      hosts?: string[]
      ports?: string[]
      methods?: string[]
      paths?: string[]
    }
  }>
  when?: Array<{ key: string; values?: string[]; notValues?: string[] }>
}

export interface AuthorizationPolicy extends KubernetesResource {
  spec?: {
    selector?: WorkloadSelector
    action?: 'ALLOW' | 'DENY' | 'AUDIT' | 'CUSTOM'
    rules?: AuthZRule[]
  }
}

export interface RequestAuthentication extends KubernetesResource {
  spec?: {
    selector?: WorkloadSelector
    jwtRules?: Array<{
      issuer?: string
      jwksUri?: string
      audiences?: string[]
    }>
  }
}

export interface MeshDataSnapshot {
  namespaces: Namespace[]
  pods: Pod[]
  services: Service[]
  deployments: Deployment[]
  virtualServices: VirtualService[]
  destinationRules: DestinationRule[]
  gateways: IstioGateway[]
  serviceEntries: ServiceEntry[]
  sidecars: IstioSidecar[]
  peerAuthentications: PeerAuthentication[]
  authorizationPolicies: AuthorizationPolicy[]
  requestAuthentications: RequestAuthentication[]
}

export function normalizeHost(host: string, namespace?: string): string {
  const trimmed = host.trim().toLowerCase()
  if (!trimmed || trimmed === '*') return trimmed
  if (trimmed.includes('.')) {
    if (trimmed.endsWith('.svc.cluster.local')) return trimmed
    const parts = trimmed.split('.')
    if (parts.length === 2) return `${parts[0]}.${parts[1]}.svc.cluster.local`
    return trimmed
  }
  return namespace ? `${trimmed}.${namespace}.svc.cluster.local` : trimmed
}

export function shortHost(host: string): string {
  return host.replace(/\.svc\.cluster\.local$/, '')
}

export function matchLabels(
  selector: Record<string, string> | undefined,
  labels: Record<string, string> | undefined
): boolean {
  if (!selector || Object.keys(selector).length === 0) return true
  if (!labels) return false
  return Object.entries(selector).every(([key, value]) => labels[key] === value)
}

export function hasIstioSidecar(pod: Pod): boolean {
  return (
    pod.spec?.containers?.some((c) => c.name === 'istio-proxy') ||
    pod.spec?.initContainers?.some(
      (c) => c.name === 'istio-proxy' && c.restartPolicy === 'Always'
    ) ||
    false
  )
}

export function getIstioProxyContainer(pod: Pod) {
  return (
    pod.spec?.containers?.find((c) => c.name === 'istio-proxy') ??
    pod.spec?.initContainers?.find(
      (c) => c.name === 'istio-proxy' && c.restartPolicy === 'Always'
    )
  )
}

export function isAmbientPod(pod: Pod, namespace?: Namespace): boolean {
  if (pod.metadata?.annotations?.['ambient.istio.io/redirection'] === 'enabled')
    return true
  if (pod.metadata?.labels?.['istio.io/dataplane-mode'] === 'ambient')
    return true
  if (
    pod.metadata?.labels?.['istio.io/dataplane-mode'] === 'none' ||
    hasIstioSidecar(pod)
  )
    return false
  return namespace?.metadata?.labels?.['istio.io/dataplane-mode'] === 'ambient'
}

export function extractProxyVersion(image?: string): string | undefined {
  if (!image) return undefined
  const tag = image.split(':').at(-1)
  if (!tag || tag.includes('/')) return undefined
  return tag.replace(/^v/, '')
}

export function formatAge(timestamp?: string): string {
  if (!timestamp) return '-'
  const diff = Date.now() - Date.parse(timestamp)
  if (Number.isNaN(diff) || diff < 0) return '-'
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return '<1m'
  if (mins < 60) return `${mins}m`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h`
  return `${Math.floor(hours / 24)}d`
}
