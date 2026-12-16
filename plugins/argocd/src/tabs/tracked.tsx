import {
  useResourceContext,
  useResources,
  type KubernetesResource,
} from '@kite-dev/plugin-sdk/resources'

import { AppActions } from '../components/actions'
import {
  DateCell,
  Fields,
  HealthBadge,
  ResourceLink,
  Status,
  SyncBadge,
} from '../components/common'
import { useTranslation } from '../i18n'
import styles from '../pages/page.module.css'
import {
  autoSync,
  lastSyncTime,
  resources,
  splitAppName,
  trackingApp,
  type Application,
} from '../resources'

/** Applications are few and change slowly; one shared query serves every cell. */
function useApplication(tracked: string | undefined) {
  const query = useResources<Application>(resources.applications.reference, {
    namespace: '_all',
    enabled: Boolean(tracked),
    staleTime: 60_000,
  })
  if (!tracked) return { query, app: undefined }
  const { name, namespace } = splitAppName(tracked)
  const app = query.data?.find(
    (item) =>
      item.metadata.name === name &&
      (!namespace || item.metadata.namespace === namespace)
  )
  return { query, app }
}

/** List cell for workloads: the Application that manages the row. */
export function TrackedAppCell({ resource }: { resource: KubernetesResource }) {
  const tracked = trackingApp(resource.metadata)
  const { app } = useApplication(tracked)
  if (!tracked) return <span className={styles.muted}>—</span>
  if (!app) return <span>{splitAppName(tracked).name}</span>
  return (
    <span className={styles.summary}>
      <ResourceLink
        type="applications"
        name={app.metadata.name}
        namespace={app.metadata.namespace}
      />
      <HealthBadge status={app.status?.health?.status} />
    </span>
  )
}

export default function TrackedTab() {
  const { t, language } = useTranslation()
  const { resource } = useResourceContext<KubernetesResource>()
  const tracked = trackingApp(resource.metadata)
  const { query, app } = useApplication(tracked)

  if (!tracked)
    return <p className={styles.muted}>{t('trackedTab.notManaged')}</p>
  if (query.isLoading)
    return <p className={styles.muted}>{t('common.loading')}</p>
  if (!app)
    return (
      <p className={styles.muted}>
        {t('trackedTab.appMissing', { name: splitAppName(tracked).name })}
      </p>
    )

  const entry = app.status?.resources?.find(
    (item) =>
      item.kind === resource.kind &&
      item.name === resource.metadata.name &&
      (item.namespace ?? '') === (resource.metadata.namespace ?? '')
  )

  return (
    <div className={styles.stack}>
      <AppActions app={app} onRefresh={() => query.refetch()} />
      <Fields
        title={t('trackedTab.managedBy')}
        fields={[
          {
            label: t('resources.application'),
            value: (
              <ResourceLink
                type="applications"
                name={app.metadata.name}
                namespace={app.metadata.namespace}
              />
            ),
          },
          {
            label: t('trackedTab.resourceSync'),
            value: entry ? (
              <span className={styles.summary}>
                <SyncBadge status={entry.status} />
                {entry.requiresPruning && (
                  <Status tone="warning">{t('resourcesTab.prune')}</Status>
                )}
              </span>
            ) : (
              t('trackedTab.notInApp')
            ),
          },
          {
            label: t('trackedTab.appSync'),
            value: <SyncBadge status={app.status?.sync?.status} />,
          },
          {
            label: t('trackedTab.appHealth'),
            value: (
              <HealthBadge
                status={app.status?.health?.status}
                message={app.status?.health?.message}
              />
            ),
          },
          {
            label: t('fields.lastSync'),
            value: <DateCell value={lastSyncTime(app)} language={language} />,
          },
        ]}
      />
      <p className={styles.notice}>
        {autoSync(app).selfHeal
          ? t('trackedTab.selfHealNote')
          : t('trackedTab.driftNote')}
      </p>
    </div>
  )
}
