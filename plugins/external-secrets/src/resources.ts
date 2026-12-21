import type {
  ResourceMetadata,
  ResourceReference,
} from '@kite-dev/plugin-sdk/resources'

import type { TranslationKey } from './i18n'

export interface Condition {
  type: string
  status: 'True' | 'False' | 'Unknown'
  reason?: string
  message?: string
  lastTransitionTime?: string
}

interface ResourceBase {
  apiVersion: string
  metadata: ResourceMetadata
  status?: { conditions?: Condition[] }
}

export interface StoreReference {
  name?: string
  kind?: string
}

export interface GeneratorReference {
  apiVersion?: string
  kind: string
  name: string
}

export interface SourceReference {
  storeRef?: StoreReference
  generatorRef?: GeneratorReference
}

export interface ExternalSecretData {
  secretKey: string
  remoteRef: {
    key: string
    property?: string
    version?: string
  }
  sourceRef?: SourceReference
}

export interface ExternalSecretDataFrom {
  extract?: { key: string; property?: string; version?: string }
  find?: {
    path?: string
    name?: { regexp?: string }
    tags?: Record<string, string>
  }
  sourceRef?: SourceReference
}

export type RefreshPolicy = 'CreatedOnce' | 'Periodic' | 'OnChange'

export interface ExternalSecretSpec {
  secretStoreRef?: StoreReference
  refreshInterval?: string
  refreshPolicy?: RefreshPolicy
  target?: {
    name?: string
    creationPolicy?: string
    deletionPolicy?: string
    immutable?: boolean
    template?: { type?: string; engineVersion?: string }
  }
  data?: ExternalSecretData[]
  dataFrom?: ExternalSecretDataFrom[]
}

export interface ExternalSecret extends ResourceBase {
  kind: 'ExternalSecret'
  spec: ExternalSecretSpec
  status?: {
    conditions?: Condition[]
    refreshTime?: string
    syncedResourceVersion?: string
    binding?: { name?: string }
  }
}

export interface ClusterExternalSecret extends ResourceBase {
  kind: 'ClusterExternalSecret'
  spec: {
    externalSecretName?: string
    namespaces?: string[]
    namespaceSelectors?: {
      matchLabels?: Record<string, string>
      matchExpressions?: unknown[]
    }[]
    refreshTime?: string
    externalSecretSpec: ExternalSecretSpec
  }
  status?: {
    conditions?: Condition[]
    externalSecretName?: string
    provisionedNamespaces?: string[]
    failedNamespaces?: { namespace: string; reason?: string }[]
  }
}

export interface SecretStore extends ResourceBase {
  kind: 'SecretStore' | 'ClusterSecretStore'
  spec: {
    provider?: Record<string, unknown>
    refreshInterval?: number
    retrySettings?: { maxRetries?: number; retryInterval?: string }
    conditions?: {
      namespaces?: string[]
      namespaceSelector?: { matchLabels?: Record<string, string> }
      namespaceRegexes?: string[]
    }[]
  }
  status?: {
    conditions?: Condition[]
    capabilities?: string
  }
}

export interface PushSecret extends ResourceBase {
  kind: 'PushSecret'
  spec: {
    secretStoreRefs?: (StoreReference & {
      labelSelector?: { matchLabels?: Record<string, string> }
    })[]
    selector?: {
      secret?: { name?: string }
      generatorRef?: GeneratorReference
    }
    refreshInterval?: string
    updatePolicy?: string
    deletionPolicy?: string
    data?: {
      match: {
        secretKey?: string
        remoteRef: { remoteKey: string; property?: string }
      }
    }[]
  }
  status?: {
    conditions?: Condition[]
    refreshTime?: string
  }
}

export type ESOResource =
  ExternalSecret | ClusterExternalSecret | SecretStore | PushSecret

export type ResourceType =
  | 'externalsecrets'
  | 'clusterexternalsecrets'
  | 'secretstores'
  | 'clustersecretstores'
  | 'pushsecrets'

interface ResourceDefinition {
  kind: ESOResource['kind']
  label: TranslationKey
  singular: TranslationKey
  reference: ResourceReference
}

const group = 'external-secrets.io'

export const resources: Record<ResourceType, ResourceDefinition> = {
  externalsecrets: {
    kind: 'ExternalSecret',
    label: 'resources.externalSecrets',
    singular: 'resources.externalSecret',
    reference: { group, resource: 'externalsecrets' },
  },
  clusterexternalsecrets: {
    kind: 'ClusterExternalSecret',
    label: 'resources.clusterExternalSecrets',
    singular: 'resources.clusterExternalSecret',
    reference: { group, resource: 'clusterexternalsecrets', scope: 'Cluster' },
  },
  secretstores: {
    kind: 'SecretStore',
    label: 'resources.secretStores',
    singular: 'resources.secretStore',
    reference: { group, resource: 'secretstores' },
  },
  clustersecretstores: {
    kind: 'ClusterSecretStore',
    label: 'resources.clusterSecretStores',
    singular: 'resources.clusterSecretStore',
    reference: { group, resource: 'clustersecretstores', scope: 'Cluster' },
  },
  pushsecrets: {
    kind: 'PushSecret',
    label: 'resources.pushSecrets',
    singular: 'resources.pushSecret',
    reference: { group, resource: 'pushsecrets' },
  },
}

