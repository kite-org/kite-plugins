import '@xyflow/react/dist/style.css'

import { useMemo, useState } from 'react'
import { usePageTitle } from '@kite-dev/plugin-sdk/hooks'
import { ResourceLink } from '@kite-dev/plugin-sdk/navigation'
import { Badge, Button, NamespaceSelector } from '@kite-dev/plugin-sdk/ui'
import { IconAlertTriangle, IconLock, IconRefresh } from '@tabler/icons-react'
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react'
import { Link } from 'react-router-dom'

import { useMeshData } from '../hooks/use-mesh-data'
import { useTranslation } from '../i18n'
import { useLiveTrafficEdges } from '../prometheus'
import {
  istioResources,
  normalizeHost,
  shortHost,
  type IstioResourceKey,
} from '../resources'
import styles from '../styles/istio.module.css'

type TopoMode = 'config' | 'live'

interface MeshNodeData extends Record<string, unknown> {
  kind: string
  title: string
  subtitle: string
  meta?: string
  accent: 'blue' | 'purple' | 'green' | 'red' | 'amber'
  isError?: boolean
  namespace?: string
  nativeService?: { namespace: string; name: string }
  istioRef?: { key: IstioResourceKey; namespace: string; name: string }
  details: Array<{ label: string; value: string }>
}

function MeshNode({ data, selected }: NodeProps<Node<MeshNodeData>>) {
  const accentClass =
    data.accent === 'blue' || data.accent === 'purple'
      ? styles.topoNodeBlue
      : data.accent === 'green'
        ? styles.topoNodeGreen
        : data.accent === 'red'
          ? styles.topoNodeRed
          : styles.topoNodeAmber

  return (
    <div
      className={`${styles.topoNode} ${accentClass} ${
        selected ? styles.topoNodeSelected : ''
      } ${data.isError ? styles.topoNodeError : ''}`}
    >
      <Handle type="target" position={Position.Left} />
      <div className={styles.topoNodeHead}>{data.kind}</div>
      <div className={styles.topoNodeBody}>
        <div className={styles.topoNodeTitle} title={data.title}>
          {data.title}
        </div>
        <div className={styles.muted}>{data.subtitle}</div>
        {data.meta && (
          <div
            className={styles.mono}
            style={{
              color: data.isError
                ? 'var(--destructive)'
                : 'var(--muted-foreground)',
            }}
          >
            {data.meta}
          </div>
        )}
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  )
}

const nodeTypes = { mesh: MeshNode }

