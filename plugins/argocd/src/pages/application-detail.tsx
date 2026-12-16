import { useState } from 'react'
import {
  ResourceLink as KiteResourceLink,
  resolveResourcePath,
} from '@kite-dev/plugin-sdk/navigation'
import { updateResource, useResource } from '@kite-dev/plugin-sdk/resources'
import {
  Button,
  ResourceDetailShell,
  ResourceEvents,
  ResourceOverview,
  ResourceYaml,
} from '@kite-dev/plugin-sdk/ui'
import { useNavigate, useParams } from 'react-router-dom'

import { AppActions } from '../components/actions'
import {
  DateCell,
  Fields,
  formatRelative,
  HealthBadge,
  PhaseBadge,
  ResourceLink,
  Section,
  SimpleTable,
  Status,
  SyncBadge,
} from '../components/common'
import { useTranslation } from '../i18n'
import {
  appSources,
  autoSync,
  destinationLabel,
  healthCause,
  initiatorLabel,
  pluralize,
  resources,
  sameResource,
  shortRevision,
  splitAppName,
  syncedRevisions,
  trackingApp,
  unrecordedOperation,
  type Application,
  type ResourceStatus,
  type SyncResultResource,
} from '../resources'
import styles from './page.module.css'

function ResourceTarget({
  resource,
}: {
  resource: Pick<ResourceStatus, 'group' | 'kind' | 'name' | 'namespace'>
}) {
  return (
    <KiteResourceLink
      className={styles.link}
      resource={{
        group: resource.group ?? '',
        resource: pluralize(resource.kind),
      }}
      name={resource.name}
      namespace={resource.namespace || undefined}
    >
      {resource.name}
    </KiteResourceLink>
  )
}

function Notices({ app }: { app: Application }) {
  const { t } = useTranslation()
  const operation = app.status?.operationState
  const notices: { key: string; text: string }[] = []
  if (
    operation &&
    (operation.phase === 'Failed' || operation.phase === 'Error')
  )
    notices.push({
      key: 'operation',
      text: t('notice.operationFailed', { message: operation.message ?? '' }),
    })
  for (const condition of app.status?.conditions ?? [])
    notices.push({
      key: `condition-${condition.type}`,
      text: `${condition.type}: ${condition.message ?? ''}`,
    })
  if (app.status?.health?.status === 'Degraded' && app.status.health.message)
    notices.push({ key: 'health', text: app.status.health.message })
  return (
    <>
      {notices.map((notice) => (
        <p
          key={notice.key}
          className={styles.notice}
          data-tone="danger"
          role="alert"
        >
          {notice.text}
        </p>
      ))}
    </>
  )
}

