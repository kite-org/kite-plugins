import type {
  ResourceMetadata,
  ResourceReference,
} from '@kite-dev/plugin-sdk/resources'

import type { TranslationKey } from './i18n'

export interface ApplicationSource {
  repoURL: string
  path?: string
  chart?: string
  targetRevision?: string
  ref?: string
  name?: string
  helm?: { releaseName?: string; valueFiles?: string[] }
  kustomize?: Record<string, unknown>
  directory?: Record<string, unknown>
  plugin?: { name?: string }
}

export interface ApplicationDestination {
  server?: string
  name?: string
  namespace?: string
}

export interface OperationInitiator {
  username?: string
  automated?: boolean
}

export interface SyncOperation {
  revision?: string
  revisions?: string[]
  /** Set for a partial sync of selected resources. */
  resources?: {
    group?: string
    kind: string
    name: string
    namespace?: string
  }[]
  prune?: boolean
  dryRun?: boolean
  syncOptions?: string[]
  syncStrategy?: { hook?: object; apply?: { force?: boolean } }
}

export interface RetryStrategy {
  limit?: number
  backoff?: { duration?: string; factor?: number; maxDuration?: string }
}

export interface Operation {
  sync?: SyncOperation
  initiatedBy?: OperationInitiator
  retry?: RetryStrategy
}

export type OperationPhase =
  'Running' | 'Terminating' | 'Failed' | 'Error' | 'Succeeded'

export interface SyncResultResource {
  group: string
  version?: string
  kind: string
  namespace?: string
  name: string
  status?: string
  message?: string
  hookType?: string
  hookPhase?: string
  syncPhase?: string
}

export interface ResourceStatus {
  group?: string
  version?: string
  kind: string
  namespace?: string
  name: string
  status?: 'Synced' | 'OutOfSync' | 'Unknown'
  health?: { status?: HealthStatus; message?: string }
  hook?: boolean
  requiresPruning?: boolean
  syncWave?: number
}

export type HealthStatus =
  'Healthy' | 'Progressing' | 'Degraded' | 'Suspended' | 'Missing' | 'Unknown'

export type SyncStatus = 'Synced' | 'OutOfSync' | 'Unknown'

export interface RevisionHistory {
  id: number
  revision?: string
  revisions?: string[]
  deployedAt: string
  deployStartedAt?: string
  initiatedBy?: OperationInitiator
  source?: ApplicationSource
  sources?: ApplicationSource[]
}

export interface Application {
  apiVersion: string
  kind: 'Application'
  metadata: ResourceMetadata
  operation?: Operation
  spec: {
    project: string
    source?: ApplicationSource
    sources?: ApplicationSource[]
    destination: ApplicationDestination
    syncPolicy?: {
      automated?: {
        enabled?: boolean
        prune?: boolean
        selfHeal?: boolean
        allowEmpty?: boolean
      }
      syncOptions?: string[]
      retry?: RetryStrategy
    }
  }
  status?: {
    health?: { status?: HealthStatus; message?: string }
    sync?: {
      status?: SyncStatus
      revision?: string
      revisions?: string[]
    }
    operationState?: {
      phase: OperationPhase
      message?: string
      startedAt?: string
      finishedAt?: string
      operation?: Operation
      retryCount?: number
      syncResult?: {
        revision?: string
        revisions?: string[]
        resources?: SyncResultResource[]
      }
    }
    conditions?: {
      type: string
      message?: string
      lastTransitionTime?: string
    }[]
    resources?: ResourceStatus[]
    history?: RevisionHistory[]
    reconciledAt?: string
    sourceType?: string
    sourceTypes?: string[]
    summary?: { images?: string[]; externalURLs?: string[] }
    resourceHealthSource?: string
  }
}

export interface AppProject {
  apiVersion: string
  kind: 'AppProject'
  metadata: ResourceMetadata
  spec: {
    description?: string
    sourceRepos?: string[]
    destinations?: ApplicationDestination[]
    clusterResourceWhitelist?: { group: string; kind: string }[]
    sourceNamespaces?: string[]
    roles?: { name: string }[]
    syncWindows?: { kind: string; schedule: string; duration: string }[]
  }
}

