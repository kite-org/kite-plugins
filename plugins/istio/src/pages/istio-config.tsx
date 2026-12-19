import { useMemo, useState } from 'react'
import { usePageTitle } from '@kite-dev/plugin-sdk/hooks'
import { ResourceLink } from '@kite-dev/plugin-sdk/navigation'
import {
  Badge,
  Button,
  Card,
  Input,
  NamespaceSelector,
} from '@kite-dev/plugin-sdk/ui'
import { IconAlertTriangle, IconCheck, IconRefresh } from '@tabler/icons-react'

import { getDiagnosticsForResource, summarizeAuthZPolicy } from '../analyzer'
import { useMeshData } from '../hooks/use-mesh-data'
import { useTranslation } from '../i18n'
import {
  formatAge,
  istioResources,
  shortHost,
  type AuthorizationPolicy,
  type DestinationRule,
  type IstioGateway,
  type IstioResourceKey,
  type IstioSidecar,
  type PeerAuthentication,
  type RequestAuthentication,
  type ServiceEntry,
  type VirtualService,
} from '../resources'
import styles from '../styles/istio.module.css'

const RESOURCE_TABS: Array<{ key: IstioResourceKey; label: string }> = [
  { key: 'virtualservices', label: 'VirtualService' },
  { key: 'destinationrules', label: 'DestinationRule' },
  { key: 'gateways', label: 'Gateway' },
  { key: 'peerauthentications', label: 'PeerAuthentication' },
  { key: 'authorizationpolicies', label: 'AuthorizationPolicy' },
  { key: 'serviceentries', label: 'ServiceEntry' },
  { key: 'sidecars', label: 'Sidecar' },
  { key: 'requestauthentications', label: 'RequestAuthentication' },
]

function summarizeResource(key: IstioResourceKey, item: unknown): string {
  switch (key) {
    case 'virtualservices': {
      const vs = item as VirtualService
      const hosts = (vs.spec?.hosts ?? []).map(shortHost).join(', ')
      const rules = vs.spec?.http?.length ?? 0
      return `${hosts || '*'} · ${rules} HTTP route(s)`
    }
    case 'destinationrules': {
      const dr = item as DestinationRule
      const subsets = (dr.spec?.subsets ?? []).map((s) => s.name).join(', ')
      const tls = dr.spec?.trafficPolicy?.tls?.mode
      return `${shortHost(dr.spec?.host ?? '-')} · subsets: ${subsets || 'none'}${tls ? ` · TLS ${tls}` : ''}`
    }
    case 'gateways': {
      const gw = item as IstioGateway
      const servers = (gw.spec?.servers ?? [])
        .map(
          (s) =>
            `${s.port?.protocol ?? 'HTTP'}:${s.port?.number ?? '-'} (${(s.hosts ?? []).slice(0, 2).join(', ')})`
        )
        .join('; ')
      return servers || '-'
    }
    case 'peerauthentications': {
      const pa = item as PeerAuthentication
      const mode = pa.spec?.mtls?.mode ?? 'UNSET'
      const scope = pa.spec?.selector?.matchLabels
        ? `workload (${Object.entries(pa.spec.selector.matchLabels)
            .map(([k, v]) => `${k}=${v}`)
            .join(',')})`
        : 'namespace-wide'
      return `mTLS ${mode} · ${scope}`
    }
    case 'authorizationpolicies': {
      const ap = item as AuthorizationPolicy
      return summarizeAuthZPolicy(ap).slice(0, 2).join(' ; ')
    }
    case 'serviceentries': {
      const se = item as ServiceEntry
      return `${(se.spec?.hosts ?? []).join(', ') || '-'} · ${se.spec?.location ?? 'MESH_EXTERNAL'}`
    }
    case 'sidecars': {
      const sc = item as IstioSidecar
      const egressCount = (sc.spec?.egress ?? []).flatMap(
        (e) => e.hosts ?? []
      ).length
      return `${egressCount} egress host rule(s)`
    }
    case 'requestauthentications': {
      const ra = item as RequestAuthentication
      return `${ra.spec?.jwtRules?.length ?? 0} JWT rule(s)`
    }
  }
}

