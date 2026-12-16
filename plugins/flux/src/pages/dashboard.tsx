import { useState, type ReactNode } from 'react'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  NamespaceSelector,
} from '@kite-dev/plugin-sdk/ui'

import {
  formatDate,
  ObjectLink,
  ResourceLink,
  ResourceStatus,
  Section,
  StatusBadge,
  Table,
} from '../components/common'
import { useTranslation } from '../i18n'
import {
  findCondition,
  getStatus,
  helmReleaseVersion,
  resources,
  shortRevision,
  statuses,
  type HelmRelease,
  type Kustomization,
  type Source,
} from '../resources'
import styles from '../style.module.css'
import { eventTime, useFluxData, type Item } from '../use-flux-data'

const maxMessages = 20
const maxEvents = 50

interface Area<T = unknown> {
  items: T[]
  errors: string[]
  isLoading: boolean
}

function itemKey({ type, resource }: Item) {
  return `${type}/${resource.metadata.namespace}/${resource.metadata.name}`
}

function itemRevision({ type, resource }: Item) {
  switch (type) {
    case 'kustomizations':
      return (resource as Kustomization).status?.lastAppliedRevision
    case 'helmreleases':
      return helmReleaseVersion(resource as HelmRelease)
    default:
      return (resource as Source).status?.artifact?.revision
  }
}

/** Shows errors, loading and empty states around the content of an area. */
function AreaContent({ area, children }: { area: Area; children: ReactNode }) {
  const { t } = useTranslation()
  return (
    <>
      {area.errors.map((error) => (
        <p className={styles.error} role="alert" key={error}>
          {error}
        </p>
      ))}
      {area.items.length
        ? children
        : (area.isLoading || !area.errors.length) && (
            <p className={styles.muted}>
              {t(area.isLoading ? 'common.loading' : 'common.empty')}
            </p>
          )}
    </>
  )
}

