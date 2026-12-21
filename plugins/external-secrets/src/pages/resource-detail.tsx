import { resolveResourcePath } from '@kite-dev/plugin-sdk/navigation'
import {
  updateResource,
  useResource,
  useResources,
} from '@kite-dev/plugin-sdk/resources'
import {
  ResourceDetailShell,
  ResourceEvents,
  ResourceOverview,
  ResourceYaml,
} from '@kite-dev/plugin-sdk/ui'
import { useNavigate, useParams } from 'react-router-dom'

import {
  Conditions,
  DateCell,
  Fields,
  ReadyBadge,
  ResourceLink,
  SecretLink,
  Section,
  SimpleTable,
  SourceLink,
  SourceList,
  Status,
} from '../components/common'
import { ForceSyncButton } from '../components/force-sync'
import { useRefreshLabel } from '../components/refresh'
import { useTranslation } from '../i18n'
import {
  forceSyncBlocker,
  getCondition,
  nextRefresh,
  providerType,
  resources,
  sources,
  targetSecretName,
  usesStore,
  type ClusterExternalSecret,
  type ESOResource,
  type ExternalSecret,
  type ExternalSecretDataFrom,
  type PushSecret,
  type ResourceType,
  type SecretStore,
} from '../resources'
import styles from './page.module.css'

function FailureNotice({ resource }: { resource: ESOResource }) {
  const ready = getCondition(resource)
  if (ready?.status !== 'False') return null
  return (
    <p className={styles.notice} data-tone="danger" role="alert">
      <strong>{ready.reason}</strong>
      {ready.message ? `: ${ready.message}` : ''}
    </p>
  )
}

function dataFromSummary(item: ExternalSecretDataFrom): {
  type: string
  target: string
} {
  if (item.extract)
    return {
      type: 'extract',
      target: [item.extract.key, item.extract.property]
        .filter(Boolean)
        .join(' → '),
    }
  if (item.find)
    return {
      type: 'find',
      target:
        item.find.path ??
        item.find.name?.regexp ??
        Object.entries(item.find.tags ?? {})
          .map(([key, value]) => `${key}=${value}`)
          .join(', '),
    }
  if (item.sourceRef?.generatorRef) return { type: 'generator', target: '' }
  return { type: '—', target: '' }
}