export default function TrafficTopologyPage() {
  const { t } = useTranslation()
  usePageTitle(t('topology.title'))

  const [namespace, setNamespace] = useState('_all')
  const [mode, setMode] = useState<TopoMode>('config')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [onlyIssues, setOnlyIssues] = useState(false)

  const { snapshot, diagnostics, refetchAll } = useMeshData({ namespace })
  const live = useLiveTrafficEdges({
    namespace,
    enabled: mode === 'live',
  })

  const configGraph = useMemo(() => {
    const nodes: Node<MeshNodeData>[] = []
    const edges: Edge[] = []
    const seenNodes = new Map<string, Node<MeshNodeData>>()

    const addNode = (id: string, col: number, data: MeshNodeData) => {
      if (seenNodes.has(id)) return
      const colCount = [...seenNodes.values()].filter(
        (n) => Math.round(n.position.x / 350) === col
      ).length
      const node: Node<MeshNodeData> = {
        id,
        type: 'mesh',
        position: { x: col * 350 + 24, y: colCount * 148 + 24 },
        data,
      }
      seenNodes.set(id, node)
      nodes.push(node)
    }

    const drByHost = new Map(
      snapshot.destinationRules
        .filter((dr) => dr.spec?.host)
        .map((dr) => [normalizeHost(dr.spec!.host!, dr.metadata.namespace), dr])
    )

    const gwSet = new Set(
      snapshot.gateways.map(
        (g) => `${g.metadata.namespace ?? 'default'}/${g.metadata.name}`
      )
    )

    for (const vs of snapshot.virtualServices) {
      const ns = vs.metadata.namespace ?? 'default'
      const vsId = `vs:${ns}/${vs.metadata.name}`
      const vsDiags = diagnostics.filter(
        (d) =>
          d.resourceKey === 'virtualservices' &&
          d.namespace === ns &&
          d.resourceName === vs.metadata.name
      )
      if (onlyIssues && vsDiags.length === 0) continue

      const hosts = (vs.spec?.hosts ?? []).map(shortHost)
      const primaryHost = hosts[0] ?? vs.metadata.name
      const primarySvc = snapshot.services.find(
        (s) =>
          s.metadata?.namespace === ns &&
          (s.metadata?.name === primaryHost ||
            normalizeHost(s.metadata?.name ?? '', ns) ===
              normalizeHost(primaryHost, ns))
      )

      addNode(vsId, 1, {
        kind: primarySvc ? 'SERVICE + VS' : 'VIRTUALSERVICE',
        title: vs.metadata.name,
        subtitle: `${ns} · ${hosts.slice(0, 2).join(', ') || '*'}`,
        meta:
          vsDiags.length > 0
            ? `⚠ ${vsDiags.length} issue(s)`
            : `${vs.spec?.http?.length ?? 0} HTTP rule(s)`,
        accent: vsDiags.length > 0 ? 'amber' : 'purple',
        isError: vsDiags.some((d) => d.severity === 'error'),
        namespace: ns,
        nativeService: primarySvc?.metadata?.name
          ? { namespace: ns, name: primarySvc.metadata.name }
          : undefined,
        istioRef: {
          key: 'virtualservices',
          namespace: ns,
          name: vs.metadata.name,
        },
        details: [
          { label: 'Namespace', value: ns },
          { label: 'Hosts', value: hosts.join(', ') || '-' },
          {
            label: 'Gateways',
            value: (vs.spec?.gateways ?? ['mesh']).join(', '),
          },
          {
            label: 'Diagnostics',
            value:
              vsDiags.length > 0
                ? vsDiags.map((d) => `${d.code}: ${d.title}`).join('; ')
                : 'Healthy',
          },
        ],
      })

      // Gateway -> VirtualService edges
      for (const gwRef of vs.spec?.gateways ?? []) {
        if (gwRef === 'mesh') continue
        const normGw = gwRef.includes('/') ? gwRef : `${ns}/${gwRef}`
        const gwExists = gwSet.has(normGw)
        const gwId = `gw:${normGw}`
        const [gwNs, gwName] = normGw.split('/')
        addNode(gwId, 0, {
          kind: gwExists ? 'GATEWAY' : 'MISSING GATEWAY',
          title: gwName || gwRef,
          subtitle: gwNs || ns,
          meta: gwExists ? 'Ingress Gateway' : 'IST0102 · Not found',
          accent: gwExists ? 'blue' : 'red',
          isError: !gwExists,
          namespace: gwNs || ns,
          istioRef: gwExists
            ? { key: 'gateways', namespace: gwNs || ns, name: gwName || gwRef }
            : undefined,
          details: [
            { label: 'Reference', value: normGw },
            { label: 'Status', value: gwExists ? 'Active' : 'Missing' },
          ],
        })
        edges.push({
          id: `e:${gwId}->${vsId}`,
          type: 'smoothstep',
          source: gwId,
          target: vsId,
          animated: gwExists,
          style: {
            stroke: gwExists ? 'var(--primary)' : 'var(--destructive)',
            strokeWidth: 2,
            strokeDasharray: gwExists ? undefined : '5 4',
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: gwExists ? 'var(--primary)' : 'var(--destructive)',
          },
        })
      }

      // VirtualService -> Destination Subsets / Services
      const routes = (vs.spec?.http ?? []).flatMap((r) =>
        (r.route ?? []).map((dest) => ({
          dest,
          timeout: r.timeout,
          retries: r.retries?.attempts,
        }))
      )
      for (const [idx, item] of routes.entries()) {
        const host = item.dest.destination.host
        const normHost = normalizeHost(host, ns)
        const subset = item.dest.destination.subset
        const dr = drByHost.get(normHost)
        const subsetExists =
          !subset || Boolean(dr?.spec?.subsets?.some((s) => s.name === subset))
        const targetId = `dest:${normHost}:${subset ?? 'default'}`

        addNode(targetId, 2, {
          kind: subset
            ? subsetExists
              ? `SUBSET · ${subset}`
              : 'MISSING SUBSET'
            : 'SERVICE',
          title: subset
            ? `${shortHost(normHost)} (${subset})`
            : shortHost(normHost),
          subtitle: dr
            ? `DR: ${dr.metadata.name}`
            : subset
              ? 'No matching DestinationRule'
              : 'Direct Service target',
          meta: !subsetExists
            ? 'IST0101 · 503 No healthy upstream'
            : dr?.spec?.trafficPolicy?.tls?.mode
              ? `TLS: ${dr.spec.trafficPolicy.tls.mode}`
              : 'Mesh default',
          accent: !subsetExists ? 'red' : subset ? 'green' : 'blue',
          isError: !subsetExists,
          namespace: ns,
          istioRef: dr
            ? {
                key: 'destinationrules',
                namespace: dr.metadata.namespace ?? ns,
                name: dr.metadata.name,
              }
            : undefined,
          details: [
            { label: 'Target Host', value: shortHost(normHost) },
            { label: 'Subset', value: subset ?? 'default (all pods)' },
            {
              label: 'DestinationRule',
              value: dr ? `${dr.metadata.namespace}/${dr.metadata.name}` : '-',
            },
            {
              label: 'Weight',
              value:
                item.dest.weight !== undefined
                  ? `${item.dest.weight}%`
                  : '100%',
            },
          ],
        })

        const labelParts: string[] = []
        if (item.dest.weight !== undefined)
          labelParts.push(`${item.dest.weight}%`)
        if (item.timeout) labelParts.push(`t:${item.timeout}`)
        if (item.retries) labelParts.push(`r:${item.retries}`)
        if (!subsetExists) labelParts.push('503')

        edges.push({
          id: `e:${vsId}->${targetId}:${idx}`,
          type: 'smoothstep',
          source: vsId,
          target: targetId,
          label: labelParts.join(' · ') || undefined,
          labelStyle: {
            fontSize: 11,
            fontWeight: 600,
            fill: subsetExists ? 'var(--foreground)' : 'var(--destructive)',
          },
          labelBgStyle: {
            fill: 'var(--card)',
            stroke: 'var(--border)',
            strokeWidth: 1,
          },
          labelBgPadding: [6, 3],
          labelBgBorderRadius: 5,
          style: {
            stroke: subsetExists ? '#10b981' : 'var(--destructive)',
            strokeWidth: 2,
            strokeDasharray: subsetExists ? undefined : '5 4',
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: subsetExists ? '#10b981' : 'var(--destructive)',
          },
        })
      }
    }

    return { nodes, edges }
  }, [snapshot, diagnostics, onlyIssues])

  const liveGraph = useMemo(() => {
    const nodes: Node<MeshNodeData>[] = []
    const edges: Edge[] = []
    const seen = new Map<string, Node<MeshNodeData>>()

    const addWorkload = (
      id: string,
      col: number,
      name: string,
      ns: string,
      meta: string,
      isError: boolean
    ) => {
      if (seen.has(id)) return
      const colCount = [...seen.values()].filter(
        (n) => Math.round(n.position.x / 310) === col
      ).length
      const node: Node<MeshNodeData> = {
        id,
        type: 'mesh',
        position: { x: col * 310 + 24, y: colCount * 116 + 24 },
        data: {
          kind: col === 0 ? 'SOURCE WORKLOAD' : 'DESTINATION',
          title: name,
          subtitle: ns,
          meta,
          accent: isError ? 'red' : col === 0 ? 'blue' : 'green',
          isError,
          namespace: ns,
          nativeService:
            col === 1 && ns !== 'unknown' ? { namespace: ns, name } : undefined,
          details: [
            { label: 'Workload', value: name },
            { label: 'Namespace', value: ns },
            { label: 'Observed', value: meta },
          ],
        },
      }
      seen.set(id, node)
      nodes.push(node)
    }

    const filteredEdges = onlyIssues
      ? live.edges.filter((e) => e.errorRate >= 1)
      : live.edges

    // Aggregate per (source workload -> destination service) so edge & node RPS match
    const aggregated = new Map<
      string,
      {
        sourceWorkload: string
        sourceNamespace: string
        destService: string
        destNamespace: string
        rps: number
        errorRps: number
        mtls: boolean
      }
    >()
    for (const edge of filteredEdges) {
      const key = `${edge.sourceNamespace}/${edge.sourceWorkload}->${edge.destNamespace}/${edge.destService}`
      const cur = aggregated.get(key)
      if (cur) {
        cur.rps += edge.rps
        cur.errorRps += edge.errorRps
        cur.mtls = cur.mtls || edge.mtls
      } else {
        aggregated.set(key, {
          sourceWorkload: edge.sourceWorkload,
          sourceNamespace: edge.sourceNamespace,
          destService: edge.destService,
          destNamespace: edge.destNamespace,
          rps: edge.rps,
          errorRps: edge.errorRps,
          mtls: edge.mtls,
        })
      }
    }

    for (const edge of aggregated.values()) {
      const errorRate = edge.rps > 0 ? (edge.errorRps / edge.rps) * 100 : 0
      const srcId = `src:${edge.sourceNamespace}/${edge.sourceWorkload}`
      const dstId = `dst:${edge.destNamespace}/${edge.destService}`
      const isErr = errorRate >= 1

      addWorkload(
        srcId,
        0,
        edge.sourceWorkload,
        edge.sourceNamespace,
        `${edge.rps.toFixed(1)} rps out`,
        false
      )
      addWorkload(
        dstId,
        1,
        edge.destService,
        edge.destNamespace,
        `${edge.rps.toFixed(1)} rps · ${errorRate.toFixed(1)}% 5xx`,
        isErr
      )

      edges.push({
        id: `live:${srcId}->${dstId}`,
        type: 'smoothstep',
        source: srcId,
        target: dstId,
        animated: !isErr,
        label: `${edge.mtls ? '🔒 ' : ''}${edge.rps.toFixed(1)} rps${
          isErr ? ` · ${errorRate.toFixed(1)}% 5xx` : ''
        }`,
        labelStyle: {
          fontSize: 11,
          fontWeight: 600,
          fill: 'var(--foreground)',
        },
        labelBgStyle: {
          fill: 'var(--card)',
          stroke: 'var(--border)',
          strokeWidth: 1,
        },
        labelBgPadding: [6, 3],
        labelBgBorderRadius: 5,
        style: {
          stroke: isErr ? 'var(--destructive)' : '#10b981',
          strokeWidth: 2,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: isErr ? 'var(--destructive)' : '#10b981',
        },
      })
    }

    return { nodes, edges }
  }, [live.edges, onlyIssues])

  const activeGraph = mode === 'live' ? liveGraph : configGraph
  const selectedNode =
    activeGraph.nodes.find((n) => n.id === selectedId) ?? activeGraph.nodes[0]

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <div className={styles.pageTitle}>{t('topology.title')}</div>
        <div className={styles.actions}>
          <div className={styles.segControl}>
            <button
              type="button"
              className={`${styles.segBtn} ${
                mode === 'config' ? styles.segBtnActive : ''
              }`}
              onClick={() => setMode('config')}
            >
              {t('topology.configMode')}
            </button>
            <button
              type="button"
              className={`${styles.segBtn} ${
                mode === 'live' ? styles.segBtnActive : ''
              }`}
              onClick={() => setMode('live')}
              disabled={!live.prometheusEnabled}
              title={
                live.prometheusEnabled
                  ? undefined
                  : t('topology.prometheusRequired')
              }
            >
              {t('topology.liveMode')}
            </button>
          </div>
          <NamespaceSelector
            value={namespace}
            onChange={setNamespace}
            showAll
          />
          <Button
            variant={onlyIssues ? 'default' : 'outline'}
            size="sm"
            onClick={() => setOnlyIssues((v) => !v)}
          >
            <IconAlertTriangle size={14} />
            {t('topology.onlyIssues')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void refetchAll()
              if (mode === 'live') void live.refetch()
            }}
          >
            <IconRefresh size={14} />
          </Button>
        </div>
      </div>

      <div className={styles.topoShell}>
        <div className={styles.topoCanvas}>
          {activeGraph.nodes.length === 0 ? (
            <div className={styles.empty} style={{ height: '100%' }}>
              <div>
                {mode === 'live'
                  ? t('topology.noLiveTraffic')
                  : t('topology.noConfigFlow')}
              </div>
              {mode === 'config' && (
                <div className={styles.muted}>
                  {t('topology.noConfigFlowHint')}
                </div>
              )}
            </div>
          ) : (
            <ReactFlow
              nodes={activeGraph.nodes}
              edges={activeGraph.edges}
              nodeTypes={nodeTypes}
              fitView
              onNodeClick={(_, node) => setSelectedId(node.id)}
              proOptions={{ hideAttribution: true }}
            >
              <Background gap={18} size={1} />
              <Controls />
            </ReactFlow>
          )}
        </div>

        <aside className={styles.topoInspector}>
          {selectedNode ? (
            <>
              <div className={styles.cardHeader}>
                <div>
                  <Badge
                    variant="outline"
                    className={
                      selectedNode.data.isError
                        ? styles.badgeRed
                        : styles.badgeBlue
                    }
                  >
                    {selectedNode.data.kind}
                  </Badge>
                  <div
                    className={styles.cardTitle}
                    style={{ marginTop: 8, wordBreak: 'break-word' }}
                  >
                    {selectedNode.data.title}
                  </div>
                  <div className={styles.cardSub}>
                    {selectedNode.data.subtitle}
                  </div>
                </div>
              </div>
              <div className={styles.cardBody}>
                {selectedNode.data.details.map((row) => (
                  <div key={row.label} className={styles.kvRow}>
                    <span className={styles.kvKey}>{row.label}</span>
                    <span className={styles.kvVal}>{row.value}</span>
                  </div>
                ))}

                <div
                  style={{
                    borderTop: '1px solid var(--border)',
                    paddingTop: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  {selectedNode.data.nativeService && (
                    <Button size="sm" asChild>
                      <Link
                        to={`/services/${selectedNode.data.nativeService.namespace}/${selectedNode.data.nativeService.name}`}
                      >
                        {t('topology.openService')}
                      </Link>
                    </Button>
                  )}
                  {selectedNode.data.istioRef && (
                    <Button variant="outline" size="sm" asChild>
                      <ResourceLink
                        resource={
                          istioResources[selectedNode.data.istioRef.key]
                        }
                        namespace={selectedNode.data.istioRef.namespace}
                        name={selectedNode.data.istioRef.name}
                      >
                        {t('topology.openIstioResource')}
                      </ResourceLink>
                    </Button>
                  )}
                </div>

                {live.prometheusEnabled && (
                  <div
                    className={styles.muted}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                      marginTop: 8,
                    }}
                  >
                    <IconLock size={13} />
                    {t('topology.prometheusConnected')}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className={styles.empty}>{t('topology.selectNodeHint')}</div>
          )}
        </aside>
      </div>
    </div>
  )
}
