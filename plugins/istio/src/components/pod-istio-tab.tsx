import { useMemo, useState } from 'react'
import { ResourceLink } from '@kite-dev/plugin-sdk/navigation'
import {
  useResource,
  useResourceContext,
  useResources,
} from '@kite-dev/plugin-sdk/resources'
import { Badge, Button, Card, LogViewer, toast } from '@kite-dev/plugin-sdk/ui'
import { IconFileText, IconRefresh, IconShieldCheck } from '@tabler/icons-react'

import { resolvePodMeshInfo, summarizeAuthZPolicy } from '../analyzer'
import {
  fetchEnvoyCerts,
  fetchEnvoyClusters,
  fetchEnvoyRoutes,
  fetchProxySyncStatus,
  type EnvoyCertSummary,
  type EnvoyClusterSummary,
  type EnvoyRouteSummary,
  type ProxySyncStatus,
} from '../envoy'
import { useTranslation } from '../i18n'
import {
  coreResources,
  istioResources,
  type AuthorizationPolicy,
  type Namespace,
  type PeerAuthentication,
  type Pod,
} from '../resources'
import styles from '../styles/istio.module.css'

type EnvoyTab = 'routes' | 'clusters' | 'certs'

export default function PodIstioTab() {
  const { resource: pod } = useResourceContext<Pod>()
  const { t } = useTranslation()
  const namespace = pod.metadata?.namespace ?? 'default'
  const podName = pod.metadata?.name ?? ''

  const nsQuery = useResource<Namespace>(coreResources.namespaces, namespace)
  const peerAuths = useResources<PeerAuthentication>(
    istioResources.peerauthentications,
    { namespace: '_all' }
  )
  const authPolicies = useResources<AuthorizationPolicy>(
    istioResources.authorizationpolicies,
    { namespace: '_all' }
  )
  const istiodPods = useResources<Pod>(coreResources.pods, {
    namespace: 'istio-system',
    labelSelector: 'app=istiod',
  })

  const info = useMemo(
    () =>
      resolvePodMeshInfo(
        pod,
        nsQuery.data,
        peerAuths.data ?? [],
        authPolicies.data ?? []
      ),
    [pod, nsQuery.data, peerAuths.data, authPolicies.data]
  )

  const [activeTab, setActiveTab] = useState<EnvoyTab>('routes')
  const [loadingEnvoy, setLoadingEnvoy] = useState(false)
  const [envoyError, setEnvoyError] = useState<string | null>(null)
  const [syncStatus, setSyncStatus] = useState<ProxySyncStatus | null>(null)
  const [routes, setRoutes] = useState<EnvoyRouteSummary[] | null>(null)
  const [clusters, setClusters] = useState<EnvoyClusterSummary[] | null>(null)
  const [certs, setCerts] = useState<EnvoyCertSummary[] | null>(null)
  const [showLogs, setShowLogs] = useState(false)

  const handleLoadEnvoy = async () => {
    if (!info.hasSidecar) return
    setLoadingEnvoy(true)
    setEnvoyError(null)
    try {
      const container = info.proxyContainerName ?? 'istio-proxy'
      const [r, c, ct] = await Promise.all([
        fetchEnvoyRoutes(namespace, podName, container),
        fetchEnvoyClusters(namespace, podName, container),
        fetchEnvoyCerts(namespace, podName, container),
      ])
      setRoutes(r)
      setClusters(c)
      setCerts(ct)

      const istiod = istiodPods.data?.find((p) =>
        p.status?.conditions?.some(
          (cond) => cond.type === 'Ready' && cond.status === 'True'
        )
      )
      if (istiod?.metadata?.name) {
        try {
          const sync = await fetchProxySyncStatus(
            istiod.metadata.namespace ?? 'istio-system',
            istiod.metadata.name,
            podName,
            namespace
          )
          setSyncStatus(sync)
        } catch {
          // istiod exec permission is optional
        }
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : t('common.operationFailed')
      setEnvoyError(msg)
      toast.error(msg)
    } finally {
      setLoadingEnvoy(false)
    }
  }

  return (
    <div className={styles.page}>
      {/* Summary Strip */}
      <div className={styles.kpiGrid}>
        <div className={styles.kpiCard}>
          <div>
            <div className={styles.kpiLabel}>{t('podTab.dataplane')}</div>
            <div style={{ marginTop: 6 }}>
              <Badge
                variant="outline"
                className={
                  info.mode === 'sidecar'
                    ? styles.badgeBlue
                    : info.mode === 'ambient'
                      ? styles.badgePurple
                      : styles.badgeAmber
                }
              >
                {info.mode === 'sidecar'
                  ? `Sidecar${info.proxyVersion ? ` · v${info.proxyVersion}` : ''}`
                  : info.mode === 'ambient'
                    ? 'Ambient (ztunnel)'
                    : t('overview.unmanaged')}
              </Badge>
            </div>
          </div>
        </div>

        <div className={styles.kpiCard}>
          <div>
            <div className={styles.kpiLabel}>{t('podTab.spiffeIdentity')}</div>
            <div
              className={styles.mono}
              style={{ marginTop: 6, wordBreak: 'break-all' }}
            >
              {info.spiffe}
            </div>
          </div>
        </div>

        <div className={styles.kpiCard}>
          <div>
            <div className={styles.kpiLabel}>{t('overview.effectiveMtls')}</div>
            <div style={{ marginTop: 6 }}>
              <Badge
                variant="outline"
                className={
                  info.effectiveMtls === 'STRICT'
                    ? styles.badgeGreen
                    : info.effectiveMtls === 'DISABLE'
                      ? styles.badgeRed
                      : styles.badgeAmber
                }
              >
                {info.effectiveMtls}
              </Badge>
            </div>
          </div>
        </div>

        <div className={styles.kpiCard}>
          <div>
            <div className={styles.kpiLabel}>{t('podTab.xdsSync')}</div>
            <div className={styles.actions} style={{ marginTop: 6 }}>
              {syncStatus ? (
                (['cds', 'lds', 'eds', 'rds'] as const).map((k) => (
                  <Badge
                    key={k}
                    variant="outline"
                    className={
                      syncStatus[k] === 'SYNCED'
                        ? styles.badgeGreen
                        : syncStatus[k] === 'STALE'
                          ? styles.badgeRed
                          : styles.badgeAmber
                    }
                  >
                    {k.toUpperCase()}: {syncStatus[k]}
                  </Badge>
                ))
              ) : (
                <span className={styles.muted}>{t('podTab.clickToLoad')}</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Envoy On-Demand Diagnostics */}
      {info.hasSidecar && (
        <Card className={styles.card}>
          <div className={styles.cardHeader}>
            <div className={styles.segControl}>
              {(['routes', 'clusters', 'certs'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  className={`${styles.segBtn} ${
                    activeTab === tab ? styles.segBtnActive : ''
                  }`}
                  onClick={() => setActiveTab(tab)}
                >
                  {tab === 'routes'
                    ? `Routes${routes ? ` (${routes.length})` : ''}`
                    : tab === 'clusters'
                      ? `Clusters${clusters ? ` (${clusters.length})` : ''}`
                      : `Certs${certs ? ` (${certs.length})` : ''}`}
                </button>
              ))}
            </div>
            <div className={styles.actions}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowLogs((v) => !v)}
              >
                <IconFileText size={14} />
                {showLogs ? t('podTab.hideProxyLogs') : t('podTab.proxyLogs')}
              </Button>
              <Button
                size="sm"
                onClick={() => void handleLoadEnvoy()}
                disabled={loadingEnvoy}
              >
                <IconRefresh size={14} />
                {loadingEnvoy
                  ? t('common.loading')
                  : routes
                    ? t('common.refresh')
                    : t('podTab.loadEnvoy')}
              </Button>
            </div>
          </div>

          {envoyError && (
            <div
              className={styles.cardBody}
              style={{ color: 'var(--destructive)' }}
            >
              {envoyError}
            </div>
          )}

          {!routes && !loadingEnvoy && !envoyError && (
            <div className={styles.empty}>
              <div>{t('podTab.onDemandHint')}</div>
            </div>
          )}

          {routes && activeTab === 'routes' && (
            <div className={styles.tableScroll}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Route</th>
                    <th>Domains</th>
                    <th>Match</th>
                    <th>Targets</th>
                  </tr>
                </thead>
                <tbody>
                  {routes.map((r, i) => (
                    <tr key={i}>
                      <td className={styles.mono}>{r.name}</td>
                      <td className={styles.mono}>{r.domains}</td>
                      <td className={styles.mono}>{r.match}</td>
                      <td className={styles.mono}>{r.targets}</td>
                    </tr>
                  ))}
                  {routes.length === 0 && (
                    <tr>
                      <td colSpan={4} className={styles.empty}>
                        {t('common.empty')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {clusters && activeTab === 'clusters' && (
            <div className={styles.tableScroll}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Direction</th>
                    <th>Service FQDN</th>
                    <th>Port</th>
                    <th>Subset</th>
                    <th>Healthy Endpoints</th>
                  </tr>
                </thead>
                <tbody>
                  {clusters.map((c) => (
                    <tr key={c.name}>
                      <td>{c.direction}</td>
                      <td className={styles.mono}>{c.host}</td>
                      <td className={styles.mono}>{c.port}</td>
                      <td>
                        <Badge variant="secondary">{c.subset}</Badge>
                      </td>
                      <td>
                        <Badge
                          variant="outline"
                          className={
                            c.healthy === c.total && c.total > 0
                              ? styles.badgeGreen
                              : styles.badgeAmber
                          }
                        >
                          {c.healthy} / {c.total}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                  {clusters.length === 0 && (
                    <tr>
                      <td colSpan={5} className={styles.empty}>
                        {t('common.empty')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {certs && activeTab === 'certs' && (
            <div className={styles.tableScroll}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Certificate</th>
                    <th>Subject / SPIFFE</th>
                    <th>Valid Until</th>
                    <th>Remaining</th>
                  </tr>
                </thead>
                <tbody>
                  {certs.map((cert, i) => (
                    <tr key={i}>
                      <td className={styles.mono}>{cert.name}</td>
                      <td className={styles.mono}>{cert.subject}</td>
                      <td className={styles.mono}>{cert.validUntil}</td>
                      <td>
                        <Badge
                          variant="outline"
                          className={
                            cert.remainingHours !== null &&
                            cert.remainingHours < 2
                              ? styles.badgeRed
                              : styles.badgeGreen
                          }
                        >
                          {cert.remainingHours !== null
                            ? `${cert.remainingHours}h`
                            : '-'}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Inline istio-proxy LogViewer */}
      {showLogs && info.hasSidecar && (
        <Card className={styles.card}>
          <div
            style={{ height: 480, display: 'flex', flexDirection: 'column' }}
          >
            <LogViewer
              namespace={namespace}
              podName={podName}
              containers={pod.spec?.containers}
              initContainers={pod.spec?.initContainers}
              selectedContainerName={info.proxyContainerName ?? 'istio-proxy'}
            />
          </div>
        </Card>
      )}

      {/* Matching AuthorizationPolicies */}
      <Card className={styles.card}>
        <div className={styles.cardHeader}>
          <div className={styles.cardTitle}>
            {t('podTab.authPolicies')} ({info.matchingAuthPolicies.length})
          </div>
        </div>
        <div className={styles.cardBody}>
          {info.matchingAuthPolicies.length === 0 ? (
            <div className={styles.muted}>{t('serviceTab.noAuthPolicies')}</div>
          ) : (
            info.matchingAuthPolicies.map((ap) => (
              <div
                key={`${ap.metadata.namespace}/${ap.metadata.name}`}
                style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
              >
                <ResourceLink
                  resource={istioResources.authorizationpolicies}
                  namespace={ap.metadata.namespace}
                  name={ap.metadata.name}
                  className={styles.link}
                >
                  <IconShieldCheck
                    size={14}
                    style={{ display: 'inline', marginRight: 4 }}
                  />
                  {ap.metadata.name}
                </ResourceLink>
                {summarizeAuthZPolicy(ap).map((line, i) => (
                  <div key={i} className={styles.policyFlow}>
                    <span className={styles.mono}>{line}</span>
                  </div>
                ))}
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  )
}