function ExternalSecretOverview({
  resource,
  onRefresh,
}: {
  resource: ExternalSecret
  onRefresh: () => Promise<unknown>
}) {
  const { t, language } = useTranslation()
  const refreshLabel = useRefreshLabel()
  const { spec, status } = resource
  const namespace = resource.metadata.namespace
  const blocker = forceSyncBlocker(spec)
  const next = nextRefresh(resource)

  return (
    <>
      <FailureNotice resource={resource} />
      <div className={styles.grid}>
        <Fields
          title={t('sections.sync')}
          fields={[
            {
              label: t('fields.status'),
              value: <ReadyBadge resource={resource} />,
            },
            {
              label: t('fields.lastSync'),
              value: (
                <DateCell value={status?.refreshTime} language={language} />
              ),
            },
            {
              label: t('fields.nextSync'),
              value: next ? (
                <DateCell value={next} language={language} />
              ) : (
                t('refresh.noSchedule')
              ),
            },
            { label: t('fields.refresh'), value: refreshLabel(spec) },
            {
              label: t('fields.forceSync'),
              value: (
                <span className={styles.summary}>
                  <ForceSyncButton
                    externalSecret={resource}
                    onRefresh={onRefresh}
                  />
                  {blocker && (
                    <span className={styles.muted}>{t(blocker)}</span>
                  )}
                </span>
              ),
            },
          ]}
        />
        <Fields
          title={t('sections.target')}
          fields={[
            {
              label: t('fields.targetSecret'),
              value: (
                <SecretLink
                  name={targetSecretName(resource)}
                  namespace={namespace}
                />
              ),
            },
            {
              label: t('fields.creationPolicy'),
              value: spec.target?.creationPolicy ?? 'Owner',
            },
            {
              label: t('fields.deletionPolicy'),
              value: spec.target?.deletionPolicy ?? 'Retain',
            },
            {
              label: t('fields.template'),
              value: spec.target?.template
                ? (spec.target.template.type ?? t('common.yes'))
                : t('common.no'),
            },
            {
              label: t('fields.immutable'),
              value: spec.target?.immutable ? t('common.yes') : t('common.no'),
            },
          ]}
        />
      </div>
      <Section title={t('sections.sources')}>
        <SourceList items={sources(spec)} namespace={namespace} />
      </Section>
      {(spec.data?.length ?? 0) > 0 && (
        <Section title={t('sections.data')}>
          <SimpleTable
            caption={t('sections.data')}
            headers={[
              t('fields.secretKey'),
              t('fields.remoteKey'),
              t('fields.property'),
              t('fields.version'),
              t('fields.source'),
            ]}
            rows={(spec.data ?? []).map((item) => {
              const override = sources({ data: [item] })[0]
              return {
                key: item.secretKey,
                cells: [
                  <span className={styles.mono}>{item.secretKey}</span>,
                  <span className={styles.mono}>{item.remoteRef.key}</span>,
                  item.remoteRef.property ?? '—',
                  item.remoteRef.version ?? '—',
                  override ? (
                    <SourceLink source={override} namespace={namespace} />
                  ) : (
                    t('fields.defaultSource')
                  ),
                ],
              }
            })}
            empty={t('common.none')}
          />
        </Section>
      )}
      {(spec.dataFrom?.length ?? 0) > 0 && (
        <Section title={t('sections.dataFrom')}>
          <SimpleTable
            caption={t('sections.dataFrom')}
            headers={[
              t('fields.type'),
              t('fields.remoteKey'),
              t('fields.source'),
            ]}
            rows={(spec.dataFrom ?? []).map((item, index) => {
              const summary = dataFromSummary(item)
              const override = sources({ dataFrom: [item] })[0]
              return {
                key: String(index),
                cells: [
                  summary.type,
                  <span className={styles.mono}>{summary.target || '—'}</span>,
                  override ? (
                    <SourceLink source={override} namespace={namespace} />
                  ) : (
                    t('fields.defaultSource')
                  ),
                ],
              }
            })}
            empty={t('common.none')}
          />
        </Section>
      )}
    </>
  )
}

function ClusterExternalSecretOverview({
  resource,
}: {
  resource: ClusterExternalSecret
}) {
  const { t } = useTranslation()
  const name =
    resource.status?.externalSecretName ??
    resource.spec.externalSecretName ??
    resource.metadata.name
  const failed = resource.status?.failedNamespaces ?? []
  return (
    <>
      <FailureNotice resource={resource} />
      <Fields
        title={t('sections.overview')}
        fields={[
          {
            label: t('fields.status'),
            value: <ReadyBadge resource={resource} />,
          },
          { label: t('fields.externalSecretName'), value: name },
          {
            label: t('fields.namespaces'),
            value: resource.spec.namespaces?.join(', '),
          },
          {
            label: t('fields.namespaceSelectors'),
            value: resource.spec.namespaceSelectors?.length ? (
              <span className={styles.mono}>
                {JSON.stringify(resource.spec.namespaceSelectors)}
              </span>
            ) : undefined,
          },
          {
            label: t('fields.refreshTime'),
            value: resource.spec.refreshTime,
          },
        ]}
      />
      <Section title={t('sections.provisioned')}>
        <SimpleTable
          caption={t('sections.provisioned')}
          headers={[t('fields.namespace'), t('resources.externalSecret')]}
          rows={(resource.status?.provisionedNamespaces ?? []).map((ns) => ({
            key: ns,
            cells: [
              ns,
              <ResourceLink
                type="externalsecrets"
                name={name}
                namespace={ns}
              />,
            ],
          }))}
          empty={t('common.none')}
        />
      </Section>
      {failed.length > 0 && (
        <Section title={t('sections.failedNamespaces')}>
          <SimpleTable
            caption={t('sections.failedNamespaces')}
            headers={[t('fields.namespace'), t('fields.reason')]}
            rows={failed.map((item) => ({
              key: item.namespace,
              cells: [
                item.namespace,
                <span className={styles.message}>{item.reason ?? '—'}</span>,
              ],
            }))}
            empty={t('common.none')}
          />
        </Section>
      )}
    </>
  )
}

