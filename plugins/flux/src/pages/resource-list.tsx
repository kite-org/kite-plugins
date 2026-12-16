import { useState } from 'react'
import { useNamespace } from '@kite-dev/plugin-sdk/hooks'
import { useResources } from '@kite-dev/plugin-sdk/resources'
import { ResourceTable, type ColumnDef } from '@kite-dev/plugin-sdk/ui'

import {
  formatDate,
  ObjectLink,
  ResourceLink,
  StatusBadge,
} from '../components/common'
import { useTranslation } from '../i18n'
import {
  findCondition,
  getSource,
  getStatus,
  helmReleaseVersion,
  resources,
  shortRevision,
  type HelmRelease,
  type Kustomization,
  type WorkloadType,
} from '../resources'
import styles from '../style.module.css'

type Workload = Kustomization | HelmRelease

export default function ResourceList({ type }: { type: WorkloadType }) {
  const { t, language } = useTranslation()
  const { namespace, setNamespace } = useNamespace()
  const [refreshInterval, setRefreshInterval] = useState(0)
  const query = useResources<Workload>(resources[type].reference, {
    namespace,
    refreshInterval,
  })
  const typeColumns: Record<WorkloadType, ColumnDef<Workload>[]> = {
    kustomizations: [
      {
        id: 'revision',
        header: t('fields.revision'),
        accessorFn: (resource) =>
          shortRevision(
            (resource as Kustomization).status?.lastAppliedRevision
          ) ?? '—',
      },
    ],
    helmreleases: [
      {
        id: 'chart',
        header: t('fields.chart'),
        accessorFn: (resource) => {
          const release = resource as HelmRelease
          return (
            release.spec.chart?.spec.chart ??
            release.status?.history?.[0]?.chartName ??
            '—'
          )
        },
      },
      {
        id: 'version',
        header: t('fields.version'),
        accessorFn: (resource) =>
          shortRevision(helmReleaseVersion(resource as HelmRelease)) ?? '—',
      },
    ],
  }
  const columns: ColumnDef<Workload>[] = [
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
    {
      id: 'status',
      header: t('fields.status'),
      accessorFn: (resource) => t(`status.${getStatus(resource)}`),
      cell: ({ row }) => <StatusBadge status={getStatus(row.original)} />,
    },
    {
      id: 'source',
      header: t('fields.source'),
      accessorFn: (resource) => {
        const source = getSource(resource)
        return source ? `${source.kind}/${source.name}` : ''
      },
      cell: ({ row }) => {
        const source = getSource(row.original)
        return source ? (
          <ObjectLink
            reference={source}
            namespace={row.original.metadata.namespace}
          />
        ) : (
          '—'
        )
      },
    },
    ...typeColumns[type],
    {
      id: 'message',
      header: t('fields.message'),
      accessorFn: (resource) => findCondition(resource, 'Ready')?.message ?? '',
      cell: ({ getValue }) => {
        const message = getValue() as string
        return (
          <span className={styles.truncate} title={message}>
            {message || '—'}
          </span>
        )
      },
    },
    {
      accessorKey: 'metadata.creationTimestamp',
      header: t('fields.created'),
      cell: ({ getValue }) => (
        <span className={styles.date}>
          {formatDate(getValue() as string | undefined, language)}
        </span>
      ),
    },
  ]
  return (
    <ResourceTable
      id={`flux-${type}`}
      resourceName={t(`resources.${type}`)}
      data={query.data}
      columns={columns}
      isLoading={query.isLoading}
      error={query.error}
      onRefresh={query.refetch}
      namespace={{ value: namespace, onChange: setNamespace }}
      refreshInterval={refreshInterval}
      onRefreshIntervalChange={setRefreshInterval}
      emptyState={<p className={styles.empty}>{t('common.empty')}</p>}
    />
  )
}