function Summary({ title, area }: { title: string; area: Area<Item> }) {
  const counts = statuses
    .map((status) => ({
      status,
      count: area.items.filter(({ resource }) => getStatus(resource) === status)
        .length,
    }))
    .filter(({ count }) => count > 0)
  return (
    <Card className={styles.card}>
      <CardHeader className={styles.cardHeader}>
        <CardTitle className={styles.sectionTitle}>{title}</CardTitle>
      </CardHeader>
      <CardContent className={styles.cardContent}>
        <span className={styles.total}>
          {area.items.length || (!area.isLoading && !area.errors.length)
            ? area.items.length
            : '—'}
        </span>
        <div className={styles.badges}>
          {counts.map(({ status, count }) => (
            <StatusBadge key={status} status={status} count={count} />
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

function ItemTable({ items, showKind }: { items: Item[]; showKind?: boolean }) {
  const { t } = useTranslation()
  const sorted = [...items].sort(
    (a, b) =>
      statuses.indexOf(getStatus(a.resource)) -
        statuses.indexOf(getStatus(b.resource)) ||
      itemKey(a).localeCompare(itemKey(b))
  )
  return (
    <Table
      headers={[
        t('fields.name'),
        ...(showKind ? [t('fields.kind')] : []),
        t('fields.namespace'),
        t('fields.status'),
        t('fields.revision'),
      ]}
    >
      {sorted.map((item) => (
        <tr key={itemKey(item)}>
          <td>
            <ResourceLink
              type={item.type}
              name={item.resource.metadata.name}
              namespace={item.resource.metadata.namespace}
            />
          </td>
          {showKind && (
            <td className={styles.nowrap}>{resources[item.type].kind}</td>
          )}
          <td>{item.resource.metadata.namespace}</td>
          <td className={styles.nowrap}>
            <ResourceStatus resource={item.resource} />
          </td>
          <td className={styles.mono}>
            {shortRevision(itemRevision(item)) ?? '—'}
          </td>
        </tr>
      ))}
    </Table>
  )
}

function Messages({ items }: { items: Item[] }) {
  const { t, language } = useTranslation()
  const messages = items
    .flatMap((item) => {
      const condition = findCondition(item.resource, 'Ready')
      return condition?.message ? [{ item, condition }] : []
    })
    .sort(
      (a, b) =>
        Date.parse(b.condition.lastTransitionTime) -
        Date.parse(a.condition.lastTransitionTime)
    )
    .slice(0, maxMessages)
  if (!messages.length)
    return <p className={styles.muted}>{t('common.empty')}</p>
  return (
    <Table
      headers={[
        t('fields.time'),
        t('fields.status'),
        t('fields.object'),
        t('fields.namespace'),
        t('fields.message'),
      ]}
    >
      {messages.map(({ item, condition }) => (
        <tr key={itemKey(item)}>
          <td className={styles.date}>
            {formatDate(condition.lastTransitionTime, language)}
          </td>
          <td className={styles.nowrap}>
            <ResourceStatus resource={item.resource} />
          </td>
          <td>
            <ObjectLink
              reference={{
                kind: resources[item.type].kind,
                name: item.resource.metadata.name,
              }}
              namespace={item.resource.metadata.namespace}
            />
          </td>
          <td>{item.resource.metadata.namespace}</td>
          <td className={styles.message}>{condition.message}</td>
        </tr>
      ))}
    </Table>
  )
}

function Events({
  events,
}: {
  events: ReturnType<typeof useFluxData>['events']['items']
}) {
  const { t, language } = useTranslation()
  return (
    <Table
      headers={[
        t('fields.time'),
        t('fields.type'),
        t('fields.object'),
        t('fields.namespace'),
        t('fields.reason'),
        t('fields.message'),
      ]}
    >
      {events.slice(0, maxEvents).map((event) => (
        <tr key={`${event.metadata.namespace}/${event.metadata.name}`}>
          <td className={styles.date}>
            {formatDate(eventTime(event), language)}
          </td>
          <td className={styles.nowrap}>
            <Badge
              variant={event.type === 'Warning' ? 'destructive' : 'secondary'}
            >
              {event.type}
            </Badge>
          </td>
          <td>
            <ObjectLink
              reference={{
                kind: event.involvedObject.kind ?? '',
                name: event.involvedObject.name ?? '',
              }}
              namespace={event.involvedObject.namespace}
              group={event.involvedObject.apiVersion?.split('/')[0]}
            />
          </td>
          <td>{event.involvedObject.namespace}</td>
          <td className={styles.nowrap}>{event.reason}</td>
          <td className={styles.message}>{event.message}</td>
        </tr>
      ))}
    </Table>
  )
}

export default function Dashboard() {
  const { t } = useTranslation()
  // Flux usually runs in its own namespace, so the dashboard starts with all
  // namespaces instead of the one selected elsewhere in Kite.
  const [namespace, setNamespace] = useState('_all')
  const data = useFluxData(namespace)
  const { kustomizations, helmreleases, sources, events } = data
  const areas = [kustomizations, helmreleases, sources]
  const all = {
    items: areas.flatMap(({ items }) => items),
    // The tables above already report these errors.
    errors: [],
    isLoading: areas.some(({ isLoading }) => isLoading),
  }
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>{t('dashboard.title')}</h1>
        <div className={styles.toolbar}>
          <NamespaceSelector
            value={namespace}
            onChange={setNamespace}
            showAll
            multiple
          />
          <Button
            variant="outline"
            disabled={data.isFetching}
            onClick={() => void data.refetch()}
          >
            {t('actions.refresh')}
          </Button>
        </div>
      </header>
      {data.installed ? (
        <>
          <div className={styles.grid}>
            <Summary
              title={t('resources.kustomizations')}
              area={kustomizations}
            />
            <Summary title={t('resources.helmreleases')} area={helmreleases} />
            <Summary title={t('resources.sources')} area={sources} />
          </div>
          <Section title={t('resources.kustomizations')}>
            <AreaContent area={kustomizations}>
              <ItemTable items={kustomizations.items} />
            </AreaContent>
          </Section>
          <Section title={t('resources.helmreleases')}>
            <AreaContent area={helmreleases}>
              <ItemTable items={helmreleases.items} />
            </AreaContent>
          </Section>
          <Section title={t('resources.sources')}>
            <AreaContent area={sources}>
              <ItemTable items={sources.items} showKind />
            </AreaContent>
          </Section>
          <Section title={t('dashboard.messages')}>
            <AreaContent area={all}>
              <Messages items={all.items} />
            </AreaContent>
          </Section>
          <Section title={t('dashboard.events')}>
            <AreaContent area={events}>
              <Events events={events.items} />
            </AreaContent>
          </Section>
        </>
      ) : (
        <p className={styles.empty}>{t('dashboard.notInstalled')}</p>
      )}
    </div>
  )
}