export default function IstioConfigPage() {
  const { t } = useTranslation()
  usePageTitle(t('config.title'))

  const [namespace, setNamespace] = useState('_all')
  const [activeTab, setActiveTab] =
    useState<IstioResourceKey>('virtualservices')
  const [search, setSearch] = useState('')

  const { snapshot, diagnostics, isLoading, refetchAll } = useMeshData({
    namespace,
  })

  const itemsByTab = useMemo(
    () => ({
      virtualservices: snapshot.virtualServices,
      destinationrules: snapshot.destinationRules,
      gateways: snapshot.gateways,
      peerauthentications: snapshot.peerAuthentications,
      authorizationpolicies: snapshot.authorizationPolicies,
      serviceentries: snapshot.serviceEntries,
      sidecars: snapshot.sidecars,
      requestauthentications: snapshot.requestAuthentications,
    }),
    [snapshot]
  )

  const currentItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = itemsByTab[activeTab] ?? []
    if (!q) return list
    return list.filter(
      (item) =>
        item.metadata.name.toLowerCase().includes(q) ||
        (item.metadata.namespace ?? '').toLowerCase().includes(q) ||
        summarizeResource(activeTab, item).toLowerCase().includes(q)
    )
  }, [itemsByTab, activeTab, search])

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <div className={styles.pageTitle}>{t('config.title')}</div>
        <div className={styles.actions}>
          <NamespaceSelector
            value={namespace}
            onChange={setNamespace}
            showAll
          />
          <Button variant="outline" size="sm" onClick={() => void refetchAll()}>
            <IconRefresh size={14} />
            {t('common.refresh')}
          </Button>
        </div>
      </div>

      <div className={styles.configTabs} role="tablist">
        {RESOURCE_TABS.map((tab) => {
          const count = itemsByTab[tab.key]?.length ?? 0
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.key}
              className={`${styles.configTab} ${
                activeTab === tab.key ? styles.configTabActive : ''
              }`}
              onClick={() => setActiveTab(tab.key)}
            >
              {tab.label} ({count})
            </button>
          )
        })}
      </div>

      <Card className={styles.card}>
        <div className={styles.cardHeader}>
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('config.searchPlaceholder')}
            style={{ maxWidth: 320 }}
          />
          <span className={styles.muted}>
            {currentItems.length}{' '}
            {currentItems.length === 1
              ? t('config.itemUnit')
              : t('config.itemsUnit')}
          </span>
        </div>

        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{t('common.name')}</th>
                <th>{t('common.namespace')}</th>
                <th>{t('config.validation')}</th>
                <th>{t('config.summary')}</th>
                <th>{t('common.age')}</th>
              </tr>
            </thead>
            <tbody>
              {currentItems.map((item) => {
                const ns = item.metadata.namespace ?? 'default'
                const itemDiags = getDiagnosticsForResource(
                  diagnostics,
                  activeTab,
                  ns,
                  item.metadata.name
                )
                const hasError = itemDiags.some((d) => d.severity === 'error')
                const hasWarn = itemDiags.some((d) => d.severity === 'warning')
                return (
                  <tr key={`${ns}/${item.metadata.name}`}>
                    <td>
                      <ResourceLink
                        resource={istioResources[activeTab]}
                        namespace={ns}
                        name={item.metadata.name}
                        className={styles.link}
                      >
                        {item.metadata.name}
                      </ResourceLink>
                    </td>
                    <td className={styles.muted}>{ns}</td>
                    <td>
                      {hasError ? (
                        <Badge
                          variant="outline"
                          className={styles.badgeRed}
                          title={itemDiags.map((d) => d.title).join('\n')}
                        >
                          <IconAlertTriangle size={12} />
                          {itemDiags.length} Error
                        </Badge>
                      ) : hasWarn ? (
                        <Badge
                          variant="outline"
                          className={styles.badgeAmber}
                          title={itemDiags.map((d) => d.title).join('\n')}
                        >
                          <IconAlertTriangle size={12} />
                          {itemDiags.length} Warn
                        </Badge>
                      ) : (
                        <Badge variant="outline" className={styles.badgeGreen}>
                          <IconCheck size={12} />
                          OK
                        </Badge>
                      )}
                    </td>
                    <td className={styles.mono}>
                      {summarizeResource(activeTab, item)}
                    </td>
                    <td className={styles.muted}>
                      {formatAge(item.metadata.creationTimestamp)}
                    </td>
                  </tr>
                )
              })}
              {currentItems.length === 0 && (
                <tr>
                  <td colSpan={5} className={styles.empty}>
                    {isLoading ? t('common.loading') : t('common.empty')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
