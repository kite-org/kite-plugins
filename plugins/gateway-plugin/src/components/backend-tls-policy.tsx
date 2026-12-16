import { useTranslation } from '../i18n'
import type { BackendTLSPolicy } from '../resources'
import styles from '../style.module.css'
import {
  Conditions,
  ParentReference,
  ResourceReferenceLink,
  Section,
} from './common'

export function BackendTLSPolicyDetails({
  policy,
}: {
  policy: BackendTLSPolicy
}) {
  const { t } = useTranslation()
  const namespace = policy.metadata.namespace!
  const { validation, targetRefs, options } = policy.spec
  return (
    <>
      <Section title={t('sections.targets')}>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{t('fields.kind')}</th>
                <th>{t('fields.name')}</th>
                <th>{t('fields.sectionName')}</th>
              </tr>
            </thead>
            <tbody>
              {targetRefs.map((target, index) => (
                <tr key={index}>
                  <td>{target.kind}</td>
                  <td>
                    <ResourceReferenceLink
                      reference={target}
                      namespace={namespace}
                    />
                  </td>
                  <td>{target.sectionName ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <Section title={t('sections.validation')}>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <tbody>
              <tr>
                <th scope="row">{t('fields.hostname')}</th>
                <td>{validation.hostname}</td>
              </tr>
              <tr>
                <th scope="row">{t('fields.caCertificates')}</th>
                <td>
                  {validation.wellKnownCACertificates}
                  {validation.caCertificateRefs?.map((reference, index) => (
                    <div key={index}>
                      {reference.kind}:{' '}
                      <ResourceReferenceLink
                        reference={reference}
                        namespace={namespace}
                      />
                    </div>
                  ))}
                  {!validation.wellKnownCACertificates &&
                    !validation.caCertificateRefs?.length &&
                    '—'}
                </td>
              </tr>
              <tr>
                <th scope="row">{t('fields.subjectAltNames')}</th>
                <td>
                  {validation.subjectAltNames?.map((name, index) => (
                    <div key={index}>
                      {name.type}: {name.hostname ?? name.uri}
                    </div>
                  ))}
                  {!validation.subjectAltNames?.length && '—'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Section>
      {options && Object.keys(options).length > 0 && (
        <Section title={t('sections.options')}>
          <pre className={styles.code}>{JSON.stringify(options, null, 2)}</pre>
        </Section>
      )}
      <Section title={t('sections.ancestors')}>
        <div className={styles.stack}>
          {policy.status?.ancestors?.map((ancestor, index) => (
            <div className={styles.stack} key={index}>
              <h3 className={styles.sectionTitle}>
                <ParentReference
                  reference={ancestor.ancestorRef}
                  namespace={namespace}
                />
              </h3>
              <p className={styles.muted}>{ancestor.controllerName}</p>
              <Conditions
                conditions={ancestor.conditions}
                generation={policy.metadata.generation}
              />
            </div>
          ))}
          {!policy.status?.ancestors?.length && (
            <p className={styles.muted}>{t('common.noStatus')}</p>
          )}
        </div>
      </Section>
    </>
  )
}
