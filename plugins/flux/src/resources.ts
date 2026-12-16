import type { MetaV1 } from '@kite-dev/plugin-sdk/k8s'
import type { ResourceMetadata } from '@kite-dev/plugin-sdk/resources'

const kustomizeGroup = 'kustomize.toolkit.fluxcd.io'
const helmGroup = 'helm.toolkit.fluxcd.io'
const sourceGroup = 'source.toolkit.fluxcd.io'

export const resources = {
  kustomizations: {
    reference: { group: kustomizeGroup, resource: 'kustomizations' },
    kind: 'Kustomization',
  },
  helmreleases: {
    reference: { group: helmGroup, resource: 'helmreleases' },
    kind: 'HelmRelease',
  },
  gitrepositories: {
    reference: { group: sourceGroup, resource: 'gitrepositories' },
    kind: 'GitRepository',
  },
  ocirepositories: {
    reference: { group: sourceGroup, resource: 'ocirepositories' },
    kind: 'OCIRepository',
  },
  helmrepositories: {
    reference: { group: sourceGroup, resource: 'helmrepositories' },
    kind: 'HelmRepository',
  },
  helmcharts: {
    reference: { group: sourceGroup, resource: 'helmcharts' },
    kind: 'HelmChart',
  },
  buckets: {
    reference: { group: sourceGroup, resource: 'buckets' },
    kind: 'Bucket',
  },
} as const

export type ResourceType = keyof typeof resources
export type WorkloadType = 'kustomizations' | 'helmreleases'

export interface SourceReference {
  kind: string
  name: string
  namespace?: string
}

interface FluxStatus {
  observedGeneration?: number
  lastHandledReconcileAt?: string
  conditions?: MetaV1.Condition[]
}

interface FluxSpec {
  suspend?: boolean
  interval?: string
}

interface WorkloadSpec extends FluxSpec {
  dependsOn?: { name: string; namespace?: string }[]
  targetNamespace?: string
}

export interface Kustomization {
  apiVersion?: string
  kind?: string
  metadata: ResourceMetadata
  spec: WorkloadSpec & {
    path?: string
    prune?: boolean
    sourceRef: SourceReference
  }
  status?: FluxStatus & {
    lastAppliedRevision?: string
    lastAttemptedRevision?: string
    inventory?: { entries?: { id: string; v: string }[] }
  }
}

export interface HelmReleaseSnapshot {
  version: number
  status: string
  chartName: string
  chartVersion: string
  appVersion?: string
  lastDeployed?: string
}

export interface HelmRelease {
  apiVersion?: string
  kind?: string
  metadata: ResourceMetadata
  spec: WorkloadSpec & {
    chart?: {
      spec: { chart: string; version?: string; sourceRef: SourceReference }
    }
    chartRef?: SourceReference
    releaseName?: string
  }
  status?: FluxStatus & {
    lastAttemptedRevision?: string
    history?: HelmReleaseSnapshot[]
  }
}

export interface Source {
  apiVersion?: string
  kind?: string
  metadata: ResourceMetadata
  spec: FluxSpec & { type?: string; url?: string }
  status?: FluxStatus & { artifact?: { revision?: string } }
}

export type FluxResource = Kustomization | HelmRelease | Source

export const statuses = [
  'failed',
  'progressing',
  'suspended',
  'ready',
  'noStatus',
] as const
export type Status = (typeof statuses)[number]

export function findCondition(resource: FluxResource, type: string) {
  return resource.status?.conditions?.find(
    (condition) => condition.type === type
  )
}

export function getStatus(resource: FluxResource): Status {
  if (resource.spec.suspend) return 'suspended'
  const ready = findCondition(resource, 'Ready')
  if (
    ready?.status === 'False' ||
    findCondition(resource, 'Stalled')?.status === 'True'
  )
    return 'failed'
  // source-controller does not reconcile OCI HelmRepositories, so they never
  // report a status.
  if (!ready && 'type' in resource.spec && resource.spec.type === 'oci')
    return 'noStatus'
  const observed =
    ready?.observedGeneration ?? resource.status?.observedGeneration
  const stale =
    observed !== undefined && observed !== resource.metadata.generation
  return ready?.status === 'True' && !stale ? 'ready' : 'progressing'
}

export function helmReleaseVersion(release: HelmRelease) {
  return (
    release.status?.history?.[0]?.chartVersion ??
    release.status?.lastAttemptedRevision ??
    release.spec.chart?.spec.version
  )
}

export function getSource(
  resource: Kustomization | HelmRelease
): SourceReference | undefined {
  return 'sourceRef' in resource.spec
    ? resource.spec.sourceRef
    : (resource.spec.chartRef ?? resource.spec.chart?.spec.sourceRef)
}

/** Shortens the digests in revisions such as `main@sha1:<40 characters>`. */
export function shortRevision(revision: string | undefined) {
  return revision?.replace(/(sha\d+:[0-9a-f]{12})[0-9a-f]+/g, '$1')
}

export function typeOfKind(kind: string | undefined, group?: string) {
  return (Object.keys(resources) as ResourceType[]).find(
    (type) =>
      resources[type].kind === kind &&
      (group === undefined || resources[type].reference.group === group)
  )
}

/** Parses inventory IDs of the form `<namespace>_<name>_<group>_<kind>`. */
export function parseInventoryId(id: string) {
  const namespaceEnd = id.indexOf('_')
  const kindStart = id.lastIndexOf('_')
  const groupStart = id.lastIndexOf('_', kindStart - 1)
  return {
    namespace: id.slice(0, namespaceEnd),
    // RBAC names may contain colons, which the inventory stores as `__`.
    name: id.slice(namespaceEnd + 1, groupStart).replaceAll('__', ':'),
    group: id.slice(groupStart + 1, kindStart),
    kind: id.slice(kindStart + 1),
  }
}
