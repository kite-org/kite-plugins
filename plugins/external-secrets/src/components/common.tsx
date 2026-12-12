import type { ReactNode } from 'react'
import { ResourceLink as KiteResourceLink } from '@kite-dev/plugin-sdk/navigation'
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@kite-dev/plugin-sdk/ui'
import { Link } from 'react-router-dom'

import { useTranslation } from '../i18n'
import styles from '../pages/page.module.css'
import {
  getCondition,
  resources,
  type Condition,
  type ESOResource,
  type ResourceType,
  type Source,
} from '../resources'

type Tone = 'success' | 'warning' | 'danger' | 'neutral'

export function Status({
  children,
  tone = 'neutral',
  title,
}: {
  children: ReactNode
  tone?: Tone
  title?: string
}) {
  return (
    <Badge
      variant="outline"
      className={styles.status}
      data-tone={tone}
      title={title}
    >
      {children}
    </Badge>
  )
}

/** The Ready condition that every ESO resource reports. */
export function ReadyBadge({ resource }: { resource: ESOResource }) {
  const { t } = useTranslation()
  if (resource.metadata.deletionTimestamp)
    return <Status>{t('status.deleting')}</Status>
  const ready = getCondition(resource)
  if (!ready) return <Status>{t('status.unknown')}</Status>
  const title = [ready.reason, ready.message].filter(Boolean).join(': ')
  if (ready.status === 'True')
    return (
      <Status tone="success" title={title}>
        {ready.reason ?? t('status.ready')}
      </Status>
    )
  if (ready.status === 'False')
    return (
      <Status tone="danger" title={title}>
        {ready.reason ?? t('status.notReady')}
      </Status>
    )
  return (
    <Status tone="warning" title={title}>
      {ready.reason ?? t('status.unknown')}
    </Status>
  )
}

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
  const definition = resources[type]
  return (
    <KiteResourceLink
      className={styles.link}
      resource={definition.reference}
      name={name}
      namespace={
        definition.reference.scope === 'Cluster' ? undefined : namespace
      }
    >
      {children ?? name}
    </KiteResourceLink>
  )
}

export function SecretLink({
  name,
  namespace,
}: {
  name: string
  namespace?: string
}) {
  if (!namespace) return <span>{name}</span>
  return (
    <Link
      className={styles.link}
      to={`/secrets/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`}
    >
      {name}
    </Link>
  )
}

const generatorPlurals: Record<string, string> = {
  ClusterGenerator: 'clustergenerators',
  ECRAuthorizationToken: 'ecrauthorizationtokens',
  GCRAccessToken: 'gcraccesstokens',
  GithubAccessToken: 'githubaccesstokens',
  Password: 'passwords',
  SSHKey: 'sshkeys',
  UUID: 'uuids',
  VaultDynamicSecret: 'vaultdynamicsecrets',
  Webhook: 'webhooks',
}

/** A store or generator an ExternalSecret reads from, linked when possible. */
export function SourceLink({
  source,
  namespace,
}: {
  source: Source
  namespace?: string
}) {
  const label = `${source.kind}/${source.name}`
  if (source.type === 'store') {
    if (source.kind === 'ClusterSecretStore')
      return (
        <ResourceLink type="clustersecretstores" name={source.name}>
          {label}
        </ResourceLink>
      )
    if (source.kind === 'SecretStore')
      return (
        <ResourceLink
          type="secretstores"
          name={source.name}
          namespace={namespace}
        >
          {label}
        </ResourceLink>
      )
    return <span>{label}</span>
  }
  const plural = generatorPlurals[source.kind]
  if (!plural) return <span>{label}</span>
  const clusterScoped = source.kind === 'ClusterGenerator'
  return (
    <KiteResourceLink
      className={styles.link}
      resource={{ group: 'generators.external-secrets.io', resource: plural }}
      name={source.name}
      namespace={clusterScoped ? undefined : namespace}
    >
      {label}
    </KiteResourceLink>
  )
}

