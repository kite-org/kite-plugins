import { useMemo, useState } from 'react'
import { useNamespace } from '@kite-dev/plugin-sdk/hooks'
import { useResources } from '@kite-dev/plugin-sdk/resources'
import { Button, ResourceTable, type ColumnDef } from '@kite-dev/plugin-sdk/ui'

import {
  DateCell,
  ReadyBadge,
  ResourceLink,
  SecretLink,
  SourceList,
  Status,
} from '../components/common'
import { useRefreshLabel } from '../components/refresh'
import { useTranslation } from '../i18n'
import {
  getCondition,
  providerType,
  resources,
  sources,
  targetSecretName,
  usesStore,
  type ClusterExternalSecret,
  type ESOResource,
  type ExternalSecret,
  type PushSecret,
  type ResourceType,
  type SecretStore,
} from '../resources'
import styles from './page.module.css'

const isFailing = (resource: ESOResource) =>
  getCondition(resource)?.status === 'False'

export default function ResourceListPage({ type }: { type: ResourceType }) {
  const definition = resources[type]
  const clusterScoped = definition.reference.scope === 'Cluster'
  const { namespace, setNamespace } = useNamespace()
  const { t, language } = useTranslation()
  const refreshLabel = useRefreshLabel()
  const [refreshInterval, setRefreshInterval] = useState(0)
  const [failingOnly, setFailingOnly] = useState(false)
  const query = useResources<ESOResource>(definition.reference, {
    refreshInterval,
  })
  const isStore = type === 'secretstores' || type === 'clustersecretstores'
  // Stores show how many ExternalSecrets read from them.
  const externalSecrets = useResources<ExternalSecret>(
    resources.externalsecrets.reference,
    {
      namespace: type === 'clustersecretstores' ? '_all' : undefined,
      enabled: isStore,
      staleTime: 30_000,
    }
  )

  const data = useMemo(
    () => (failingOnly ? query.data?.filter(isFailing) : query.data),
    [failingOnly, query.data]
  )
  const failing = query.data?.filter(isFailing).length ?? 0
  const ready =
    query.data?.filter((item) => getCondition(item)?.status === 'True')
      .length ?? 0

  const columns: ColumnDef<ESOResource, unknown>[] = [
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
    ...(clusterScoped
      ? []
      : [{ accessorKey: 'metadata.namespace', header: t('fields.namespace') }]),
    {
      id: 'status',
      header: t('fields.status'),
      accessorFn: (resource) => getCondition(resource)?.reason ?? '',
      cell: ({ row }) => <ReadyBadge resource={row.original} />,
    },
  ]

  if (type === 'externalsecrets') {
    const es = (resource: ESOResource) => resource as ExternalSecret
    columns.push(
      {
        id: 'source',
        header: t('fields.source'),
        accessorFn: (resource) =>
          sources(es(resource).spec)
            .map((source) => `${source.kind}/${source.name}`)
            .join(', '),
        cell: ({ row }) => (
          <SourceList
            items={sources(es(row.original).spec)}
            namespace={row.original.metadata.namespace}
          />
        ),
      },
      {
        id: 'target',
        header: t('fields.targetSecret'),
        accessorFn: (resource) => targetSecretName(es(resource)),
        cell: ({ row }) => (
          <SecretLink
            name={targetSecretName(es(row.original))}
            namespace={row.original.metadata.namespace}
          />
        ),
      },
      {
        id: 'refresh',
        header: t('fields.refresh'),
        accessorFn: (resource) => refreshLabel(es(resource).spec),
      },
      {
        id: 'lastSync',
        header: t('fields.lastSync'),
        accessorFn: (resource) => es(resource).status?.refreshTime,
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

  if (type === 'clusterexternalsecrets') {
    const ces = (resource: ESOResource) => resource as ClusterExternalSecret
    columns.push(
      {
        id: 'externalSecretName',
        header: t('fields.externalSecretName'),
        accessorFn: (resource) =>
          ces(resource).status?.externalSecretName ??
          ces(resource).spec.externalSecretName ??
          resource.metadata.name,
      },
      {
        id: 'provisioned',
        header: t('fields.provisioned'),
        accessorFn: (resource) =>
          ces(resource).status?.provisionedNamespaces?.length ?? 0,
      },
      {
        id: 'failedNamespaces',
        header: t('fields.failedNamespaces'),
        accessorFn: (resource) =>
          ces(resource).status?.failedNamespaces?.length ?? 0,
        cell: ({ getValue }) =>
          getValue() ? (
            <Status tone="danger">{String(getValue())}</Status>
          ) : (
            '0'
          ),
      }
    )
  }

  if (isStore) {
    const store = (resource: ESOResource) => resource as SecretStore
    columns.push(
      {
        id: 'provider',
        header: t('fields.provider'),
        accessorFn: (resource) => providerType(store(resource)),
      },
      {
        id: 'capabilities',
        header: t('fields.capabilities'),
        accessorFn: (resource) => store(resource).status?.capabilities ?? '—',
      },
      {
        id: 'usedBy',
        header: t('fields.usedBy'),
        accessorFn: (resource) =>
          externalSecrets.data?.filter((item) =>
            usesStore(item, store(resource))
          ).length,
        cell: ({ getValue }) =>
          getValue() === undefined ? '—' : String(getValue()),
      }
    )
  }

  if (type === 'pushsecrets') {
    const ps = (resource: ESOResource) => resource as PushSecret
    columns.push(
      {
        id: 'sourceSecret',
        header: t('fields.sourceSecret'),
        accessorFn: (resource) => ps(resource).spec.selector?.secret?.name,
        cell: ({ row }) => {
          const name = ps(row.original).spec.selector?.secret?.name
          return name ? (
            <SecretLink
              name={name}
              namespace={row.original.metadata.namespace}
            />
          ) : (
            '—'
          )
        },
      },
      {
        id: 'stores',
        header: t('fields.stores'),
        accessorFn: (resource) =>
          (ps(resource).spec.secretStoreRefs ?? [])
            .map((ref) => `${ref.kind ?? 'SecretStore'}/${ref.name ?? '*'}`)
            .join(', '),
      },
      {
        id: 'lastSync',
        header: t('fields.lastSync'),
        accessorFn: (resource) => ps(resource).status?.refreshTime,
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

  const search = (resource: ESOResource, value: string) => {
    const needle = value.toLowerCase()
    const values = [
      resource.metadata.name,
      resource.metadata.namespace,
      getCondition(resource)?.reason,
      getCondition(resource)?.message,
      ...Object.values(resource.metadata.labels ?? {}),
    ]
    if (resource.kind === 'ExternalSecret') {
      values.push(targetSecretName(resource))
      for (const source of sources(resource.spec))
        values.push(`${source.kind}/${source.name}`)
      for (const item of resource.spec.data ?? [])
        values.push(item.secretKey, item.remoteRef.key)
    }
    if (
      resource.kind === 'SecretStore' ||
      resource.kind === 'ClusterSecretStore'
    )
      values.push(providerType(resource))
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
          href="https://external-secrets.io/latest/introduction/getting-started/"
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

  return (
    <div className={styles.page}>
      {query.data && query.data.length > 0 && (
        <p className={styles.summary} aria-live="polite">
          <Status tone="success">{t('list.ready', { count: ready })}</Status>
          {failing > 0 && (
            <Status tone="danger">
              {t('list.failing', { count: failing })}
            </Status>
          )}
          <span className={styles.muted}>
            {t('list.total', { count: query.data.length })}
          </span>
        </p>
      )}
      <ResourceTable
        id={`external-secrets-${type}`}
        resourceName={t(definition.label)}
        data={data}
        columns={columns}
        isLoading={query.isLoading}
        error={query.error}
        onRefresh={() => query.refetch()}
        refreshInterval={refreshInterval}
        onRefreshIntervalChange={setRefreshInterval}
        namespace={
          clusterScoped
            ? undefined
            : { value: namespace, onChange: setNamespace }
        }
        searchQueryFilter={search}
        extraToolbars={[
          <Button
            key="failing"
            variant={failingOnly ? 'default' : 'outline'}
            size="sm"
            aria-pressed={failingOnly}
            onClick={() => setFailingOnly((value) => !value)}
          >
            {t('list.failingOnly')}
          </Button>,
        ]}
        emptyState={
          <div className={styles.empty}>
            <p>{failingOnly ? t('list.noneFailing') : t('list.empty')}</p>
            <Button variant="outline" onClick={() => void query.refetch()}>
              {t('actions.refresh')}
            </Button>
          </div>
        }
      />
    </div>
  )
}
