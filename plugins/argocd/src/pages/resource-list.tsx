import { useMemo, useState } from 'react'
import { useNamespace } from '@kite-dev/plugin-sdk/hooks'
import { useResources } from '@kite-dev/plugin-sdk/resources'
import { Button, ResourceTable, type ColumnDef } from '@kite-dev/plugin-sdk/ui'

import {
  DateCell,
  HealthBadge,
  ResourceLink,
  Status,
  SyncBadge,
} from '../components/common'
import { useTranslation } from '../i18n'
import {
  appSources,
  autoSync,
  destinationLabel,
  lastSyncTime,
  operationInProgress,
  resources,
  shortRevision,
  sourceLabel,
  syncedRevisions,
  type Application,
  type ApplicationSet,
  type AppProject,
  type ArgoResource,
  type ResourceType,
} from '../resources'
import styles from './page.module.css'

type Filter = 'all' | 'outOfSync' | 'unhealthy'

const isApp = (resource: ArgoResource): resource is Application =>
  resource.kind === 'Application'
const outOfSync = (app: Application) => app.status?.sync?.status === 'OutOfSync'
const unhealthy = (app: Application) =>
  (app.status?.health?.status ?? 'Unknown') !== 'Healthy'

export default function ResourceListPage({ type }: { type: ResourceType }) {
  const definition = resources[type]
  const { namespace, setNamespace } = useNamespace()
  const { t, language } = useTranslation()
  const [refreshInterval, setRefreshInterval] = useState(0)
  const [filter, setFilter] = useState<Filter>('all')
  const query = useResources<ArgoResource>(definition.reference, {
    refreshInterval,
  })
  // Projects count the Applications that belong to them.
  const apps = useResources<Application>(resources.applications.reference, {
    enabled: type === 'appprojects',
    staleTime: 30_000,
  })

  const applications = useMemo(
    () => (query.data ?? []).filter(isApp),
    [query.data]
  )
  const data = useMemo(() => {
    if (type !== 'applications' || filter === 'all') return query.data
    return applications.filter(filter === 'outOfSync' ? outOfSync : unhealthy)
  }, [applications, filter, query.data, type])

  const columns: ColumnDef<ArgoResource, unknown>[] = [
    {
      accessorKey: 'metadata.name',
      header: t('fields.name'),
      cell: ({ row }) => (
        <ResourceLink
          type={type}
          name={row.original.metadata.name}
          namespace={row.original.metadata.namespace}
        />
      ),
    },
    { accessorKey: 'metadata.namespace', header: t('fields.namespace') },
  ]

  if (type === 'applications') {
    const app = (resource: ArgoResource) => resource as Application
    columns.push(
      {
        id: 'project',
        header: t('fields.project'),
        accessorFn: (resource) => app(resource).spec.project,
      },
      {
        id: 'sync',
        header: t('fields.sync'),
        accessorFn: (resource) =>
          operationInProgress(app(resource))
            ? 'Syncing'
            : (app(resource).status?.sync?.status ?? 'Unknown'),
        cell: ({ row }) =>
          operationInProgress(app(row.original)) ? (
            <Status tone="info">{t('sync.syncing')}</Status>
          ) : (
            <SyncBadge status={app(row.original).status?.sync?.status} />
          ),
      },
      {
        id: 'health',
        header: t('fields.health'),
        accessorFn: (resource) =>
          app(resource).status?.health?.status ?? 'Unknown',
        cell: ({ row }) => (
          <HealthBadge
            status={app(row.original).status?.health?.status}
            message={app(row.original).status?.health?.message}
          />
        ),
      },
      {
        id: 'source',
        header: t('fields.source'),
        accessorFn: (resource) =>
          appSources(app(resource)).map(sourceLabel).join(', '),
        cell: ({ row }) => {
          const sources = appSources(app(row.original))
          const label = sources.map(sourceLabel).join('\n')
          return (
            <span className={styles.domains} title={label}>
              {sources.length > 1
                ? t('fields.sourceCount', { count: sources.length })
                : sources[0]
                  ? sourceLabel(sources[0])
                  : '—'}
            </span>
          )
        },
      },
      {
        id: 'revision',
        header: t('fields.revision'),
        accessorFn: (resource) =>
          syncedRevisions(app(resource)).map(shortRevision).join(', '),
        cell: ({ getValue }) => (
          <span className={styles.mono}>{String(getValue() || '—')}</span>
        ),
      },
      {
        id: 'destination',
        header: t('fields.destination'),
        accessorFn: (resource) =>
          destinationLabel(app(resource).spec.destination),
      },
      {
        id: 'autoSync',
        header: t('fields.autoSync'),
        accessorFn: (resource) => {
          const auto = autoSync(app(resource))
          if (!auto.enabled) return t('autoSync.off')
          return [
            t('autoSync.on'),
            auto.prune && t('autoSync.prune'),
            auto.selfHeal && t('autoSync.selfHeal'),
          ]
            .filter(Boolean)
            .join(' · ')
        },
      },
      {
        id: 'lastSync',
        header: t('fields.lastSync'),
        accessorFn: (resource) => lastSyncTime(app(resource)),
        sortingFn: 'datetime',
        cell: ({ getValue }) => (
          <DateCell
            value={getValue() as string | undefined}
            language={language}
          />
        ),
      }
    )
  }

  if (type === 'appprojects') {
    const project = (resource: ArgoResource) => resource as AppProject
    columns.push(
      {
        id: 'description',
        header: t('fields.description'),
        accessorFn: (resource) => project(resource).spec.description ?? '—',
      },
      {
        id: 'sourceRepos',
        header: t('fields.sourceRepos'),
        accessorFn: (resource) =>
          (project(resource).spec.sourceRepos ?? []).join(', ') || '—',
        cell: ({ getValue }) => (
          <span className={styles.domains} title={String(getValue())}>
            {String(getValue())}
          </span>
        ),
      },
      {
        id: 'destinations',
        header: t('fields.destinations'),
        accessorFn: (resource) =>
          (project(resource).spec.destinations ?? [])
            .map(destinationLabel)
            .join(', ') || '—',
        cell: ({ getValue }) => (
          <span className={styles.domains} title={String(getValue())}>
            {String(getValue())}
          </span>
        ),
      },
      {
        id: 'applications',
        header: t('resources.applications'),
        accessorFn: (resource) =>
          apps.data?.filter(
            (item) => item.spec.project === resource.metadata.name
          ).length,
        cell: ({ getValue }) =>
          getValue() === undefined ? '—' : String(getValue()),
      }
    )
  }

  if (type === 'applicationsets') {
    const set = (resource: ArgoResource) => resource as ApplicationSet
    columns.push(
      {
        id: 'generators',
        header: t('fields.generators'),
        accessorFn: (resource) =>
          (set(resource).spec.generators ?? [])
            .flatMap((generator) => Object.keys(generator))
            .join(', ') || '—',
      },
      {
        id: 'applications',
        header: t('resources.applications'),
        accessorFn: (resource) => set(resource).status?.resources?.length ?? 0,
      },
      {
        id: 'status',
        header: t('fields.status'),
        accessorFn: (resource) =>
          set(resource).status?.conditions?.find(
            (condition) =>
              condition.type === 'ErrorOccurred' && condition.status === 'True'
          )?.message ?? '',
        cell: ({ getValue }) =>
          getValue() ? (
            <Status tone="danger" title={String(getValue())}>
              {t('appSet.error')}
            </Status>
          ) : (
            <Status tone="success">{t('appSet.ok')}</Status>
          ),
      }
    )
  }

  const search = (resource: ArgoResource, value: string) => {
    const needle = value.toLowerCase()
    const values = [
      resource.metadata.name,
      resource.metadata.namespace,
      ...Object.values(resource.metadata.labels ?? {}),
    ]
    if (isApp(resource)) {
      values.push(
        resource.spec.project,
        resource.status?.sync?.status,
        resource.status?.health?.status,
        destinationLabel(resource.spec.destination),
        ...appSources(resource).map(sourceLabel),
        ...syncedRevisions(resource),
        ...(resource.status?.summary?.images ?? [])
      )
    }
    return values.some((candidate) => candidate?.toLowerCase().includes(needle))
  }

  const missingCRD = query.error?.message.includes(
    'CustomResourceDefinition not found'
  )
  if (missingCRD)
    return (
      <div className={styles.empty} role="alert">
        <h2 className={styles.sectionTitle}>{t('list.unavailable')}</h2>
        <p className={styles.muted}>{t('list.missingCrd')}</p>
        <code>
          {definition.reference.resource}.{definition.reference.group}
        </code>
        <a
          className={styles.link}
          href="https://argo-cd.readthedocs.io/en/stable/getting_started/"
          target="_blank"
          rel="noreferrer"
        >
          {t('list.installationGuide')}
        </a>
        <Button variant="outline" onClick={() => void query.refetch()}>
          {t('actions.refresh')}
        </Button>
      </div>
    )

  const counts = {
    synced: applications.filter((app) => app.status?.sync?.status === 'Synced')
      .length,
    outOfSync: applications.filter(outOfSync).length,
    unhealthy: applications.filter(unhealthy).length,
  }

  return (
    <div className={styles.page}>
      {type === 'applications' && applications.length > 0 && (
        <p className={styles.summary} aria-live="polite">
          <Status tone="success">
            {t('list.synced', { count: counts.synced })}
          </Status>
          {counts.outOfSync > 0 && (
            <Status tone="warning">
              {t('list.outOfSync', { count: counts.outOfSync })}
            </Status>
          )}
          {counts.unhealthy > 0 && (
            <Status tone="danger">
              {t('list.unhealthy', { count: counts.unhealthy })}
            </Status>
          )}
          <span className={styles.muted}>
            {t('list.total', { count: applications.length })}
          </span>
        </p>
      )}
      <ResourceTable
        id={`argocd-${type}`}
        resourceName={t(definition.label)}
        data={data}
        columns={columns}
        isLoading={query.isLoading}
        error={query.error}
        onRefresh={() => query.refetch()}
        refreshInterval={refreshInterval}
        onRefreshIntervalChange={setRefreshInterval}
        namespace={{ value: namespace, onChange: setNamespace }}
        searchQueryFilter={search}
        defaultHiddenColumns={
          type === 'applications' ? ['destination'] : undefined
        }
        extraToolbars={
          type === 'applications'
            ? (['outOfSync', 'unhealthy'] as const).map((value) => (
                <Button
                  key={value}
                  variant={filter === value ? 'default' : 'outline'}
                  size="sm"
                  aria-pressed={filter === value}
                  onClick={() =>
                    setFilter((current) => (current === value ? 'all' : value))
                  }
                >
                  {t(
                    value === 'outOfSync'
                      ? 'list.filterOutOfSync'
                      : 'list.filterUnhealthy'
                  )}
                </Button>
              ))
            : undefined
        }
        emptyState={
          <div className={styles.empty}>
            <p>{filter === 'all' ? t('list.empty') : t('list.noneMatching')}</p>
            <Button variant="outline" onClick={() => void query.refetch()}>
              {t('actions.refresh')}
            </Button>
          </div>
        }
      />
    </div>
  )
}
