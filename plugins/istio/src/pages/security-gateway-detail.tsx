import { useEffect, useState } from 'react'
import {
  resolveResourcePath,
  ResourceLink,
  useParams,
} from '@kite-dev/plugin-sdk/navigation'
import {
  patchResource,
  updateResource,
  useResource,
  useResources,
} from '@kite-dev/plugin-sdk/resources'
import {
  Badge,
  Button,
  Card,
  ResourceDetailShell,
  ResourceEvents,
  ResourceHistoryTable,
  ResourceOverview,
  ResourceYaml,
  toast,
} from '@kite-dev/plugin-sdk/ui'
import { IconLock, IconShieldCheck } from '@tabler/icons-react'
import { Link, useNavigate } from 'react-router-dom'

import { summarizeAuthZPolicy } from '../analyzer'
import { useTranslation } from '../i18n'
import {
  coreResources,
  istioResources,
  matchLabels,
  type AuthorizationPolicy,
  type IstioGateway,
  type MtlsMode,
  type PeerAuthentication,
  type Pod,
  type VirtualService,
} from '../resources'
import styles from '../styles/istio.module.css'

const MTLS_MODES: MtlsMode[] = ['STRICT', 'PERMISSIVE', 'DISABLE', 'UNSET']

function PeerAuthModeEditor({
  pa,
  onSaved,
}: {
  pa: PeerAuthentication
  onSaved: () => Promise<unknown>
}) {
  const { t } = useTranslation()
  const ns = pa.metadata.namespace ?? 'default'
  const [mode, setMode] = useState<MtlsMode>(pa.spec?.mtls?.mode ?? 'UNSET')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setMode(pa.spec?.mtls?.mode ?? 'UNSET')
  }, [pa])

  const handleSave = async () => {
    setSaving(true)
    try {
      await patchResource(
        istioResources.peerauthentications,
        pa.metadata.name,
        { spec: { mtls: { mode } } },
        { namespace: ns }
      )
      toast.success(t('detail.saved'))
      await onSaved()
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('common.operationFailed')
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className={styles.card}>
      <div className={styles.cardHeader}>
        <div>
          <div className={styles.cardTitle}>{t('detail.mtlsEditorTitle')}</div>
          <div className={styles.cardSub}>{t('detail.mtlsEditorDesc')}</div>
        </div>
        <Button
          size="sm"
          disabled={saving || mode === (pa.spec?.mtls?.mode ?? 'UNSET')}
          onClick={() => void handleSave()}
        >
          {saving ? t('common.saving') : t('detail.saveChanges')}
        </Button>
      </div>
      <div className={styles.cardBody}>
        <div className={styles.actions}>
          {MTLS_MODES.map((m) => (
            <button
              key={m}
              type="button"
              className={`${styles.configTab} ${
                mode === m ? styles.configTabActive : ''
              }`}
              onClick={() => setMode(m)}
            >
              <IconLock
                size={13}
                style={{ display: 'inline', marginRight: 5 }}
              />
              {m}
            </button>
          ))}
        </div>
      </div>
    </Card>
  )
}

export function PeerAuthenticationDetailPage() {
  const { namespace = 'default', name = '' } = useParams()
  const navigate = useNavigate()
  const { t } = useTranslation()

  const query = useResource<PeerAuthentication>(
    istioResources.peerauthentications,
    name,
    { namespace }
  )

  return (
    <ResourceDetailShell
      resource={istioResources.peerauthentications}
      resourceLabel="PeerAuthentication"
      name={name}
      namespace={namespace}
      data={query.data}
      isLoading={query.isLoading}
      error={query.error}
      onRefresh={() => query.refetch()}
      onDeleted={() =>
        navigate(resolveResourcePath(istioResources.peerauthentications))
      }
      tabs={[
        {
          value: 'overview',
          label: t('detail.tabOverview'),
          content: ({ resource, onRefresh }) => (
            <ResourceOverview
              resource={istioResources.peerauthentications}
              name={name}
              namespace={namespace}
              metadata={resource.metadata}
              relatedResources={null}
              fields={[
                {
                  label: 'mTLS Mode',
                  value: (
                    <Badge
                      variant="outline"
                      className={
                        resource.spec?.mtls?.mode === 'STRICT'
                          ? styles.badgeGreen
                          : resource.spec?.mtls?.mode === 'DISABLE'
                            ? styles.badgeRed
                            : styles.badgeAmber
                      }
                    >
                      {resource.spec?.mtls?.mode ?? 'UNSET'}
                    </Badge>
                  ),
                },
                {
                  label: t('detail.scope'),
                  value: resource.spec?.selector?.matchLabels
                    ? Object.entries(resource.spec.selector.matchLabels)
                        .map(([k, v]) => `${k}=${v}`)
                        .join(', ')
                    : namespace === 'istio-system'
                      ? 'Mesh-wide'
                      : `Namespace (${namespace})`,
                  mono: Boolean(resource.spec?.selector?.matchLabels),
                },
              ]}
            >
              <PeerAuthModeEditor pa={resource} onSaved={onRefresh} />
            </ResourceOverview>
          ),
        },
        {
          value: 'yaml',
          label: 'YAML',
          content: ({ resource, onRefresh }) => (
            <ResourceYaml
              value={resource}
              onSave={async (next) => {
                await updateResource(
                  istioResources.peerauthentications,
                  name,
                  next,
                  { namespace }
                )
                await onRefresh()
              }}
            />
          ),
        },
        {
          value: 'events',
          label: t('detail.tabEvents'),
          content: (
            <ResourceEvents
              resource={istioResources.peerauthentications}
              name={name}
              namespace={namespace}
            />
          ),
        },
        {
          value: 'history',
          label: t('detail.tabHistory'),
          content: ({ resource }) => (
            <ResourceHistoryTable
              resource={istioResources.peerauthentications}
              name={name}
              namespace={namespace}
              currentResource={resource}
            />
          ),
        },
      ]}
    />
  )
}