export function SourceList({
  items,
  namespace,
}: {
  items: Source[]
  namespace?: string
}) {
  if (!items.length) return <span>—</span>
  return (
    <span className={styles.inlineList}>
      {items.map((source) => (
        <SourceLink
          key={`${source.type}/${source.kind}/${source.name}`}
          source={source}
          namespace={namespace}
        />
      ))}
    </span>
  )
}

export function formatDate(value?: string, language?: string): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short' })
}

const relativeSteps: [Intl.RelativeTimeFormatUnit, number][] = [
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
  ['second', 1000],
]

export function formatRelative(
  value: string | Date | undefined,
  language?: string
): string {
  if (!value) return '—'
  const time = typeof value === 'string' ? Date.parse(value) : value.getTime()
  if (Number.isNaN(time)) return String(value)
  const difference = time - Date.now()
  const format = new Intl.RelativeTimeFormat(language, { numeric: 'auto' })
  for (const [unit, size] of relativeSteps) {
    if (Math.abs(difference) >= size || unit === 'second')
      return format.format(Math.round(difference / size), unit)
  }
  return '—'
}

export function DateCell({
  value,
  language,
}: {
  value?: string | Date
  language?: string
}) {
  if (!value) return <span className={styles.date}>—</span>
  const iso = typeof value === 'string' ? value : value.toISOString()
  return (
    <time
      className={styles.date}
      dateTime={iso}
      title={formatDate(iso, language)}
    >
      {formatRelative(value, language)}
    </time>
  )
}

export function Fields({
  title,
  fields,
}: {
  title: ReactNode
  fields: { label: ReactNode; value: ReactNode }[]
}) {
  return (
    <Card className={styles.card}>
      <CardHeader className={styles.cardHeader}>
        <CardTitle className={styles.sectionTitle}>{title}</CardTitle>
      </CardHeader>
      <CardContent className={styles.cardContent}>
        <dl className={styles.fields}>
          {fields.map((field, index) => (
            <div className={styles.field} key={index}>
              <dt>{field.label}</dt>
              <dd>{field.value ?? '—'}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  )
}

export function Section({
  title,
  children,
}: {
  title: ReactNode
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

export function Conditions({ resource }: { resource: ESOResource }) {
  const { t, language } = useTranslation()
  const conditions: Condition[] = resource.status?.conditions ?? []
  if (!conditions.length)
    return <p className={styles.muted}>{t('conditions.empty')}</p>
  return (
    <div className={styles.tableScroll}>
      <table className={styles.table}>
        <caption className={styles.srOnly}>{t('conditions.title')}</caption>
        <thead>
          <tr>
            {[
              t('fields.type'),
              t('fields.status'),
              t('fields.reason'),
              t('fields.message'),
              t('fields.lastTransition'),
            ].map((label) => (
              <th scope="col" key={label}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {conditions.map((condition) => (
            <tr key={condition.type}>
              <td>{condition.type}</td>
              <td>{condition.status}</td>
              <td>{condition.reason ?? '—'}</td>
              <td className={styles.message}>{condition.message ?? '—'}</td>
              <td className={styles.date}>
                {formatDate(condition.lastTransitionTime, language)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** A compact table; `rows` are already-rendered cells. */
export function SimpleTable({
  caption,
  headers,
  rows,
  empty,
}: {
  caption: string
  headers: string[]
  rows: { key: string; cells: ReactNode[] }[]
  empty: ReactNode
}) {
  if (!rows.length) return <p className={styles.muted}>{empty}</p>
  return (
    <div className={styles.tableScroll}>
      <table className={styles.table}>
        <caption className={styles.srOnly}>{caption}</caption>
        <thead>
          <tr>
            {headers.map((header) => (
              <th scope="col" key={header}>
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              {row.cells.map((cell, index) => (
                <td key={index}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
