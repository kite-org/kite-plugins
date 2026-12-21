import type { MetaV1 } from '@kite-dev/plugin-sdk/k8s'
import type { ResourceMetadata } from '@kite-dev/plugin-sdk/resources'

export const group = 'gateway.networking.k8s.io'
export const resources = {
  gateways: {
    reference: { group, resource: 'gateways' },
    apiVersion: `${group}/v1`,
    kind: 'Gateway',
    label: 'resources.gateways',
    singular: 'resources.gateway',
  },
  httproutes: {
    reference: { group, resource: 'httproutes' },
    apiVersion: `${group}/v1`,
    kind: 'HTTPRoute',
    label: 'resources.httproutes',
    singular: 'resources.httproute',
  },
  backendtlspolicies: {
    reference: { group, resource: 'backendtlspolicies' },
    apiVersion: `${group}/v1`,
    kind: 'BackendTLSPolicy',
    label: 'resources.backendtlspolicies',
    singular: 'resources.backendtlspolicy',
  },
  referencegrants: {
    reference: { group, resource: 'referencegrants' },
    // v1 is only served since Gateway API 1.5.
    apiVersion: `${group}/v1beta1`,
    kind: 'ReferenceGrant',
    label: 'resources.referencegrants',
    singular: 'resources.referencegrant',
  },
} as const
export type ResourceType = keyof typeof resources

export interface ObjectReference {
  group?: string
  kind?: string
  name: string
  namespace?: string
  sectionName?: string
  port?: number
}

export interface Gateway {
  apiVersion: string
  kind: 'Gateway'
  metadata: ResourceMetadata
  spec: {
    gatewayClassName: string
    addresses?: { type?: string; value: string }[]
    listeners: {
      name: string
      hostname?: string
      port: number
      protocol: string
      tls?: { mode?: string; certificateRefs?: ObjectReference[] }
    }[]
  }
  status?: {
    addresses?: { type?: string; value: string }[]
    conditions?: MetaV1.Condition[]
    listeners?: {
      name: string
      attachedRoutes: number
      conditions?: MetaV1.Condition[]
    }[]
  }
}

export interface HTTPRoute {
  apiVersion: string
  kind: 'HTTPRoute'
  metadata: ResourceMetadata
  spec: {
    hostnames?: string[]
    parentRefs?: ObjectReference[]
    rules?: {
      matches?: {
        path?: { type?: string; value?: string }
        method?: string
        headers?: { type?: string; name: string; value: string }[]
        queryParams?: { type?: string; name: string; value: string }[]
      }[]
      backendRefs?: (ObjectReference & { weight?: number })[]
      filters?: { type: string; [key: string]: unknown }[]
    }[]
  }
  status?: {
    parents?: {
      parentRef: ObjectReference
      controllerName: string
      conditions?: MetaV1.Condition[]
    }[]
  }
}

export interface BackendTLSPolicy {
  apiVersion: string
  kind: 'BackendTLSPolicy'
  metadata: ResourceMetadata
  spec: {
    targetRefs: {
      group: string
      kind: string
      name: string
      sectionName?: string
    }[]
    validation: {
      hostname: string
      caCertificateRefs?: { group: string; kind: string; name: string }[]
      wellKnownCACertificates?: string
      subjectAltNames?: { type: string; hostname?: string; uri?: string }[]
    }
    options?: Record<string, string>
  }
  status?: {
    ancestors?: {
      ancestorRef: ObjectReference
      controllerName: string
      conditions?: MetaV1.Condition[]
    }[]
  }
}

export interface ReferenceGrant {
  apiVersion: string
  kind: 'ReferenceGrant'
  metadata: ResourceMetadata
  spec: {
    from: { group: string; kind: string; namespace: string }[]
    to: { group: string; kind: string; name?: string }[]
  }
}

export type GatewayResource =
  Gateway | HTTPRoute | BackendTLSPolicy | ReferenceGrant