function Overview({ app }: { app: Application }) {
  const { t, language } = useTranslation()
  const { status, spec } = app
  const operation = status?.operationState
  const auto = autoSync(app)
  const revisions = syncedRevisions(app)
  const sources = appSources(app)
  // App of apps: the Application that manages this one.
  const tracked = trackingApp(app.metadata)
  const parent = tracked ? splitAppName(tracked) : undefined

  return (
    <ResourceOverview
      resource={resources.applications.reference}
      name={app.metadata.name}
      namespace={app.metadata.namespace}
      metadata={app.metadata}
    >
      <div className={styles.stack}>
        <Notices app={app} />
        <div className={styles.grid}>
          <Fields
            title={t('sections.status')}
            fields={[
              {
                label: t('fields.sync'),
                value: <SyncBadge status={status?.sync?.status} />,
              },
              {
                label: t('fields.health'),
                value: (
                  <HealthBadge
                    status={status?.health?.status}
                    message={status?.health?.message}
                  />
                ),
              },
              ...(status?.health?.message && status.health.status !== 'Healthy'
                ? [
                    {
                      label: t('fields.healthMessage'),
                      value: (
                        <span className={styles.message}>
                          {status.health.message}
                        </span>
                      ),
                    },
                  ]
                : []),
              {
                label: t('fields.revision'),
                value: (
                  <span className={styles.mono} title={revisions.join('\n')}>
                    {revisions.map(shortRevision).join(', ') || '—'}
                  </span>
                ),
              },
              {
                label: t('fields.reconciledAt'),
                value: (
                  <DateCell value={status?.reconciledAt} language={language} />
                ),
              },
              { label: t('fields.project'), value: spec.project },
              ...(parent
                ? [
                    {
                      label: t('fields.parentApp'),
                      value: (
                        <ResourceLink
                          type="applications"
                          name={parent.name}
                          namespace={parent.namespace ?? app.metadata.namespace}
                        />
                      ),
                    },
                  ]
                : []),
            ]}
          />
          <Fields
            title={t('sections.lastOperation')}
            fields={[
              {
                label: t('fields.phase'),
                value: (
                  <PhaseBadge
                    phase={operation?.phase}
                    message={operation?.message}
                  />
                ),
              },
              {
                label: t('fields.initiatedBy'),
                value: initiatorLabel(
                  operation?.operation?.initiatedBy,
                  t('fields.automated')
                ),
              },
              {
                label: t('fields.started'),
                value: (
                  <DateCell value={operation?.startedAt} language={language} />
                ),
              },
              {
                label: t('fields.finished'),
                value: (
                  <DateCell value={operation?.finishedAt} language={language} />
                ),
              },
              {
                label: t('fields.message'),
                value: operation?.message ? (
                  <span className={styles.message}>{operation.message}</span>
                ) : undefined,
              },
            ]}
          />
          <Fields
            title={t('sections.syncPolicy')}
            fields={[
              {
                label: t('fields.autoSync'),
                value: auto.enabled ? t('autoSync.on') : t('autoSync.off'),
              },
              {
                label: t('autoSync.prune'),
                value: auto.prune ? t('common.yes') : t('common.no'),
              },
              {
                label: t('autoSync.selfHeal'),
                value: auto.selfHeal ? t('common.yes') : t('common.no'),
              },
              {
                label: t('fields.syncOptions'),
                value: spec.syncPolicy?.syncOptions?.join(', '),
              },
              {
                label: t('fields.retry'),
                value: spec.syncPolicy?.retry
                  ? t('fields.retryLimit', {
                      count: spec.syncPolicy.retry.limit ?? 0,
                    })
                  : undefined,
              },
              {
                label: t('fields.destination'),
                value: destinationLabel(spec.destination),
              },
            ]}
          />
        </div>
        <Section title={t('sections.sources')}>
          <SimpleTable
            caption={t('sections.sources')}
            headers={[
              t('fields.repository'),
              t('fields.pathOrChart'),
              t('fields.targetRevision'),
              t('fields.syncedRevision'),
            ]}
            rows={sources.map((source, index) => ({
              key: String(index),
              cells: [
                <span className={styles.mono}>{source.repoURL}</span>,
                source.chart ??
                  source.path ??
                  (source.ref ? t('fields.ref', { ref: source.ref }) : '—'),
                source.targetRevision ?? 'HEAD',
                <span className={styles.mono} title={revisions[index]}>
                  {shortRevision(revisions[index])}
                </span>,
              ],
            }))}
            empty={t('common.none')}
          />
        </Section>
        {(status?.summary?.images?.length ?? 0) > 0 && (
          <Section title={t('sections.images')}>
            <ul className={styles.list}>
              {status?.summary?.images?.map((image) => (
                <li key={image} className={styles.mono}>
                  {image}
                </li>
              ))}
            </ul>
          </Section>
        )}
        {(status?.summary?.externalURLs?.length ?? 0) > 0 && (
          <Section title={t('sections.externalUrls')}>
            <ul className={styles.list}>
              {status?.summary?.externalURLs?.map((url) => (
                <li key={url}>
                  <a
                    className={styles.link}
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {url}
                  </a>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </ResourceOverview>
  )
}

function Resources({ app }: { app: Application }) {
  const { t } = useTranslation()
  const [outOfSyncOnly, setOutOfSyncOnly] = useState(false)
  const all = app.status?.resources ?? []
  const cause = healthCause(app)
  const isCause = (item: ResourceStatus) =>
    Boolean(cause && sameResource(item, cause))
  const visible = outOfSyncOnly
    ? all.filter(
        (item) =>
          item.status !== 'Synced' || item.requiresPruning || isCause(item)
      )
    : all
  // The resource behind the Application's health comes first.
  const items = [...visible].sort(
    (a, b) => Number(isCause(b)) - Number(isCause(a))
  )
  const healthTracked = app.status?.resourceHealthSource !== 'appTree'
  const showWaves = all.some((item) => (item.syncWave ?? 0) !== 0)
  return (
    <div className={styles.stack}>
      <div className={styles.toolbar}>
        <Button
          variant={outOfSyncOnly ? 'default' : 'outline'}
          size="sm"
          aria-pressed={outOfSyncOnly}
          onClick={() => setOutOfSyncOnly((value) => !value)}
        >
          {t('resourcesTab.needsAttention')}
        </Button>
        <span className={styles.muted}>
          {t('list.total', { count: all.length })}
        </span>
      </div>
      {!healthTracked && (
        <p className={styles.muted}>
          {cause
            ? t('resourcesTab.healthNoteCause')
            : t('resourcesTab.healthNote')}
        </p>
      )}
      <SimpleTable
        caption={t('sections.resources')}
        headers={[
          t('fields.kind'),
          t('fields.namespace'),
          t('fields.name'),
          t('fields.sync'),
          t('fields.health'),
          ...(showWaves ? [t('fields.wave')] : []),
        ]}
        rows={items.map((item) => ({
          key: `${item.group}/${item.kind}/${item.namespace}/${item.name}`,
          cells: [
            item.kind,
            item.namespace || '—',
            <ResourceTarget resource={item} />,
            <span className={styles.summary}>
              <SyncBadge status={item.status} />
              {item.requiresPruning && (
                <Status tone="warning">{t('resourcesTab.prune')}</Status>
              )}
              {item.hook && <Status>{t('resourcesTab.hook')}</Status>}
            </span>,
            isCause(item) ? (
              <span className={styles.summary}>
                <HealthBadge
                  status={app.status?.health?.status}
                  message={app.status?.health?.message}
                />
                <span className={styles.muted}>{t('resourcesTab.cause')}</span>
              </span>
            ) : healthTracked && item.health?.status ? (
              <HealthBadge
                status={item.health.status}
                message={item.health.message}
              />
            ) : (
              <span className={styles.muted}>—</span>
            ),
            ...(showWaves ? [item.syncWave ?? 0] : []),
          ],
        }))}
        empty={outOfSyncOnly ? t('list.noneMatching') : t('common.none')}
      />
    </div>
  )
}

function revisionList(revision?: string, revisions?: string[]) {
  return revisions?.length ? revisions : revision ? [revision] : []
}

function SyncResult({ app }: { app: Application }) {
  const { t, language } = useTranslation()
  const state = app.status?.operationState
  if (!state) return <p className={styles.muted}>{t('lastSyncTab.none')}</p>
  const sync = state.operation?.sync
  const result = state.syncResult?.resources ?? []
  const failedFirst = [...result].sort(
    (a, b) => Number(isFailed(b)) - Number(isFailed(a))
  )
  const revisions = revisionList(
    state.syncResult?.revision ?? sync?.revision,
    state.syncResult?.revisions ?? sync?.revisions
  )
  const unrecorded = unrecordedOperation(app)
  return (
    <div className={styles.stack}>
      <Fields
        title={t('sections.lastOperation')}
        fields={[
          {
            label: t('fields.result'),
            value: <PhaseBadge phase={state.phase} message={state.message} />,
          },
          {
            label: t('fields.scope'),
            value: sync?.resources?.length
              ? t('lastSyncTab.partial', { count: sync.resources.length })
              : t('lastSyncTab.full'),
          },
          {
            label: t('fields.revision'),
            value: (
              <span className={styles.mono} title={revisions.join('\n')}>
                {revisions.map(shortRevision).join(', ') || '—'}
              </span>
            ),
          },
          {
            label: t('fields.initiatedBy'),
            value: initiatorLabel(
              state.operation?.initiatedBy,
              t('fields.automated')
            ),
          },
          {
            label: t('fields.finished'),
            value: (
              <DateCell
                value={state.finishedAt ?? state.startedAt}
                language={language}
              />
            ),
          },
          {
            label: t('autoSync.prune'),
            value: sync?.prune ? t('common.yes') : t('common.no'),
          },
          {
            label: t('fields.message'),
            value: state.message ? (
              <span className={styles.message}>{state.message}</span>
            ) : undefined,
          },
        ]}
      />
      {unrecorded && (
        <p className={styles.notice}>
          {t(
            unrecorded === 'partial'
              ? 'history.partialNote'
              : 'history.dryRunNote'
          )}
        </p>
      )}
      <SimpleTable
        caption={t('sections.lastSync')}
        headers={[
          t('fields.kind'),
          t('fields.name'),
          t('fields.result'),
          t('fields.phase'),
          t('fields.message'),
        ]}
        rows={failedFirst.map((item, index) => ({
          key: `${index}/${item.kind}/${item.namespace}/${item.name}`,
          cells: [
            item.kind,
            <ResourceTarget resource={item} />,
            <Status
              tone={
                isFailed(item)
                  ? 'danger'
                  : item.status === 'Synced'
                    ? 'success'
                    : 'neutral'
              }
            >
              {item.status ?? '—'}
            </Status>,
            // hookPhase is only meaningful for hooks; for other resources it
            // keeps whatever value the task had and reads as "still running".
            item.hookType
              ? t('lastSyncTab.hook', {
                  type: item.hookType,
                  phase: item.hookPhase ?? '—',
                })
              : (item.syncPhase ?? '—'),
            <span className={styles.message}>{item.message ?? '—'}</span>,
          ],
        }))}
        empty={t('common.none')}
      />
    </div>
  )
}

function isFailed(item: SyncResultResource) {
  return (
    item.status === 'SyncFailed' ||
    (Boolean(item.hookType) &&
      (item.hookPhase === 'Failed' || item.hookPhase === 'Error'))
  )
}

function History({ app }: { app: Application }) {
  const { t, language } = useTranslation()
  const history = [...(app.status?.history ?? [])].reverse()
  const unrecorded = unrecordedOperation(app)
  const state = app.status?.operationState
  const latest = revisionList(
    state?.syncResult?.revision,
    state?.syncResult?.revisions
  )
  return (
    <div className={styles.stack}>
      {unrecorded && state && (
        <p className={styles.notice}>
          {t(
            unrecorded === 'partial'
              ? 'history.latestPartial'
              : 'history.latestDryRun',
            {
              revision: latest.map(shortRevision).join(', ') || '—',
              when: formatRelative(
                state.finishedAt ?? state.startedAt,
                language
              ),
              by: initiatorLabel(
                state.operation?.initiatedBy,
                t('fields.automated')
              ),
            }
          )}
        </p>
      )}
      <SimpleTable
        caption={t('sections.history')}
        headers={[
          t('fields.id'),
          t('fields.deployed'),
          t('fields.revision'),
          t('fields.initiatedBy'),
          t('fields.duration'),
        ]}
        rows={history.map((entry) => {
          const revisions = revisionList(entry.revision, entry.revisions)
          const started = entry.deployStartedAt
            ? Date.parse(entry.deployStartedAt)
            : NaN
          const seconds = Math.round(
            (Date.parse(entry.deployedAt) - started) / 1000
          )
          return {
            key: String(entry.id),
            cells: [
              entry.id,
              <DateCell value={entry.deployedAt} language={language} />,
              <span className={styles.mono} title={revisions.join('\n')}>
                {revisions.map(shortRevision).join(', ') || '—'}
              </span>,
              initiatorLabel(entry.initiatedBy, t('fields.automated')),
              !Number.isFinite(seconds)
                ? '—'
                : seconds < 1
                  ? t('fields.underSecond')
                  : t('fields.seconds', { count: seconds }),
            ],
          }
        })}
        empty={t('history.empty')}
      />
    </div>
  )
}

export default function ApplicationDetail() {
  const { t } = useTranslation()
  const { namespace, name = '' } = useParams<{
    namespace: string
    name: string
  }>()
  const navigate = useNavigate()
  const reference = resources.applications.reference
  const query = useResource<Application>(reference, name, { namespace })

  return (
    <ResourceDetailShell
      resource={reference}
      resourceLabel={t('resources.application')}
      name={name}
      namespace={namespace}
      data={query.data}
      isLoading={query.isLoading}
      error={query.error}
      onRefresh={query.refetch}
      showDelete
      showClone={false}
      onDeleted={() => void navigate(resolveResourcePath(reference))}
      headerActions={
        query.data ? (
          <AppActions app={query.data} onRefresh={query.refetch} />
        ) : undefined
      }
      tabs={[
        {
          value: 'overview',
          label: t('sections.overview'),
          content: ({ resource }) => <Overview app={resource} />,
        },
        {
          value: 'resources',
          label: t('sections.resources'),
          content: ({ resource }) => <Resources app={resource} />,
        },
        {
          value: 'last-sync',
          label: t('sections.lastSync'),
          content: ({ resource }) => <SyncResult app={resource} />,
        },
        {
          value: 'history',
          label: t('sections.history'),
          content: ({ resource }) => <History app={resource} />,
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
      ]}
    />
  )
}
