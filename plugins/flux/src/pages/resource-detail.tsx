import { resolveResourcePath } from '@kite-dev/plugin-sdk/navigation'
import { updateResource, useResource } from '@kite-dev/plugin-sdk/resources'
import {
  ResourceDetailShell,
  ResourceEvents,
  ResourceHistoryTable,
  ResourceOverview,
  ResourceYaml,
} from '@kite-dev/plugin-sdk/ui'
import { useNavigate, useParams } from 'react-router-dom'

import { Actions } from '../components/actions'
import {
  Conditions,
  formatDate,
  ObjectLink,
  ResourceLink,
  ResourceStatus,
  Section,
  Table,
} from '../components/common'
import { useTranslation } from '../i18n'
import {
  getSource,
  helmReleaseVersion,
  parseInventoryId,
  resources,
  shortRevision,
  type HelmRelease,
  type HelmReleaseSnapshot,
  type Kustomization,
  type WorkloadType,
} from '../resources'
import styles from '../style.module.css'

type Workload = Kustomization | HelmRelease

function Inventory({ entries }: { entries: { id: string }[] }) {
  const { t } = useTranslation()
  if (!entries.length)
    return <p className={styles.muted}>{t('common.empty')}</p>
  return (
    <Table
      headers={[t('fields.object'), t('fields.namespace'), t('fields.group')]}
    >
      {entries.map(({ id }) => {
        const { kind, name, namespace, group } = parseInventoryId(id)
        return (
          <tr key={id}>
            <td>
              <ObjectLink
                reference={{ kind, name }}
                namespace={namespace}
                group={group}
              />
            </td>
            <td>{namespace || '—'}</td>
            <td>{group || 'core'}</td>
          </tr>
        )
      })}
    </Table>
  )
}

function ReleaseHistory({ history }: { history: HelmReleaseSnapshot[] }) {
  const { t, language } = useTranslation()
  if (!history.length)
    return <p className={styles.muted}>{t('common.empty')}</p>
  return (
    <Table
      headers={[
        t('fields.release'),
        t('fields.status'),
        t('fields.chart'),
        t('fields.version'),
        t('fields.appVersion'),
        t('fields.lastDeployed'),
      ]}
    >
      {history.map((snapshot) => (
        <tr key={snapshot.version}>
          <td>{snapshot.version}</td>
          <td>{snapshot.status}</td>
          <td>{snapshot.chartName}</td>
          <td>{snapshot.chartVersion}</td>
          <td>{snapshot.appVersion || '—'}</td>
          <td className={styles.date}>
            {formatDate(snapshot.lastDeployed, language)}
          </td>
        </tr>
      ))}
    </Table>
  )
}