export function GatewayDetailPage() {
  const { namespace = 'default', name = '' } = useParams()
  const navigate = useNavigate()
  const { t } = useTranslation()

  const query = useResource<IstioGateway>(istioResources.gateways, name, {
    namespace,
  })
  const pods = useResources<Pod>(coreResources.pods, { namespace: '_all' })
  const virtualServices = useResources<VirtualService>(
    istioResources.virtualservices,
    { namespace: '_all' }
  )

  return (
    <ResourceDetailShell
      resource={istioResources.gateways}
      resourceLabel="Gateway"
      name={name}
      namespace={namespace}
      data={query.data}
      isLoading={query.isLoading}
      error={query.error}
      onRefresh={() => query.refetch()}
      onDeleted={() => navigate(resolveResourcePath(istioResources.gateways))}
      tabs={[
        {
          value: 'overview',
          label: t('detail.tabOverview'),
          content: ({ resource }) => {
            const selector = resource.spec?.selector ?? {}
            const matchedPods = (pods.data ?? []).filter((p) =>
              matchLabels(selector, p.metadata?.labels)
            )
            const attachedVS = (virtualServices.data ?? []).filter((vs) =>
              (vs.spec?.gateways ?? []).some(
                (g) => g === name || g === `${namespace}/${name}`
              )
            )

            return (
              <ResourceOverview
                resource={istioResources.gateways}
                name={name}
                namespace={namespace}
                metadata={resource.metadata}
                relatedResources={null}
                fields={[
                  {
                    label: 'Selector',
                    value:
                      Object.entries(selector)
                        .map(([k, v]) => `${k}=${v}`)
                        .join(', ') || '-',
                    mono: true,
                  },
                  {
                    label: t('detail.matchedPods'),
                    value: (
                      <Badge
                        variant="outline"
                        className={
                          matchedPods.length > 0
                            ? styles.badgeGreen
                            : styles.badgeAmber
                        }
                      >
                        {matchedPods.length}{' '}
                        {matchedPods.length === 1 ? 'pod' : 'pods'}
                      </Badge>
                    ),
                  },
                  {
                    label: t('detail.attachedVs'),
                    value:
                      attachedVS.length > 0 ? (
                        <div className={styles.actions}>
                          {attachedVS.map((vs) => (
                            <ResourceLink
                              key={`${vs.metadata.namespace}/${vs.metadata.name}`}
                              resource={istioResources.virtualservices}
                              namespace={vs.metadata.namespace}
                              name={vs.metadata.name}
                              className={styles.link}
                            >
                              {vs.metadata.name}
                            </ResourceLink>
                          ))}
                        </div>
                      ) : (
                        '-'
                      ),
                  },
                ]}
              >
                <Card className={styles.card}>
                  <div className={styles.cardHeader}>
                    <div className={styles.cardTitle}>
                      Servers ({resource.spec?.servers?.length ?? 0})
                    </div>
                  </div>
                  <div className={styles.tableScroll}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th>Port</th>
                          <th>Protocol</th>
                          <th>Hosts</th>
                          <th>TLS</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(resource.spec?.servers ?? []).map((srv, idx) => (
                          <tr key={idx}>
                            <td className={styles.mono}>
                              {srv.port?.number ?? '-'}{' '}
                              {srv.port?.name ? `(${srv.port.name})` : ''}
                            </td>
                            <td>
                              <Badge variant="secondary">
                                {srv.port?.protocol ?? 'HTTP'}
                              </Badge>
                            </td>
                            <td className={styles.mono}>
                              {(srv.hosts ?? []).join(', ') || '*'}
                            </td>
                            <td className={styles.mono}>
                              {srv.tls?.mode
                                ? `${srv.tls.mode}${srv.tls.credentialName ? ` · ${srv.tls.credentialName}` : ''}`
                                : '-'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              </ResourceOverview>
            )
          },
        },
        {
          value: 'yaml',
          label: 'YAML',
          content: ({ resource, onRefresh }) => (
            <ResourceYaml
              value={resource}
              onSave={async (next) => {
                await updateResource(istioResources.gateways, name, next, {
                  namespace,
                })
                await onRefresh()
              }}
            />
          ),
        },
        {
          value: 'events',
          label: t('detail.tabEvents'),
          content: (
            <ResourceEvents
              resource={istioResources.gateways}
              name={name}
              namespace={namespace}
            />
          ),
        },
        {
          value: 'history',
          label: t('detail.tabHistory'),
          content: ({ resource }) => (
            <ResourceHistoryTable
              resource={istioResources.gateways}
              name={name}
              namespace={namespace}
              currentResource={resource}
            />
          ),
        },
      ]}
    />
  )
}

export function AuthorizationPolicyDetailPage() {
  const { namespace = 'default', name = '' } = useParams()
  const navigate = useNavigate()
  const { t } = useTranslation()

  const query = useResource<AuthorizationPolicy>(
    istioResources.authorizationpolicies,
    name,
    { namespace }
  )
  const pods = useResources<Pod>(coreResources.pods, { namespace })

  return (
    <ResourceDetailShell
      resource={istioResources.authorizationpolicies}
      resourceLabel="AuthorizationPolicy"
      name={name}
      namespace={namespace}
      data={query.data}
      isLoading={query.isLoading}
      error={query.error}
      onRefresh={() => query.refetch()}
      onDeleted={() =>
        navigate(resolveResourcePath(istioResources.authorizationpolicies))
      }
      tabs={[
        {
          value: 'overview',
          label: t('detail.tabOverview'),
          content: ({ resource }) => {
            const sel = resource.spec?.selector?.matchLabels
            const matchedPods = sel
              ? (pods.data ?? []).filter((p) =>
                  matchLabels(sel, p.metadata?.labels)
                )
              : (pods.data ?? [])
            const rules = summarizeAuthZPolicy(resource)

            return (
              <ResourceOverview
                resource={istioResources.authorizationpolicies}
                name={name}
                namespace={namespace}
                metadata={resource.metadata}
                relatedResources={null}
                fields={[
                  {
                    label: 'Action',
                    value: (
                      <Badge
                        variant="outline"
                        className={
                          resource.spec?.action === 'DENY'
                            ? styles.badgeRed
                            : styles.badgeGreen
                        }
                      >
                        <IconShieldCheck size={12} />
                        {resource.spec?.action ?? 'ALLOW'}
                      </Badge>
                    ),
                  },
                  {
                    label: t('detail.scope'),
                    value: sel
                      ? Object.entries(sel)
                          .map(([k, v]) => `${k}=${v}`)
                          .join(', ')
                      : `Namespace (${namespace})`,
                    mono: Boolean(sel),
                  },
                  {
                    label: t('detail.matchedPods'),
                    value: `${matchedPods.length} ${matchedPods.length === 1 ? 'pod' : 'pods'}`,
                  },
                ]}
              >
                <div className={styles.page} style={{ paddingBottom: 0 }}>
                  <Card className={styles.card}>
                    <div className={styles.cardHeader}>
                      <div className={styles.cardTitle}>
                        {t('detail.authzRules')} ({rules.length})
                      </div>
                    </div>
                    <div className={styles.cardBody}>
                      {rules.map((line, i) => (
                        <div key={i} className={styles.policyFlow}>
                          <span className={styles.mono}>{line}</span>
                        </div>
                      ))}
                    </div>
                  </Card>

                  {matchedPods.length > 0 && (
                    <Card className={styles.card}>
                      <div className={styles.cardHeader}>
                        <div className={styles.cardTitle}>
                          {t('detail.matchedPods')} ({matchedPods.length})
                        </div>
                      </div>
                      <div className={styles.cardBody}>
                        <div className={styles.actions}>
                          {matchedPods.slice(0, 12).map((p) => (
                            <Link
                              key={p.metadata?.name}
                              to={`/pods/${namespace}/${p.metadata?.name}`}
                              className={styles.link}
                            >
                              {p.metadata?.name}
                            </Link>
                          ))}
                        </div>
                      </div>
                    </Card>
                  )}
                </div>
              </ResourceOverview>
            )
          },
        },
        {
          value: 'yaml',
          label: 'YAML',
          content: ({ resource, onRefresh }) => (
            <ResourceYaml
              value={resource}
              onSave={async (next) => {
                await updateResource(
                  istioResources.authorizationpolicies,
                  name,
                  next,
                  { namespace }
                )
                await onRefresh()
              }}
            />
          ),
        },
        {
          value: 'events',
          label: t('detail.tabEvents'),
          content: (
            <ResourceEvents
              resource={istioResources.authorizationpolicies}
              name={name}
              namespace={namespace}
            />
          ),
        },
        {
          value: 'history',
          label: t('detail.tabHistory'),
          content: ({ resource }) => (
            <ResourceHistoryTable
              resource={istioResources.authorizationpolicies}
              name={name}
              namespace={namespace}
              currentResource={resource}
            />
          ),
        },
      ]}
    />
  )
}