function StoreOverview({ resource }: { resource: SecretStore }) {
  const { t, language } = useTranslation()
  const cluster = resource.kind === 'ClusterSecretStore'
  const users = useResources<ExternalSecret>(
    resources.externalsecrets.reference,
    {
      namespace: cluster ? '_all' : resource.metadata.namespace,
    }
  )
  const using = (users.data ?? []).filter((es) => usesStore(es, resource))
  const failing = using.filter((es) => getCondition(es)?.status === 'False')

  return (
    <>
      <FailureNotice resource={resource} />
      <Fields
        title={t('sections.overview')}
        fields={[
          {
            label: t('fields.status'),
            value: <ReadyBadge resource={resource} />,
          },
          { label: t('fields.provider'), value: providerType(resource) },
          {
            label: t('fields.capabilities'),
            value: resource.status?.capabilities,
          },
          {
            label: t('fields.validationInterval'),
            value:
              resource.spec.refreshInterval !== undefined
                ? t('store.seconds', { count: resource.spec.refreshInterval })
                : undefined,
          },
          {
            label: t('fields.retries'),
            value: resource.spec.retrySettings
              ? `${resource.spec.retrySettings.maxRetries ?? '—'} × ${resource.spec.retrySettings.retryInterval ?? '—'}`
              : undefined,
          },
          ...(cluster
            ? [
                {
                  label: t('fields.allowedNamespaces'),
                  value: resource.spec.conditions?.length ? (
                    <span className={styles.mono}>
                      {JSON.stringify(resource.spec.conditions)}
                    </span>
                  ) : (
                    t('store.allNamespaces')
                  ),
                },
              ]
            : []),
        ]}
      />
      <Section
        title={
          <span className={styles.summary}>
            {t('sections.usedBy')}
            {users.data && <Status>{using.length}</Status>}
            {failing.length > 0 && (
              <Status tone="danger">
                {t('list.failing', { count: failing.length })}
              </Status>
            )}
          </span>
        }
      >
        {users.error ? (
          <p className={styles.error}>{users.error.message}</p>
        ) : (
          <SimpleTable
            caption={t('sections.usedBy')}
            headers={[
              t('fields.namespace'),
              t('fields.name'),
              t('fields.status'),
              t('fields.lastSync'),
            ]}
            rows={[
              ...failing,
              ...using.filter((es) => !failing.includes(es)),
            ].map((es) => ({
              key: `${es.metadata.namespace}/${es.metadata.name}`,
              cells: [
                es.metadata.namespace,
                <ResourceLink
                  type="externalsecrets"
                  name={es.metadata.name}
                  namespace={es.metadata.namespace}
                />,
                <ReadyBadge resource={es} />,
                <DateCell value={es.status?.refreshTime} language={language} />,
              ],
            }))}
            empty={users.isLoading ? t('common.loading') : t('store.unused')}
          />
        )}
      </Section>
    </>
  )
}