export function getCondition(resource: ESOResource, type = 'Ready') {
  return resource.status?.conditions?.find(
    (condition) => condition.type === type
  )
}

const durationUnits: Record<string, number> = {
  ns: 1e-6,
  us: 1e-3,
  µs: 1e-3,
  ms: 1,
  s: 1000,
  m: 60_000,
  h: 3_600_000,
}

/** Parses a Go duration such as "1h", "15m0s" or "0" into milliseconds. */
export function parseDuration(value: string | undefined): number | undefined {
  if (value === undefined) return undefined
  const text = value.trim()
  if (/^0+(\.0+)?$/.test(text)) return 0
  const pattern = /(\d+(?:\.\d+)?)(ns|us|µs|ms|s|m|h)/y
  let total = 0
  let consumed = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text))) {
    total += Number(match[1]) * durationUnits[match[2]]
    consumed = pattern.lastIndex
  }
  return consumed > 0 && consumed === text.length ? total : undefined
}

/** ESO's default refreshInterval when the field is omitted. */
const defaultRefreshInterval = 3_600_000

export type RefreshMode =
  | { mode: 'createdOnce' }
  | { mode: 'onChange' }
  | { mode: 'periodic'; interval: number }
  | { mode: 'once' }
  | { mode: 'unknown' }

/**
 * How ESO decides to refresh an ExternalSecret, following shouldRefresh() in
 * the ExternalSecret controller: Periodic with a zero interval syncs once and
 * then never again, even when the resource's metadata changes.
 */
export function refreshMode(spec: ExternalSecretSpec): RefreshMode {
  const policy = spec.refreshPolicy ?? 'Periodic'
  if (policy === 'CreatedOnce') return { mode: 'createdOnce' }
  if (policy === 'OnChange') return { mode: 'onChange' }
  const interval =
    spec.refreshInterval === undefined
      ? defaultRefreshInterval
      : parseDuration(spec.refreshInterval)
  if (interval === undefined) return { mode: 'unknown' }
  return interval > 0 ? { mode: 'periodic', interval } : { mode: 'once' }
}

/** Annotation changes trigger a sync only in these refresh modes. */
export function forceSyncBlocker(
  spec: ExternalSecretSpec
): TranslationKey | undefined {
  switch (refreshMode(spec).mode) {
    case 'createdOnce':
      return 'forceSync.blockedCreatedOnce'
    case 'once':
      return 'forceSync.blockedZeroInterval'
    default:
      return undefined
  }
}

export function nextRefresh(es: ExternalSecret): Date | undefined {
  const mode = refreshMode(es.spec)
  if (mode.mode !== 'periodic' || !es.status?.refreshTime) return undefined
  const last = Date.parse(es.status.refreshTime)
  return Number.isNaN(last) ? undefined : new Date(last + mode.interval)
}

/** The annotation value that `kubectl annotate ... force-sync=$(date +%s)` sets. */
export const forceSyncAnnotation = 'force-sync'

export function forceSyncPatch() {
  return {
    metadata: {
      annotations: {
        [forceSyncAnnotation]: String(Math.floor(Date.now() / 1000)),
      },
    },
  }
}

export function targetSecretName(es: ExternalSecret): string {
  return es.status?.binding?.name || es.spec.target?.name || es.metadata.name
}

export function storeKind(reference?: StoreReference) {
  return reference?.kind ?? 'SecretStore'
}

export interface Source {
  type: 'store' | 'generator'
  kind: string
  name: string
}

/** Every store or generator an ExternalSecret reads from, without duplicates. */
export function sources(spec: ExternalSecretSpec): Source[] {
  const found = new Map<string, Source>()
  const add = (source: Source) =>
    found.set(`${source.type}/${source.kind}/${source.name}`, source)
  const addReference = (reference?: SourceReference) => {
    if (reference?.generatorRef)
      add({
        type: 'generator',
        kind: reference.generatorRef.kind,
        name: reference.generatorRef.name,
      })
    else if (reference?.storeRef?.name)
      add({
        type: 'store',
        kind: storeKind(reference.storeRef),
        name: reference.storeRef.name,
      })
  }
  if (spec.secretStoreRef?.name)
    add({
      type: 'store',
      kind: storeKind(spec.secretStoreRef),
      name: spec.secretStoreRef.name,
    })
  spec.data?.forEach((item) => addReference(item.sourceRef))
  spec.dataFrom?.forEach((item) => addReference(item.sourceRef))
  return [...found.values()]
}

export function usesStore(es: ExternalSecret, store: SecretStore): boolean {
  return sources(es.spec).some(
    (source) =>
      source.type === 'store' &&
      source.kind === store.kind &&
      source.name === store.metadata.name &&
      (store.kind === 'ClusterSecretStore' ||
        es.metadata.namespace === store.metadata.namespace)
  )
}

export function providerType(store: SecretStore): string {
  return Object.keys(store.spec.provider ?? {})[0] ?? '—'
}

/** Whether a Secret was created by an ExternalSecret, and by which one. */
export function owningExternalSecret(
  metadata: Pick<ResourceMetadata, 'ownerReferences'> | undefined
): string | undefined {
  return metadata?.ownerReferences?.find(
    (owner) =>
      owner.kind === 'ExternalSecret' &&
      owner.apiVersion.startsWith(`${group}/`)
  )?.name
}

export const managedLabel = 'reconcile.external-secrets.io/managed'
