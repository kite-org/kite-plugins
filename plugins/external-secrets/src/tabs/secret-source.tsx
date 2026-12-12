import type { CoreV1 } from '@kite-dev/plugin-sdk/k8s'
import {
  useResourceContext,
  useResources,
} from '@kite-dev/plugin-sdk/resources'

import {
  DateCell,
  Fields,
  ReadyBadge,
  ResourceLink,
  Section,
  SimpleTable,
  SourceList,
} from '../components/common'
import { ForceSyncButton } from '../components/force-sync'
import { useRefreshLabel } from '../components/refresh'
import { useTranslation } from '../i18n'
import styles from '../pages/page.module.css'
import {
  managedLabel,
  owningExternalSecret,
  resources,
  sources,
  targetSecretName,
  type ExternalSecret,
  type PushSecret,
} from '../resources'

/**
 * Shown on Kite's Secret detail pages. Reads only the Secret's metadata, which
 * the host already fetched; it never renders the Secret's data.
 */
export default function SecretSourceTab() {
  const { t, language } = useTranslation()
  const refreshLabel = useRefreshLabel()
  const { resource: secret } = useResourceContext<CoreV1.Secret>()
  const name = secret.metadata?.name ?? ''
  const namespace = secret.metadata?.namespace
  const owner = owningExternalSecret(secret.metadata)
  const managed = secret.metadata?.labels?.[managedLabel] === 'true'

  const externalSecrets = useResources<ExternalSecret>(
    resources.externalsecrets.reference,
    { namespace, enabled: Boolean(namespace) }
  )
  const pushSecrets = useResources<PushSecret>(
    resources.pushsecrets.reference,
    {
      namespace,
      enabled: Boolean(namespace),
    }
  )

  const source = externalSecrets.data?.find((es) =>
    owner ? es.metadata.name === owner : targetSecretName(es) === name
  )
  const pushes = (pushSecrets.data ?? []).filter(
    (ps) => ps.spec.selector?.secret?.name === name
  )

  if (externalSecrets.isLoading)
    return <p className={styles.muted}>{t('common.loading')}</p>

  return (
    <div className={styles.stack}>
      {source ? (
        <>
          {(source.spec.target?.creationPolicy ?? 'Owner') !== 'None' && (
            <p className={styles.notice}>{t('secretTab.overwritten')}</p>
          )}
          <Fields
            title={t('secretTab.managedBy')}
            fields={[
              {
                label: t('resources.externalSecret'),
                value: (
                  <ResourceLink
                    type="externalsecrets"
                    name={source.metadata.name}
                    namespace={source.metadata.namespace}
                  />
                ),
              },
              {
                label: t('fields.status'),
                value: <ReadyBadge resource={source} />,
              },
              {
                label: t('fields.source'),
                value: (
                  <SourceList
                    items={sources(source.spec)}
                    namespace={namespace}
                  />
                ),
              },
              {
                label: t('fields.lastSync'),
                value: (
                  <DateCell
                    value={source.status?.refreshTime}
                    language={language}
                  />
                ),
              },
              { label: t('fields.refresh'), value: refreshLabel(source.spec) },
              {
                label: t('fields.forceSync'),
                value: (
                  <ForceSyncButton
                    externalSecret={source}
                    onRefresh={() => externalSecrets.refetch()}
                  />
                ),
              },
            ]}
          />
        </>
      ) : (
        <p className={styles.muted}>
          {owner || managed
            ? t('secretTab.ownerMissing', { name: owner ?? '—' })
            : t('secretTab.notManaged')}
        </p>
      )}
      {pushes.length > 0 && (
        <Section title={t('secretTab.pushedBy')}>
          <SimpleTable
            caption={t('secretTab.pushedBy')}
            headers={[
              t('fields.name'),
              t('fields.status'),
              t('fields.lastSync'),
            ]}
            rows={pushes.map((ps) => ({
              key: ps.metadata.name,
              cells: [
                <ResourceLink
                  type="pushsecrets"
                  name={ps.metadata.name}
                  namespace={ps.metadata.namespace}
                />,
                <ReadyBadge resource={ps} />,
                <DateCell value={ps.status?.refreshTime} language={language} />,
              ],
            }))}
            empty={t('common.none')}
          />
        </Section>
      )}
    </div>
  )
}