function PushSecretOverview({ resource }: { resource: PushSecret }) {
  const { t, language } = useTranslation()
  const { spec, status } = resource
  const namespace = resource.metadata.namespace
  return (
    <>
      <FailureNotice resource={resource} />
      <Fields
        title={t('sections.overview')}
        fields={[
          {
            label: t('fields.status'),
            value: <ReadyBadge resource={resource} />,
          },
          {
            label: t('fields.sourceSecret'),
            value: spec.selector?.secret?.name ? (
              <SecretLink
                name={spec.selector.secret.name}
                namespace={namespace}
              />
            ) : spec.selector?.generatorRef ? (
              `${spec.selector.generatorRef.kind}/${spec.selector.generatorRef.name}`
            ) : undefined,
          },
          {
            label: t('fields.stores'),
            value: (
              <SourceList
                items={(spec.secretStoreRefs ?? [])
                  .filter((ref) => ref.name)
                  .map((ref) => ({
                    type: 'store' as const,
                    kind: ref.kind ?? 'SecretStore',
                    name: ref.name!,
                  }))}
                namespace={namespace}
              />
            ),
          },
          {
            label: t('fields.updatePolicy'),
            value: spec.updatePolicy ?? 'Replace',
          },
          {
            label: t('fields.deletionPolicy'),
            value: spec.deletionPolicy ?? 'None',
          },
          { label: t('fields.refresh'), value: spec.refreshInterval ?? '1h' },
          {
            label: t('fields.lastSync'),
            value: <DateCell value={status?.refreshTime} language={language} />,
          },
        ]}
      />
      <Section title={t('sections.data')}>
        <SimpleTable
          caption={t('sections.data')}
          headers={[
            t('fields.secretKey'),
            t('fields.remoteKey'),
            t('fields.property'),
          ]}
          rows={(spec.data ?? []).map((item, index) => ({
            key: String(index),
            cells: [
              <span className={styles.mono}>
                {item.match.secretKey ?? t('push.wholeSecret')}
              </span>,
              <span className={styles.mono}>
                {item.match.remoteRef.remoteKey}
              </span>,
              item.match.remoteRef.property ?? '—',
            ],
          }))}
          empty={t('push.wholeSecret')}
        />
      </Section>
    </>
  )
}

function DetailOverview({
  resource,
  onRefresh,
}: {
  resource: ESOResource
  onRefresh: () => Promise<unknown>
}) {
  const { t } = useTranslation()
  const type = (Object.keys(resources) as ResourceType[]).find(
    (key) => resources[key].kind === resource.kind
  )!
  return (
    <ResourceOverview
      resource={resources[type].reference}
      name={resource.metadata.name}
      namespace={resource.metadata.namespace}
      metadata={resource.metadata}
    >
      <div className={styles.stack}>
        {resource.kind === 'ExternalSecret' && (
          <ExternalSecretOverview resource={resource} onRefresh={onRefresh} />
        )}
        {resource.kind === 'ClusterExternalSecret' && (
          <ClusterExternalSecretOverview resource={resource} />
        )}
        {(resource.kind === 'SecretStore' ||
          resource.kind === 'ClusterSecretStore') && (
          <StoreOverview resource={resource} />
        )}
        {resource.kind === 'PushSecret' && (
          <PushSecretOverview resource={resource} />
        )}
        <Section title={t('conditions.title')}>
          <Conditions resource={resource} />
        </Section>
      </div>
    </ResourceOverview>
  )
}

export default function ResourceDetail({ type }: { type: ResourceType }) {
  const { t } = useTranslation()
  const { namespace, name = '' } = useParams<{
    namespace: string
    name: string
  }>()
  const navigate = useNavigate()
  const definition = resources[type]
  const query = useResource<ESOResource>(definition.reference, name, {
    namespace,
  })

  return (
    <ResourceDetailShell
      resource={definition.reference}
      resourceLabel={t(definition.singular)}
      name={name}
      namespace={namespace}
      data={query.data}
      isLoading={query.isLoading}
      error={query.error}
      onRefresh={query.refetch}
      showDelete
      showClone={false}
      onDeleted={() => void navigate(resolveResourcePath(definition.reference))}
      headerActions={
        query.data?.kind === 'ExternalSecret' ? (
          <ForceSyncButton
            externalSecret={query.data}
            onRefresh={query.refetch}
          />
        ) : undefined
      }
      tabs={[
        {
          value: 'overview',
          label: t('sections.overview'),
          content: ({ resource }) => (
            <DetailOverview resource={resource} onRefresh={query.refetch} />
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
                await updateResource(definition.reference, name, content, {
                  namespace,
                })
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
              resource={definition.reference}
              name={name}
              namespace={namespace}
            />
          ),
        },
      ]}
    />
  )
}
