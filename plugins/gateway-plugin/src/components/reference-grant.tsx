import { useTranslation } from '../i18n'
import type { ReferenceGrant } from '../resources'
import styles from '../style.module.css'
import { ResourceReferenceLink, Section } from './common'

export function ReferenceGrantDetails({ grant }: { grant: ReferenceGrant }) {
  const { t } = useTranslation()
  return (
    <>
      <Section title={t('sections.from')}>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{t('fields.group')}</th>
                <th>{t('fields.kind')}</th>
                <th>{t('fields.namespace')}</th>
              </tr>
            </thead>
            <tbody>
              {grant.spec.from.map((source, index) => (
                <tr key={index}>
                  <td>{source.group || 'core'}</td>
                  <td>{source.kind}</td>
                  <td>{source.namespace}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <Section title={t('sections.to')}>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{t('fields.group')}</th>
                <th>{t('fields.kind')}</th>
                <th>{t('fields.name')}</th>
              </tr>
            </thead>
            <tbody>
              {grant.spec.to.map(({ group, kind, name }, index) => (
                <tr key={index}>
                  <td>{group || 'core'}</td>
                  <td>{kind}</td>
                  <td>
                    {name ? (
                      <ResourceReferenceLink
                        reference={{ group, kind, name }}
                        namespace={grant.metadata.namespace!}
                      />
                    ) : (
                      t('common.all')
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  )
}