function Overview({
  type,
  resource,
}: {
  type: WorkloadType
  resource: Workload
}) {
  const { t } = useTranslation()
  const { name, namespace, generation } = resource.metadata
  const source = getSource(resource)
  const kustomization =
    type === 'kustomizations' ? (resource as Kustomization) : undefined
  const release =
    type === 'helmreleases' ? (resource as HelmRelease) : undefined
  return (
    <ResourceOverview
      resource={resources[type].reference}
      name={name}
      namespace={namespace}
      metadata={resource.metadata}
      relatedResources={null}
      fields={[
        {
          label: t('fields.status'),
          value: <ResourceStatus resource={resource} />,
        },
        {
          label: t('fields.source'),
          value: source ? (
            <ObjectLink reference={source} namespace={namespace} />
          ) : (
            '—'
          ),
        },
        ...(kustomization
          ? [
              {
                label: t('fields.path'),
                value: kustomization.spec.path || './',
                mono: true,
              },
              {
                label: t('fields.prune'),
                value: t(kustomization.spec.prune ? 'common.yes' : 'common.no'),
              },
              {
                label: t('fields.appliedRevision'),
                value:
                  shortRevision(kustomization.status?.lastAppliedRevision) ??
                  '—',
                mono: true,
              },
              {
                label: t('fields.attemptedRevision'),
                value:
                  shortRevision(kustomization.status?.lastAttemptedRevision) ??
                  '—',
                mono: true,
              },
            ]
          : []),
        ...(release
          ? [
              {
                label: t('fields.chart'),
                value:
                  release.spec.chart?.spec.chart ??
                  release.status?.history?.[0]?.chartName ??
                  '—',
              },
              {
                label: t('fields.version'),
                value: shortRevision(helmReleaseVersion(release)) ?? '—',
                mono: true,
              },
            ]
          : []),
        {
          label: t('fields.targetNamespace'),
          // Without a target, Helm installs into the release's own namespace,
          // while a Kustomization keeps the namespaces from its manifests.
          value:
            resource.spec.targetNamespace ?? (release ? namespace : undefined),
        },
        { label: t('fields.interval'), value: resource.spec.interval ?? '—' },
      ].map((field) => ({ ...field, value: field.value ?? '—' }))}
    >
      <div className={styles.stack}>
        <Section title={t('sections.conditions')}>
          <Conditions
            conditions={resource.status?.conditions}
            generation={generation}
          />
        </Section>
        {!!resource.spec.dependsOn?.length && (
          <Section title={t('sections.dependsOn')}>
            <ul className={styles.list}>
              {resource.spec.dependsOn.map((dependency) => {
                const dependencyNamespace = dependency.namespace ?? namespace
                return (
                  <li key={`${dependencyNamespace}/${dependency.name}`}>
                    <ResourceLink
                      type={type}
                      name={dependency.name}
                      namespace={dependencyNamespace}
                    />
                    {dependencyNamespace !== namespace && (
                      <span className={styles.muted}>
                        {' '}
                        ({dependencyNamespace})
                      </span>
                    )}
                  </li>
                )
              })}
            </ul>
          </Section>
        )}
        {kustomization && (
          <Section title={t('sections.inventory')}>
            <Inventory
              entries={kustomization.status?.inventory?.entries ?? []}
            />
          </Section>
        )}
        {release && (
          <Section title={t('sections.releaseHistory')}>
            <ReleaseHistory history={release.status?.history ?? []} />
          </Section>
        )}
      </div>
    </ResourceOverview>
  )
}

export default function ResourceDetail({ type }: { type: WorkloadType }) {
  const { t } = useTranslation()
  const { namespace, name = '' } = useParams<{
    namespace: string
    name: string
  }>()
  const navigate = useNavigate()
  const { reference, kind } = resources[type]
  const query = useResource<Workload>(reference, name, { namespace })
  return (
    <ResourceDetailShell
      resource={reference}
      resourceLabel={kind}
      name={name}
      namespace={namespace}
      data={query.data}
      isLoading={query.isLoading}
      error={query.error}
      onRefresh={query.refetch}
      showDelete
      onDeleted={() => void navigate(resolveResourcePath(reference))}
      headerActions={
        query.data && <Actions type={type} resource={query.data} />
      }
      tabs={[
        {
          value: 'overview',
          label: t('sections.overview'),
          content: ({ resource }) => (
            <Overview type={type} resource={resource} />
          ),
        },
        {
          value: 'yaml',
          label: t('sections.yaml'),
          content: ({ resource, refreshKey }) => (
            <ResourceYaml
              key={refreshKey}
              value={resource}
              onSave={async (content) => {
                await updateResource(reference, name, content, { namespace })
                await query.refetch()
              }}
              fillHeight
            />
          ),
        },
        {
          value: 'events',
          label: t('sections.events'),
          content: ({ refreshKey }) => (
            <ResourceEvents
              key={refreshKey}
              resource={reference}
              name={name}
              namespace={namespace}
            />
          ),
        },
        {
          value: 'history',
          label: t('sections.history'),
          content: ({ resource, refreshKey }) => (
            <ResourceHistoryTable
              key={refreshKey}
              resource={reference}
              name={name}
              namespace={namespace}
              currentResource={resource}
            />
          ),
        },
      ]}
    />
  )
}
