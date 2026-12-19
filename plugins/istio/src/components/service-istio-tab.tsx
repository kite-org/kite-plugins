import { useMemo, useState } from 'react'
import { ResourceLink } from '@kite-dev/plugin-sdk/navigation'
import {
  createResource,
  useResourceContext,
  useResources,
} from '@kite-dev/plugin-sdk/resources'
import {
  Badge,
  Button,
  Card,
  Input,
  Label,
  toast,
} from '@kite-dev/plugin-sdk/ui'
import { IconLock, IconPlus, IconShieldCheck } from '@tabler/icons-react'

import { resolveServiceIstioPolicies, summarizeAuthZPolicy } from '../analyzer'
import { useTranslation } from '../i18n'
import { useServiceRedMetrics } from '../prometheus'
import {
  coreResources,
  istioResources,
  matchLabels,
  type AuthorizationPolicy,
  type DestinationRule,
  type PeerAuthentication,
  type Pod,
  type Service,
  type VirtualService,
} from '../resources'
import styles from '../styles/istio.module.css'
import { CanaryWeightEditor } from './canary-weight-editor'

export default function ServiceIstioTab() {
  const { resource: service } = useResourceContext<Service>()
  const { t } = useTranslation()
  const namespace = service.metadata?.namespace ?? 'default'
  const serviceName = service.metadata?.name ?? ''

  const virtualServices = useResources<VirtualService>(
    istioResources.virtualservices,
    { namespace: '_all' }
  )
  const destinationRules = useResources<DestinationRule>(
    istioResources.destinationrules,
    { namespace: '_all' }
  )
  const peerAuths = useResources<PeerAuthentication>(
    istioResources.peerauthentications,
    { namespace: '_all' }
  )
  const authPolicies = useResources<AuthorizationPolicy>(
    istioResources.authorizationpolicies,
    { namespace: '_all' }
  )
  const pods = useResources<Pod>(coreResources.pods, { namespace })

  const red = useServiceRedMetrics(namespace, serviceName)

  const resolved = useMemo(
    () =>
      resolveServiceIstioPolicies(
        service,
        virtualServices.data ?? [],
        destinationRules.data ?? [],
        peerAuths.data ?? [],
        authPolicies.data ?? [],
        pods.data ?? []
      ),
    [
      service,
      virtualServices.data,
      destinationRules.data,
      peerAuths.data,
      authPolicies.data,
      pods.data,
    ]
  )

  const detectedVersions = useMemo(() => {
    const set = new Set<string>()
    for (const p of resolved.servicePods) {
      const v = p.metadata?.labels?.version
      if (v) set.add(v)
    }
    return [...set].sort()
  }, [resolved.servicePods])

  const [creatingCanary, setCreatingCanary] = useState(false)
  const [subsetA, setSubsetA] = useState('v1')
  const [subsetB, setSubsetB] = useState('v2')
  const [weightA, setWeightA] = useState(80)

  const handleCreateCanary = async () => {
    const a = (detectedVersions[0] || subsetA).trim()
    const b = (detectedVersions[1] || subsetB).trim()
    if (!a || !b || a === b) {
      toast.error(t('canary.distinctSubsetsRequired'))
      return
    }
    setCreatingCanary(true)
    try {
      if (resolved.matchingDR.length === 0) {
        await createResource(
          istioResources.destinationrules,
          {
            apiVersion: 'networking.istio.io/v1',
            kind: 'DestinationRule',
            metadata: { name: `${serviceName}-dr`, namespace },
            spec: {
              host: serviceName,
              trafficPolicy: { tls: { mode: 'ISTIO_MUTUAL' } },
              subsets: [
                { name: a, labels: { version: a } },
                { name: b, labels: { version: b } },
              ],
            },
          },
          { namespace }
        )
      }
      await createResource(
        istioResources.virtualservices,
        {
          apiVersion: 'networking.istio.io/v1',
          kind: 'VirtualService',
          metadata: { name: `${serviceName}-vs`, namespace },
          spec: {
            hosts: [serviceName],
            http: [
              {
                name: 'canary-split',
                route: [
                  {
                    destination: { host: serviceName, subset: a },
                    weight: weightA,
                  },
                  {
                    destination: { host: serviceName, subset: b },
                    weight: 100 - weightA,
                  },
                ],
              },
            ],
          },
        },
        { namespace }
      )
      toast.success(t('canary.created'))
      await Promise.all([virtualServices.refetch(), destinationRules.refetch()])
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('common.operationFailed')
      )
    } finally {
      setCreatingCanary(false)
    }
  }

  return (
    <div className={styles.page}>
      {red.prometheusEnabled && red.metrics ? (
        <div className={styles.metricStrip}>
          <div className={styles.metricBox}>
            <div className={styles.kpiLabel}>{t('serviceTab.inboundRps')}</div>
            <div className={styles.metricVal}>
              {red.metrics.rps.toFixed(2)}{' '}
              <span className={styles.muted}>req/s</span>
            </div>
          </div>
          <div className={styles.metricBox}>
            <div className={styles.kpiLabel}>{t('serviceTab.successRate')}</div>
            <div className={styles.metricVal}>
              {red.metrics.successRate.toFixed(2)}%
            </div>
          </div>
          <div className={styles.metricBox}>
            <div className={styles.kpiLabel}>{t('serviceTab.p99Latency')}</div>
            <div className={styles.metricVal}>
              {red.metrics.p99Ms !== null
                ? `${red.metrics.p99Ms.toFixed(1)} ms`
                : '-'}
            </div>
          </div>
        </div>
      ) : (
        <div className={styles.policyFlow}>
          <span className={styles.muted}>{t('serviceTab.prometheusHint')}</span>
        </div>
      )}

      {/* Interactive Canary Weight Editors or One-Click Setup Wizard */}
      {resolved.matchingVS.length > 0 ? (
        resolved.matchingVS.map((vs) => (
          <CanaryWeightEditor
            key={`${vs.metadata.namespace}/${vs.metadata.name}`}
            virtualService={vs}
            onUpdated={() => virtualServices.refetch()}
          />
        ))
      ) : (
        <Card className={styles.card}>
          <div className={styles.cardHeader}>
            <div>
              <div className={styles.cardTitle}>{t('canary.setupTitle')}</div>
              <div className={styles.cardSub}>{t('canary.setupDesc')}</div>
            </div>
            <Button
              size="sm"
              disabled={creatingCanary}
              onClick={() => void handleCreateCanary()}
            >
              <IconPlus size={14} />
              {creatingCanary ? t('common.saving') : t('canary.setupAction')}
            </Button>
          </div>
          <div className={styles.cardBody}>
            <div className={styles.formGrid3}>
              <div>
                <Label className={styles.fieldLabel}>
                  {t('canary.stableSubset')}
                </Label>
                <Input
                  value={detectedVersions[0] || subsetA}
                  onChange={(e) => setSubsetA(e.target.value)}
                  disabled={Boolean(detectedVersions[0])}
                />
              </div>
              <div>
                <Label className={styles.fieldLabel}>
                  {t('canary.canarySubset')}
                </Label>
                <Input
                  value={detectedVersions[1] || subsetB}
                  onChange={(e) => setSubsetB(e.target.value)}
                  disabled={Boolean(detectedVersions[1])}
                />
              </div>
              <div>
                <Label className={styles.fieldLabel}>
                  {t('canary.initialSplit')}: {weightA}% / {100 - weightA}%
                </Label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={weightA}
                  onChange={(e) => setWeightA(Number(e.target.value))}
                  className={styles.rangeInput}
                />
              </div>
            </div>
          </div>
        </Card>
      )}

      <div className={styles.grid2Eq}>
        {/* DestinationRules & Subsets */}
        <Card className={styles.card}>
          <div className={styles.cardHeader}>
            <div>
              <div className={styles.cardTitle}>
                {t('serviceTab.trafficPolicy')}
              </div>
              <div className={styles.cardSub}>
                {t('serviceTab.trafficPolicyDesc')}
              </div>
            </div>
            <Badge variant="secondary">{resolved.matchingDR.length} DR</Badge>
          </div>
          <div className={styles.cardBody}>
            {resolved.matchingDR.length === 0 ? (
              <div className={styles.muted}>{t('serviceTab.noDr')}</div>
            ) : (
              resolved.matchingDR.map((dr) => {
                const tp = dr.spec?.trafficPolicy
                return (
                  <div
                    key={dr.metadata.name}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      paddingBottom: 10,
                      borderBottom: '1px solid var(--border)',
                    }}
                  >
                    <ResourceLink
                      resource={istioResources.destinationrules}
                      namespace={dr.metadata.namespace}
                      name={dr.metadata.name}
                      className={styles.link}
                    >
                      {dr.metadata.name}
                    </ResourceLink>
                    <div className={styles.kvRow}>
                      <span className={styles.kvKey}>TLS</span>
                      <span className={styles.kvVal}>
                        <Badge variant="outline" className={styles.badgeBlue}>
                          {tp?.tls?.mode ?? 'ISTIO_MUTUAL (default)'}
                        </Badge>
                      </span>
                    </div>
                    {tp?.outlierDetection && (
                      <div className={styles.kvRow}>
                        <span className={styles.kvKey}>
                          {t('serviceTab.outlierDetection')}
                        </span>
                        <span className={`${styles.kvVal} ${styles.mono}`}>
                          5xx: {tp.outlierDetection.consecutive5xxErrors ?? '-'}{' '}
                          · eject: {tp.outlierDetection.baseEjectionTime ?? '-'}
                        </span>
                      </div>
                    )}
                    {(dr.spec?.subsets?.length ?? 0) > 0 && (
                      <div>
                        <div
                          className={styles.muted}
                          style={{ marginBottom: 4 }}
                        >
                          Subsets
                        </div>
                        <div className={styles.actions}>
                          {dr.spec!.subsets!.map((subset) => {
                            const matchedPods = resolved.servicePods.filter(
                              (p) =>
                                matchLabels(subset.labels, p.metadata?.labels)
                            ).length
                            return (
                              <Badge
                                key={subset.name}
                                variant="outline"
                                className={
                                  matchedPods > 0
                                    ? styles.badgeGreen
                                    : styles.badgeAmber
                                }
                              >
                                {subset.name} ({matchedPods}{' '}
                                {matchedPods === 1 ? 'pod' : 'pods'})
                              </Badge>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </Card>

        {/* Security: mTLS & AuthorizationPolicy */}
        <Card className={styles.card}>
          <div className={styles.cardHeader}>
            <div>
              <div className={styles.cardTitle}>
                {t('serviceTab.securityTitle')}
              </div>
              <div className={styles.cardSub}>
                {t('serviceTab.securityDesc')}
              </div>
            </div>
            <Badge
              variant="outline"
              className={
                resolved.mtls.mode === 'STRICT'
                  ? styles.badgeGreen
                  : resolved.mtls.mode === 'DISABLE'
                    ? styles.badgeRed
                    : styles.badgeAmber
              }
            >
              <IconLock size={12} />
              {resolved.mtls.mode}
            </Badge>
          </div>
          <div className={styles.cardBody}>
            {resolved.matchingAuthPolicies.length === 0 ? (
              <div className={styles.muted}>
                {t('serviceTab.noAuthPolicies')}
              </div>
            ) : (
              resolved.matchingAuthPolicies.map((ap) => (
                <div
                  key={`${ap.metadata.namespace}/${ap.metadata.name}`}
                  style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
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
                    <Badge
                      variant="outline"
                      className={
                        ap.spec?.action === 'DENY'
                          ? styles.badgeRed
                          : styles.badgeGreen
                      }
                    >
                      {ap.spec?.action ?? 'ALLOW'}
                    </Badge>
                  </div>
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
    </div>
  )
}
