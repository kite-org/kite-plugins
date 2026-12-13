import type { CoreV1 } from '@kite-dev/plugin-sdk/k8s'
import {
  useResources,
  type KubernetesResource,
} from '@kite-dev/plugin-sdk/resources'

import {
  resources,
  type FluxResource,
  type HelmRelease,
  type Kustomization,
  type ResourceType,
  type Source,
} from './resources'

const refreshInterval = 30_000
const eventReference = { group: '', resource: 'events' }
const groups = new Set<string>(
  Object.values(resources).map(({ reference }) => reference.group)
)

type FluxEvent = CoreV1.Event & KubernetesResource

export interface Item {
  type: ResourceType
  resource: FluxResource
}

interface Query {
  data?: unknown[]
  error: Error | null
  isLoading: boolean
}

function isMissing(query: Query) {
  return !!query.error?.message.includes('CustomResourceDefinition not found')
}

function combine(queries: Partial<Record<ResourceType, Query>>) {
  const entries = Object.entries(queries) as [ResourceType, Query][]
  return {
    items: entries.flatMap(([type, query]) =>
      // A removed CRD leaves the last result in the cache.
      isMissing(query)
        ? []
        : ((query.data ?? []) as FluxResource[]).map((resource): Item => ({
            type,
            resource,
          }))
    ),
    errors: entries.flatMap(([type, query]) =>
      query.error && !isMissing(query)
        ? [`${resources[type].kind}: ${query.error.message}`]
        : []
    ),
    isLoading: entries.some(([, query]) => query.isLoading),
  }
}

export function eventTime(event: CoreV1.Event) {
  return (
    event.series?.lastObservedTime ??
    event.lastTimestamp ??
    event.eventTime ??
    event.metadata.creationTimestamp ??
    ''
  )
}

export function useFluxData(namespace: string) {
  const options = { namespace, refreshInterval }
  const kustomizations = useResources<Kustomization>(
    resources.kustomizations.reference,
    options
  )
  const helmreleases = useResources<HelmRelease>(
    resources.helmreleases.reference,
    options
  )
  const gitrepositories = useResources<Source>(
    resources.gitrepositories.reference,
    options
  )
  const ocirepositories = useResources<Source>(
    resources.ocirepositories.reference,
    options
  )
  const helmrepositories = useResources<Source>(
    resources.helmrepositories.reference,
    options
  )
  const helmcharts = useResources<Source>(
    resources.helmcharts.reference,
    options
  )
  const buckets = useResources<Source>(resources.buckets.reference, options)

  // Field selectors cannot express OR, so each controller needs a request.
  const kustomizeEvents = useResources<FluxEvent>(eventReference, {
    ...options,
    fieldSelector: 'source=kustomize-controller',
  })
  const helmEvents = useResources<FluxEvent>(eventReference, {
    ...options,
    fieldSelector: 'source=helm-controller',
  })
  const sourceEvents = useResources<FluxEvent>(eventReference, {
    ...options,
    fieldSelector: 'source=source-controller',
  })

  const sources = {
    gitrepositories,
    ocirepositories,
    helmrepositories,
    helmcharts,
    buckets,
  }
  const resourceQueries = [
    kustomizations,
    helmreleases,
    ...Object.values(sources),
  ]
  const eventQueries = [kustomizeEvents, helmEvents, sourceEvents]
  const queries = [...resourceQueries, ...eventQueries]

  return {
    installed: !resourceQueries.every(isMissing),
    isFetching: queries.some((query) => query.isFetching),
    refetch: () => Promise.all(queries.map((query) => query.refetch())),
    kustomizations: combine({ kustomizations }),
    helmreleases: combine({ helmreleases }),
    sources: combine(sources),
    events: {
      items: eventQueries
        .flatMap((query) => query.data ?? [])
        .filter((event) =>
          groups.has(event.involvedObject.apiVersion?.split('/')[0] ?? '')
        )
        .sort(
          (a, b) => Date.parse(eventTime(b)) - Date.parse(eventTime(a)) || 0
        ),
      errors: [
        ...new Set(
          eventQueries.flatMap((query) =>
            query.error ? [query.error.message] : []
          )
        ),
      ],
      isLoading: eventQueries.some((query) => query.isLoading),
    },
  }
}
