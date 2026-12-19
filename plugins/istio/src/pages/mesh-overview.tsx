import { useMemo, useState } from 'react'
import { usePageTitle } from '@kite-dev/plugin-sdk/hooks'
import {
  PluginLink,
  resolveResourcePath,
  ResourceLink,
} from '@kite-dev/plugin-sdk/navigation'
import { patchResource } from '@kite-dev/plugin-sdk/resources'
import { Badge, Button, Card, toast } from '@kite-dev/plugin-sdk/ui'
import {
  IconAlertTriangle,
  IconBox,
  IconCheck,
  IconLock,
  IconRefresh,
  IconRoute,
  IconSailboat,
  IconStethoscope,
} from '@tabler/icons-react'
import { Link } from 'react-router-dom'

import type { DiagnosticSeverity, NamespaceMeshStatus } from '../analyzer'
import { useMeshData } from '../hooks/use-mesh-data'
import { useTranslation } from '../i18n'
import { coreResources, istioResources } from '../resources'
import styles from '../styles/istio.module.css'

export default function MeshOverviewPage() {
  const { t } = useTranslation()
  usePageTitle(t('overview.title'))

  const {
    controlPlane,
    namespaceStatuses,
    diagnostics,
    isLoading,
    refetchAll,
  } = useMeshData()

  const [severityFilter, setSeverityFilter] = useState<
    'all' | DiagnosticSeverity
  >('all')
  const [mutatingNs, setMutatingNs] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const coverageStats = useMemo(() => {
    let totalPods = 0
    let meshedPods = 0
    let missingPods = 0
    let strictNs = 0
    let permissiveNs = 0
    for (const ns of namespaceStatuses) {
      if (ns.mode !== 'unmanaged') {
        totalPods += ns.totalPods
        meshedPods += ns.injectedPods + ns.ambientPods
        missingPods += ns.missingSidecarPods
      }
      if (ns.effectiveMtls === 'STRICT') strictNs++
      else permissiveNs++
    }
    const pct = totalPods > 0 ? Math.round((meshedPods / totalPods) * 100) : 0
    return { totalPods, meshedPods, missingPods, pct, strictNs, permissiveNs }
  }, [namespaceStatuses])

  const errorCount = diagnostics.filter((d) => d.severity === 'error').length
  const warnCount = diagnostics.filter((d) => d.severity === 'warning').length
  const visibleDiagnostics = useMemo(
    () =>
      severityFilter === 'all'
        ? diagnostics
        : diagnostics.filter((d) => d.severity === severityFilter),
    [diagnostics, severityFilter]
  )

  const handleRefresh = async () => {
    setRefreshing(true)
    try {
      await refetchAll()
    } finally {
      setRefreshing(false)
    }
  }

  const handleToggleInjection = async (item: NamespaceMeshStatus) => {
    if (item.mode === 'ambient') {
      toast.info(t('overview.ambientManagedHint'))
      return
    }
    const enable = item.mode === 'unmanaged'
    setMutatingNs(item.name)
    try {
      const nextLabels: Record<string, string | null> = enable
        ? { 'istio-injection': 'enabled' }
        : { 'istio-injection': null, 'istio.io/rev': null }
      await patchResource(coreResources.namespaces, item.name, {
        metadata: { labels: nextLabels },
      })
      toast.success(
        enable
          ? t('overview.injectionEnabledToast', { name: item.name })
          : t('overview.injectionDisabledToast', { name: item.name })
      )
      await refetchAll()
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('common.operationFailed')
      )
    } finally {
      setMutatingNs(null)
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <div className={styles.pageTitle}>
          <span>{t('overview.title')}</span>
          <Badge variant="secondary">
            {controlPlane.hasAmbient
              ? controlPlane.istiodTotal > 0
                ? t('overview.modeHybrid')
                : t('overview.modeAmbient')
              : controlPlane.installed
                ? t('overview.modeSidecar')
                : t('overview.notDetected')}
          </Badge>
        </div>
        <div className={styles.actions}>
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={refreshing || isLoading}
          >
            <IconRefresh size={14} />
            {t('common.refresh')}
          </Button>
          <Button size="sm" asChild>
            <PluginLink route="topology">
              <IconRoute size={14} />
              {t('nav.topology')}
            </PluginLink>
          </Button>
        </div>
      </div>

      {/* KPI Row — restrained monochrome Kite style */}
      <div className={styles.kpiGrid}>
        <div className={styles.kpiCard}>
          <div className={styles.kpiTop}>
            <span>{t('overview.controlPlane')}</span>
            <IconSailboat size={15} />
          </div>
          <div className={styles.kpiValue}>
            {controlPlane.istiodReady} / {controlPlane.istiodTotal}
          </div>
          <div className={styles.kpiMeta}>
            <span
              className={`${styles.dot} ${
                controlPlane.istiodReady > 0 ? styles.dotOk : styles.dotWarn
              }`}
            />
            {controlPlane.versions[0]
              ? `v${controlPlane.versions[0]}`
              : t('overview.noIstiod')}
            {controlPlane.revisions.length > 0 &&
              ` · rev ${controlPlane.revisions.join(', ')}`}
            {controlPlane.ztunnelTotal > 0 &&
              ` · ztunnel ${controlPlane.ztunnelReady}/${controlPlane.ztunnelTotal}`}
          </div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiTop}>
            <span>{t('overview.coverage')}</span>
            <IconBox size={15} />
          </div>
          <div className={styles.kpiValue}>{coverageStats.pct}%</div>
          <div className={styles.kpiMeta}>
            <span
              className={`${styles.dot} ${
                coverageStats.missingPods > 0 ? styles.dotWarn : styles.dotOk
              }`}
            />
            <span>
              {coverageStats.meshedPods}/{coverageStats.totalPods} pods
            </span>
            {coverageStats.missingPods > 0 && (
              <span className={styles.textWarn}>
                ·{' '}
                {t('overview.missingSidecar', {
                  count: coverageStats.missingPods,
                })}
              </span>
            )}
          </div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiTop}>
            <span>{t('overview.mtlsPosture')}</span>
            <IconLock size={15} />
          </div>
          <div className={styles.kpiValue}>
            {coverageStats.strictNs > 0 && coverageStats.permissiveNs === 0
              ? 'STRICT'
              : coverageStats.strictNs > 0
                ? 'MIXED'
                : 'PERMISSIVE'}
          </div>
          <div className={styles.kpiMeta}>
            {coverageStats.strictNs} STRICT · {coverageStats.permissiveNs}{' '}
            PERMISSIVE
          </div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiTop}>
            <span>{t('overview.diagnostics')}</span>
            <IconStethoscope size={15} />
          </div>
          <div className={styles.kpiValue}>{diagnostics.length}</div>
          <div className={styles.kpiMeta}>
            <span
              className={`${styles.dot} ${
                errorCount > 0
                  ? styles.dotErr
                  : warnCount > 0
                    ? styles.dotWarn
                    : styles.dotOk
              }`}
            />
            {diagnostics.length === 0 ? (
              <span>{t('overview.allHealthy')}</span>
            ) : (
              <span>
                {errorCount} Error · {warnCount} Warning
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Main 2-column grid */}
      <div className={styles.grid2}>
        {/* Namespace Mesh Table */}
        <Card className={styles.card}>
          <div className={styles.cardHeader}>
            <div className={styles.cardTitle}>
              {t('overview.namespacesTitle')}
            </div>
            <span className={styles.muted}>
              {namespaceStatuses.length} {t('overview.namespacesUnit')}
            </span>
          </div>
          <div className={styles.tableScroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>{t('common.namespace')}</th>
                  <th>{t('overview.dataplaneMode')}</th>
                  <th>{t('overview.podCoverage')}</th>
                  <th>{t('overview.effectiveMtls')}</th>
                  <th>{t('overview.autoInject')}</th>
                </tr>
              </thead>
              <tbody>
                {namespaceStatuses.map((item) => (
                  <tr key={item.name}>
                    <td>
                      <Link
                        to={`/namespaces/${item.name}`}
                        className={styles.link}
                      >
                        {item.name}
                      </Link>
                    </td>
                    <td>
                      {item.mode === 'sidecar' ? (
                        <Badge variant="outline" className={styles.badgeBlue}>
                          Sidecar
                          {item.revision && item.revision !== 'default'
                            ? ` · ${item.revision}`
                            : ''}
                        </Badge>
                      ) : item.mode === 'ambient' ? (
                        <Badge variant="outline" className={styles.badgePurple}>
                          Ambient{item.hasWaypoint ? ' · Waypoint' : ''}
                        </Badge>
                      ) : (
                        <Badge variant="secondary">
                          {t('overview.unmanaged')}
                        </Badge>
                      )}
                    </td>
                    <td>
                      <span>
                        {item.mode === 'ambient'
                          ? item.ambientPods
                          : item.injectedPods}
                        /{item.totalPods}
                      </span>
                      {item.missingSidecarPods > 0 && (
                        <Badge
                          variant="outline"
                          className={styles.badgeAmber}
                          style={{ marginLeft: 6 }}
                        >
                          {t('overview.needRestart', {
                            count: item.missingSidecarPods,
                          })}
                        </Badge>
                      )}
                    </td>
                    <td>
                      <Badge
                        variant="outline"
                        className={
                          item.effectiveMtls === 'STRICT'
                            ? styles.badgeGreen
                            : item.effectiveMtls === 'DISABLE'
                              ? styles.badgeRed
                              : styles.badgeAmber
                        }
                      >
                        {item.effectiveMtls}
                        {item.mtlsInherited ? ' *' : ''}
                      </Badge>
                    </td>
                    <td>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={item.mode !== 'unmanaged'}
                        disabled={
                          mutatingNs === item.name || item.mode === 'ambient'
                        }
                        className={`${styles.toggle} ${
                          item.mode !== 'unmanaged' ? styles.toggleOn : ''
                        }`}
                        onClick={() => void handleToggleInjection(item)}
                        title={
                          item.mode === 'ambient'
                            ? t('overview.ambientManagedHint')
                            : t('overview.toggleInjectionHint')
                        }
                      >
                        <span className={styles.toggleKnob} />
                      </button>
                    </td>
                  </tr>
                ))}
                {namespaceStatuses.length === 0 && (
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

        {/* Built-in Config Diagnostics */}
        <Card className={styles.card}>
          <div className={styles.cardHeader}>
            <div className={styles.cardTitle}>
              {t('overview.diagnosticsTitle')}
            </div>
            <div className={styles.segControl}>
              {(['all', 'error', 'warning'] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  className={`${styles.segBtn} ${
                    severityFilter === level ? styles.segBtnActive : ''
                  }`}
                  onClick={() => setSeverityFilter(level)}
                >
                  {level === 'all'
                    ? `${t('common.all')} (${diagnostics.length})`
                    : level === 'error'
                      ? `Error (${errorCount})`
                      : `Warn (${warnCount})`}
                </button>
              ))}
            </div>
          </div>

          <div>
            {visibleDiagnostics.length === 0 ? (
              <div className={styles.empty}>
                <IconCheck size={28} />
                <div>{t('overview.noDiagnostics')}</div>
              </div>
            ) : (
              visibleDiagnostics.map((diag) => (
                <div key={diag.id} className={styles.diagItem}>
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        flexWrap: 'wrap',
                      }}
                    >
                      <Badge
                        variant="outline"
                        className={
                          diag.severity === 'error'
                            ? styles.badgeRed
                            : styles.badgeAmber
                        }
                      >
                        <IconAlertTriangle size={12} />
                        {diag.code}
                      </Badge>
                      <span className={`${styles.mono} ${styles.muted}`}>
                        {diag.namespace}/{diag.resourceKind}/{diag.resourceName}
                      </span>
                    </div>
                    <div className={styles.diagTitle}>{diag.title}</div>
                    <div className={styles.diagDetail}>{diag.detail}</div>
                  </div>
                  <div style={{ flexShrink: 0 }}>
                    {diag.resourceKey ? (
                      <Button variant="outline" size="sm" asChild>
                        <ResourceLink
                          resource={istioResources[diag.resourceKey]}
                          namespace={diag.namespace}
                          name={diag.resourceName}
                        >
                          {t('common.inspect')}
                        </ResourceLink>
                      </Button>
                    ) : diag.nativeResource ? (
                      <Button variant="outline" size="sm" asChild>
                        <Link
                          to={
                            diag.nativeResource === 'namespaces'
                              ? `/namespaces/${diag.resourceName}`
                              : `/${diag.nativeResource}/${diag.namespace}/${diag.resourceName}`
                          }
                        >
                          {t('common.inspect')}
                        </Link>
                      </Button>
                    ) : (
                      <Button variant="outline" size="sm" asChild>
                        <Link
                          to={resolveResourcePath(
                            istioResources.virtualservices
                          )}
                        >
                          {t('common.inspect')}
                        </Link>
                      </Button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>
    </div>
  )
}