export interface ApplicationSet {
  apiVersion: string
  kind: 'ApplicationSet'
  metadata: ResourceMetadata
  spec: {
    generators?: Record<string, unknown>[]
    template?: { metadata?: { name?: string } }
    syncPolicy?: { preserveResourcesOnDeletion?: boolean }
  }
  status?: {
    conditions?: {
      type: string
      status: string
      reason?: string
      message?: string
    }[]
    resources?: {
      name: string
      namespace?: string
      status?: string
      health?: { status?: HealthStatus }
    }[]
  }
}

export type ArgoResource = Application | AppProject | ApplicationSet

export type ResourceType = 'applications' | 'applicationsets' | 'appprojects'

interface ResourceDefinition {
  kind: ArgoResource['kind']
  label: TranslationKey
  singular: TranslationKey
  reference: ResourceReference
}

const group = 'argoproj.io'

export const resources: Record<ResourceType, ResourceDefinition> = {
  applications: {
    kind: 'Application',
    label: 'resources.applications',
    singular: 'resources.application',
    reference: { group, resource: 'applications' },
  },
  applicationsets: {
    kind: 'ApplicationSet',
    label: 'resources.applicationSets',
    singular: 'resources.applicationSet',
    reference: { group, resource: 'applicationsets' },
  },
  appprojects: {
    kind: 'AppProject',
    label: 'resources.appProjects',
    singular: 'resources.appProject',
    reference: { group, resource: 'appprojects' },
  },
}

export function appSources(app: Application): ApplicationSource[] {
  return app.spec.sources?.length
    ? app.spec.sources
    : app.spec.source
      ? [app.spec.source]
      : []
}

