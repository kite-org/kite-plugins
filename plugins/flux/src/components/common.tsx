import type { ReactNode } from 'react'
import type { MetaV1 } from '@kite-dev/plugin-sdk/k8s'
import { ResourceLink as KiteResourceLink } from '@kite-dev/plugin-sdk/navigation'
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@kite-dev/plugin-sdk/ui'

import { useTranslation } from '../i18n'
import {
  getStatus,
  resources,
  typeOfKind,
  type FluxResource,
  type ResourceType,
  type SourceReference,
  type Status,
} from '../resources'
import styles from '../style.module.css'

export function ResourceLink({
  type,
  name,
  namespace,
  children,
}: {
  type: ResourceType
  name: string
  namespace?: string
  children?: ReactNode
}) {
  return (
    <KiteResourceLink
      className={styles.link}
      resource={resources[type].reference}
      name={name}
      namespace={namespace}
    >
      {children ?? name}
    </KiteResourceLink>
  )
}

/** Links to a Flux object by kind; other kinds render as plain text. */
export function ObjectLink({
  reference,
  namespace,
  group,
}: {
  reference: SourceReference
  namespace?: string
  group?: string
}) {
  const type = typeOfKind(reference.kind, group)
  const text = `${reference.kind}/${reference.name}`
  if (!type) return text
  return (
    <ResourceLink
      type={type}
      name={reference.name}
      namespace={reference.namespace ?? namespace}
    >
      {text}
    </ResourceLink>
  )
}

const badgeVariants = {
  failed: 'destructive',
  progressing: 'outline',
  suspended: 'outline',
  ready: 'secondary',
  noStatus: 'outline',
} as const

export function StatusBadge({
  status,
  count,
}: {
  status: Status
  count?: number
}) {
  const { t } = useTranslation()
  return (
    <Badge variant={badgeVariants[status]}>
      {count !== undefined && `${count} `}
      {t(`status.${status}`)}
    </Badge>
  )
}

export function ResourceStatus({ resource }: { resource: FluxResource }) {
  return <StatusBadge status={getStatus(resource)} />
}

export function Section({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <Card className={styles.card}>
      <CardHeader className={styles.cardHeader}>
        <CardTitle className={styles.sectionTitle}>{title}</CardTitle>
      </CardHeader>
      <CardContent className={styles.cardContent}>{children}</CardContent>
    </Card>
  )
}

export function Table({
  headers,
  children,
}: {
  headers: string[]
  children: ReactNode
}) {
  return (
    <div className={styles.tableScroll}>
      <table className={styles.table}>
        <thead>
          <tr>
            {headers.map((header) => (
              <th key={header} scope="col">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

export function Conditions({
  conditions = [],
  generation,
}: {
  conditions?: MetaV1.Condition[]
  generation?: number
}) {
  const { t, language } = useTranslation()
  if (!conditions.length)
    return <p className={styles.muted}>{t('status.noStatus')}</p>
  return (
    <Table
      headers={[
        t('fields.type'),
        t('fields.status'),
        t('fields.reason'),
        t('fields.message'),
        t('fields.lastTransition'),
      ]}
    >
      {conditions.map((condition) => (
        <tr key={condition.type}>
          <td className={styles.nowrap}>{condition.type}</td>
          <td className={styles.nowrap}>
            {condition.status}
            {condition.observedGeneration !== undefined &&
              condition.observedGeneration !== generation && (
                <span className={styles.muted}> ({t('common.outdated')})</span>
              )}
          </td>
          <td className={styles.nowrap}>{condition.reason || '—'}</td>
          <td className={styles.message}>{condition.message || '—'}</td>
          <td className={styles.date}>
            {formatDate(condition.lastTransitionTime, language)}
          </td>
        </tr>
      ))}
    </Table>
  )
}

export function formatDate(value: string | undefined, language: string) {
  if (!value) return '—'
  return new Date(value).toLocaleString(language)
}
