import type { ReactNode } from 'react'
import { ResourceLink as KiteResourceLink } from '@kite-dev/plugin-sdk/navigation'
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@kite-dev/plugin-sdk/ui'

import { useTranslation, type TranslationKey } from '../i18n'
import styles from '../pages/page.module.css'
import {
  resources,
  type HealthStatus,
  type OperationPhase,
  type ResourceType,
  type SyncStatus,
} from '../resources'

export type Tone = 'success' | 'warning' | 'danger' | 'neutral' | 'info'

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

const syncTones: Record<SyncStatus, Tone> = {
  Synced: 'success',
  OutOfSync: 'warning',
  Unknown: 'neutral',
}

const syncLabels: Record<SyncStatus, TranslationKey> = {
  Synced: 'sync.synced',
  OutOfSync: 'sync.outOfSync',
  Unknown: 'sync.unknown',
}

export function SyncBadge({ status }: { status?: SyncStatus }) {
  const { t } = useTranslation()
  const value = status ?? 'Unknown'
  return (
    <Status tone={syncTones[value] ?? 'neutral'}>
      {syncLabels[value] ? t(syncLabels[value]) : value}
    </Status>
  )
}

const healthTones: Record<HealthStatus, Tone> = {
  Healthy: 'success',
  Progressing: 'info',
  Suspended: 'neutral',
  Degraded: 'danger',
  Missing: 'warning',
  Unknown: 'neutral',
}

const healthLabels: Record<HealthStatus, TranslationKey> = {
  Healthy: 'health.healthy',
  Progressing: 'health.progressing',
  Suspended: 'health.suspended',
  Degraded: 'health.degraded',
  Missing: 'health.missing',
  Unknown: 'health.unknown',
}

export function HealthBadge({
  status,
  message,
}: {
  status?: HealthStatus
  message?: string
}) {
  const { t } = useTranslation()
  const value = status ?? 'Unknown'
  return (
    <Status tone={healthTones[value] ?? 'neutral'} title={message}>
      {healthLabels[value] ? t(healthLabels[value]) : value}
    </Status>
  )
}

const phaseTones: Record<OperationPhase, Tone> = {
  Running: 'info',
  Terminating: 'warning',
  Succeeded: 'success',
  Failed: 'danger',
  Error: 'danger',
}

export function PhaseBadge({
  phase,
  message,
}: {
  phase?: OperationPhase
  message?: string
}) {
  if (!phase) return <span>—</span>
  return (
    <Status tone={phaseTones[phase] ?? 'neutral'} title={message}>
      {phase}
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
  value: string | undefined,
  language?: string
): string {
  if (!value) return '—'
  const time = Date.parse(value)
  if (Number.isNaN(time)) return value
  const difference = time - Date.now()
  // "996 days ago" is harder to read than a date.
  if (Math.abs(difference) > 30 * 86_400_000) return formatDate(value, language)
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
  value?: string
  language?: string
}) {
  if (!value) return <span className={styles.date}>—</span>
  return (
    <time
      className={styles.date}
      dateTime={value}
      title={formatDate(value, language)}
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