export function sourceLabel(source: ApplicationSource): string {
  const repo = source.repoURL.replace(/^https?:\/\//, '').replace(/\.git$/, '')
  if (source.chart) return `${repo} ${source.chart}`
  if (source.path && source.path !== '.') return `${repo}/${source.path}`
  return repo
}

export function syncedRevisions(app: Application): string[] {
  const sync = app.status?.sync
  return sync?.revisions?.length
    ? sync.revisions
    : sync?.revision
      ? [sync.revision]
      : []
}

/** Git SHAs are long; chart versions and tags are shown as they are. */
export function shortRevision(revision: string | undefined): string {
  if (!revision) return '—'
  return /^[0-9a-f]{40}$/.test(revision) ? revision.slice(0, 7) : revision
}

export function destinationLabel(destination: ApplicationDestination): string {
  const cluster = destination.name ?? destination.server ?? '—'
  return destination.namespace
    ? `${cluster} / ${destination.namespace}`
    : cluster
}

/** `automated` with `enabled: false` (Argo CD 3) turns auto-sync off. */
export function autoSync(app: Application) {
  const automated = app.spec.syncPolicy?.automated
  const enabled = Boolean(automated) && automated?.enabled !== false
  return {
    enabled,
    prune: enabled && Boolean(automated?.prune),
    selfHeal: enabled && Boolean(automated?.selfHeal),
  }
}

export function operationInProgress(app: Application): boolean {
  const phase = app.status?.operationState?.phase
  return (
    Boolean(app.operation) || phase === 'Running' || phase === 'Terminating'
  )
}

export function lastSyncTime(app: Application): string | undefined {
  return (
    app.status?.operationState?.finishedAt ??
    app.status?.history?.at(-1)?.deployedAt
  )
}

export function initiatorLabel(
  initiator: OperationInitiator | undefined,
  automated: string
): string {
  if (!initiator) return '—'
  if (initiator.automated) return automated
  return initiator.username ?? '—'
}

export interface ResourceKey {
  group?: string
  kind: string
  namespace?: string
  name: string
}

/**
 * The resource Argo CD blames for the Application's health, from messages such
 * as "Caused by apps/DaemonSet:monitoring/node-exporter".
 */
export function healthCause(app: Application): ResourceKey | undefined {
  const match = app.status?.health?.message?.match(
    /^Caused by (?:([^/:\s]*)\/)?([^/:\s]+):(?:([^/\s]*)\/)?([^/\s]+)$/
  )
  if (!match) return undefined
  return {
    group: match[1] ?? '',
    kind: match[2],
    namespace: match[3] ?? '',
    name: match[4],
  }
}

export function sameResource(a: ResourceKey, b: ResourceKey): boolean {
  return (
    (a.group ?? '') === (b.group ?? '') &&
    a.kind === b.kind &&
    (a.namespace ?? '') === (b.namespace ?? '') &&
    a.name === b.name
  )
}

/**
 * Argo CD adds a History entry only for successful, full, non-dry-run syncs
 * (controller/sync.go). Returns why the latest operation is missing, if it is.
 */
export function unrecordedOperation(
  app: Application
): 'partial' | 'dryRun' | undefined {
  const state = app.status?.operationState
  const sync = state?.operation?.sync
  if (!sync || state?.phase !== 'Succeeded') return undefined
  if (sync.dryRun) return 'dryRun'
  if (sync.resources?.length) return 'partial'
  return undefined
}

export const refreshAnnotation = 'argocd.argoproj.io/refresh'

export function refreshPatch(hard: boolean) {
  return {
    metadata: {
      annotations: { [refreshAnnotation]: hard ? 'hard' : 'normal' },
    },
  }
}

/**
 * The operation Argo CD's API server writes for a sync, without a revision:
 * the controller then syncs every source to its targetRevision. Sync options
 * and retry come from the Application's sync policy, as in the API server.
 */
export function syncPatch(
  app: Application,
  options: { prune: boolean; username?: string }
) {
  const operation: Operation = {
    initiatedBy: { username: options.username ?? 'kite' },
    sync: {
      prune: options.prune,
      syncOptions: app.spec.syncPolicy?.syncOptions,
      syncStrategy: { hook: {} },
    },
  }
  if (app.spec.syncPolicy?.retry) operation.retry = app.spec.syncPolicy.retry
  return { operation }
}

/** What Argo CD's API server does to terminate a running operation. */
export function terminatePatch() {
  return { status: { operationState: { phase: 'Terminating' as const } } }
}

/** Resources Argo CD tracks carry `<app>:<group>/<kind>:<namespace>/<name>`. */
export const trackingAnnotation = 'argocd.argoproj.io/tracking-id'

export function trackingApp(
  metadata: Pick<ResourceMetadata, 'annotations'> | undefined
): string | undefined {
  const id = metadata?.annotations?.[trackingAnnotation]
  if (!id) return undefined
  const name = id.split(':')[0]
  // With applications in any namespace the app is written as <namespace>_<name>.
  return name || undefined
}

export function splitAppName(tracked: string): {
  name: string
  namespace?: string
} {
  const separator = tracked.indexOf('_')
  return separator > 0
    ? {
        namespace: tracked.slice(0, separator),
        name: tracked.slice(separator + 1),
      }
    : { name: tracked }
}

const irregularPlurals: Record<string, string> = {
  Endpoints: 'endpoints',
  Ingress: 'ingresses',
  IngressClass: 'ingressclasses',
  StorageClass: 'storageclasses',
  PriorityClass: 'priorityclasses',
  RuntimeClass: 'runtimeclasses',
}

/** Best-effort plural for links; status.resources has kinds, not plurals. */
export function pluralize(kind: string): string {
  if (irregularPlurals[kind]) return irregularPlurals[kind]
  const lower = kind.toLowerCase()
  if (/[^aeiou]y$/.test(lower)) return `${lower.slice(0, -1)}ies`
  if (/(s|x|z|ch|sh)$/.test(lower)) return `${lower}es`
  return `${lower}s`
}
