import { memo, useMemo, useState } from 'react'
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@kite-dev/plugin-sdk/ui'
import { Link } from 'react-router-dom'

import {
  AccessNotice,
  ChartCard,
  TimeSeriesChart,
  UsageBar,
  type SeriesConfig,
} from '../components/charts'
import { sortRows, SortTh, useSortState } from '../components/sortable-table'
import {
  formatBytes,
  formatBytesPerSec,
  formatInteger,
  formatPercent,
  formatRate,
} from '../format'
import { useTranslation } from '../i18n'
import {
  classifyPrometheusError,
  EXCLUDED_FS_TYPES,
  EXCLUDED_PSEUDO_FS_TYPES,
  getDurationMeta,
  latestValue,
  mergeMatrixSeries,
  nodeJoinClause,
  nodeNameJoinClause,
  parseMatrixSeries,
  parseVectorRows,
  PHYSICAL_DISK_DEVICES,
  usePromInstant,
  usePromRange,
  VIRTUAL_NET_DEVICES,
  type DurationKey,
} from '../prometheus'
import styles from '../styles.module.css'

const formatPercentInt = (v: number) => `${Math.round(v)}%`
const formatIops = (v: number) => formatRate(v, ' IOPS')
const formatPlainRate = (v: number) => formatRate(v, '')
const formatPerSec = (v: number) => formatRate(v, '/s')

const CPU_MODE_SERIES: SeriesConfig[] = [
  { key: 'user', label: 'User', color: 'hsl(217, 78%, 52%)' },
  { key: 'system', label: 'System', color: 'hsl(262, 70%, 55%)' },
  { key: 'iowait', label: 'IO Wait', color: 'hsl(38, 92%, 50%)' },
  { key: 'steal', label: 'Steal', color: 'hsl(0, 72%, 51%)' },
]

interface NodesTabProps {
  duration: DurationKey
  refreshMs: number
  selectedNode: string
  onSelectNode: (node: string) => void
}

interface NodeCardProps {
  join: string
  duration: DurationKey
  refreshMs: number
}

interface NodeEntry {
  nodename: string
  k8sNode: string | null
}

interface NodeRow {
  nodename: string
  displayName: string
  k8sNode: string | null
  cpu: number | null
  mem: number | null
  disk: number | null
  load1: number | null
  pods: number | null
}

type NodeSortKey = 'name' | 'cpu' | 'mem' | 'disk' | 'load1' | 'pods'

const NODE_SORT_GETTERS: Record<
  NodeSortKey,
  (r: NodeRow) => string | number | null
> = {
  name: (r) => r.displayName,
  cpu: (r) => r.cpu,
  mem: (r) => r.mem,
  disk: (r) => r.disk,
  load1: (r) => r.load1,
  pods: (r) => r.pods,
}

function extractHost(instance: string): string {
  if (instance.startsWith('[')) {
    const end = instance.indexOf(']')
    return end > 1 ? instance.slice(1, end) : instance
  }
  const colon = instance.lastIndexOf(':')
  return colon > 0 ? instance.slice(0, colon) : instance
}

const NodesOverviewCard = memo(function NodesOverviewCard({
  refreshMs,
  nodes,
  activeNode,
  onSelectNode,
}: {
  refreshMs: number
  nodes: NodeEntry[]
  activeNode: string
  onSelectNode: (nodeName: string) => void
}) {
  const { t } = useTranslation()
  const nodeSort = useSortState<NodeSortKey>('name', 'asc')
  const queryOpts = {
    enabled: nodes.length > 0,
    refreshInterval: refreshMs || undefined,
  }
  const nodeJoin = nodeNameJoinClause()

  const nodeCpu = usePromInstant(
    `(1 - avg by (nodename) (max by (instance, cpu) (rate(node_cpu_seconds_total{mode="idle"}[5m]))${nodeJoin})) * 100`,
    queryOpts
  )
  const nodeMem = usePromInstant(
    `(1 - sum by (nodename) (max by (instance) (node_memory_MemAvailable_bytes)${nodeJoin}) / clamp_min(sum by (nodename) (max by (instance) (node_memory_MemTotal_bytes)${nodeJoin}), 1)) * 100`,
    queryOpts
  )
  const nodeDiskMax = usePromInstant(
    `max by (nodename) ((1 - (node_filesystem_avail_bytes{fstype!="",fstype!~"${EXCLUDED_FS_TYPES}"} and (node_filesystem_readonly == 0)) / clamp_min(node_filesystem_size_bytes{fstype!="",fstype!~"${EXCLUDED_FS_TYPES}"}, 1))${nodeJoin}) * 100`,
    queryOpts
  )
  const nodeLoad1 = usePromInstant(
    `avg by (nodename) (node_load1${nodeJoin})`,
    queryOpts
  )
  const nodePods = usePromInstant(
    `count by (node) (max by (namespace, pod, node) (kube_pod_info{node!=""}) and on (namespace, pod) (max by (namespace, pod) (kube_pod_status_phase{phase="Running"}) == 1))`,
    queryOpts
  )

  const nodeRows = useMemo(() => {
    const map = new Map<string, NodeRow>()
    const byK8sNode = new Map<string, NodeRow>()
    for (const entry of nodes) {
      const row: NodeRow = {
        nodename: entry.nodename,
        displayName: entry.k8sNode ?? entry.nodename,
        k8sNode: entry.k8sNode,
        cpu: null,
        mem: null,
        disk: null,
        load1: null,
        pods: null,
      }
      map.set(entry.nodename, row)
      if (entry.k8sNode) byK8sNode.set(entry.k8sNode, row)
    }
    for (const r of parseVectorRows(nodeCpu.data)) {
      const row = r.metric.nodename ? map.get(r.metric.nodename) : undefined
      if (row) row.cpu = r.value
    }
    for (const r of parseVectorRows(nodeMem.data)) {
      const row = r.metric.nodename ? map.get(r.metric.nodename) : undefined
      if (row) row.mem = r.value
    }
    for (const r of parseVectorRows(nodeDiskMax.data)) {
      const row = r.metric.nodename ? map.get(r.metric.nodename) : undefined
      if (row) row.disk = r.value
    }
    for (const r of parseVectorRows(nodeLoad1.data)) {
      const row = r.metric.nodename ? map.get(r.metric.nodename) : undefined
      if (row) row.load1 = r.value
    }
    for (const r of parseVectorRows(nodePods.data)) {
      const k8sName = r.metric.node
      if (!k8sName) continue
      const row = byK8sNode.get(k8sName) ?? map.get(k8sName)
      if (row) row.pods = r.value
    }
    return sortRows(Array.from(map.values()), nodeSort.sort, NODE_SORT_GETTERS)
  }, [
    nodes,
    nodeCpu.data,
    nodeMem.data,
    nodeDiskMax.data,
    nodeLoad1.data,
    nodePods.data,
    nodeSort.sort,
  ])

  const loadError = nodeCpu.error || nodeMem.error

  return (
    <Card>
      <CardHeader>
        <CardTitle className={styles.chartTitle}>
          {t('nodes.overview')}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {nodeRows.length === 0 ? (
          <div className={styles.emptyTable}>
            {loadError ? loadError.message : t('common.noData')}
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <SortTh
                    label={t('common.node')}
                    sortKey="name"
                    sort={nodeSort.sort}
                    onToggle={nodeSort.toggle}
                    defaultDir="asc"
                  />
                  <SortTh
                    label="CPU"
                    sortKey="cpu"
                    sort={nodeSort.sort}
                    onToggle={nodeSort.toggle}
                  />
                  <SortTh
                    label={t('common.memory')}
                    sortKey="mem"
                    sort={nodeSort.sort}
                    onToggle={nodeSort.toggle}
                  />
                  <SortTh
                    label={t('nodes.maxDisk')}
                    sortKey="disk"
                    sort={nodeSort.sort}
                    onToggle={nodeSort.toggle}
                  />
                  <SortTh
                    label="Load 1m"
                    sortKey="load1"
                    sort={nodeSort.sort}
                    onToggle={nodeSort.toggle}
                    align="right"
                  />
                  <SortTh
                    label="Pods"
                    sortKey="pods"
                    sort={nodeSort.sort}
                    onToggle={nodeSort.toggle}
                    align="right"
                  />
                  <th />
                </tr>
              </thead>
              <tbody>
                {nodeRows.map((n) => {
                  const isActive = n.nodename === activeNode
                  return (
                    <tr
                      key={n.nodename}
                      className={`${styles.rowClickable} ${isActive ? styles.rowSelected : ''}`}
                      onClick={() => onSelectNode(n.nodename)}
                    >
                      <td className={isActive ? styles.nodeNameActive : ''}>
                        {n.displayName}
                      </td>
                      <td>
                        <UsageBar percent={n.cpu} />
                      </td>
                      <td>
                        <UsageBar percent={n.mem} />
                      </td>
                      <td>
                        <UsageBar percent={n.disk} />
                      </td>
                      <td className={styles.alignRight}>
                        {n.load1 !== null ? n.load1.toFixed(2) : '-'}
                      </td>
                      <td className={styles.alignRight}>
                        {n.pods !== null ? formatInteger(n.pods) : '-'}
                      </td>
                      <td className={styles.alignRight}>
                        {n.k8sNode ? (
                          <Link
                            to={`/nodes/${encodeURIComponent(n.k8sNode)}`}
                            className={styles.link}
                            onClick={(e) => e.stopPropagation()}
                          >
                            {t('nodes.openDetail')}
                          </Link>
                        ) : null}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  )
})

interface MountRow {
  device: string
  mountpoint: string
  fstype: string
  size: number
  avail: number | null
  used: number | null
  pct: number | null
}

type MountSortKey =
  'mountpoint' | 'device' | 'fstype' | 'used' | 'avail' | 'size' | 'pct'

const MOUNT_SORT_GETTERS: Record<
  MountSortKey,
  (r: MountRow) => string | number | null
> = {
  mountpoint: (r) => r.mountpoint,
  device: (r) => r.device,
  fstype: (r) => r.fstype,
  used: (r) => r.used,
  avail: (r) => r.avail,
  size: (r) => r.size,
  pct: (r) => r.pct,
}

const NodeCpuModesCard = memo(function NodeCpuModesCard({
  join,
  duration,
  refreshMs,
}: NodeCardProps) {
  const { t } = useTranslation()
  const win = getDurationMeta(duration)
  const cpuModes = usePromRange(
    `avg by (mode) (max by (instance, cpu, mode) (rate(node_cpu_seconds_total{mode=~"user|system|iowait|steal"}[${win.rateWindow}]))${join}) * 100`,
    duration,
    { enabled: Boolean(join), refreshInterval: refreshMs || undefined }
  )

  const data = useMemo(() => {
    const byMode: Record<string, { ts: number; value: number }[]> = {}
    for (const s of parseMatrixSeries(cpuModes.data)) {
      if (s.metric.mode) byMode[s.metric.mode] = s.points
    }
    return mergeMatrixSeries(byMode)
  }, [cpuModes.data])

  return (
    <ChartCard
      title={t('nodes.cpuModes')}
      isLoading={cpuModes.isPending}
      error={cpuModes.error}
      isEmpty={data.length === 0}
    >
      <TimeSeriesChart
        data={data}
        multiDay={win.multiDay}
        variant="stacked-area"
        valueFormatter={formatPercent}
        yAxisFormatter={formatPercentInt}
        series={CPU_MODE_SERIES}
      />
    </ChartCard>
  )
})

const NodeMemoryCard = memo(function NodeMemoryCard({
  join,
  duration,
  refreshMs,
}: NodeCardProps) {
  const { t } = useTranslation()
  const win = getDurationMeta(duration)
  const opts = {
    enabled: Boolean(join),
    refreshInterval: refreshMs || undefined,
  }

  const memUsed = usePromRange(
    `sum((max by (instance) (node_memory_MemTotal_bytes) - max by (instance) (node_memory_MemAvailable_bytes))${join})`,
    duration,
    opts
  )
  const memCached = usePromRange(
    `sum(max by (instance) (node_memory_Cached_bytes)${join})`,
    duration,
    opts
  )
  const memBuffers = usePromRange(
    `sum(max by (instance) (node_memory_Buffers_bytes)${join})`,
    duration,
    opts
  )
  const memAvailable = usePromRange(
    `sum(max by (instance) (node_memory_MemAvailable_bytes)${join})`,
    duration,
    opts
  )

  const usedPts = useMemo(
    () => parseMatrixSeries(memUsed.data)[0]?.points,
    [memUsed.data]
  )
  const availPts = useMemo(
    () => parseMatrixSeries(memAvailable.data)[0]?.points,
    [memAvailable.data]
  )
  const data = useMemo(
    () =>
      mergeMatrixSeries({
        used: usedPts,
        cached: parseMatrixSeries(memCached.data)[0]?.points,
        buffers: parseMatrixSeries(memBuffers.data)[0]?.points,
        available: availPts,
      }),
    [usedPts, memCached.data, memBuffers.data, availPts]
  )
  const series = useMemo<SeriesConfig[]>(
    () => [
      { key: 'used', label: t('common.used'), color: 'hsl(217, 78%, 52%)' },
      {
        key: 'cached',
        label: 'Cached',
        color: 'hsl(38, 92%, 50%)',
        dashed: true,
      },
      {
        key: 'buffers',
        label: 'Buffers',
        color: 'hsl(262, 70%, 55%)',
        dashed: true,
      },
      {
        key: 'available',
        label: t('common.available'),
        color: 'hsl(142, 65%, 45%)',
      },
    ],
    [t]
  )

  const curUsed = latestValue(usedPts)
  const curAvail = latestValue(availPts)

  return (
    <ChartCard
      title={t('nodes.memoryBreakdown')}
      isLoading={memUsed.isPending && memAvailable.isPending}
      error={data.length === 0 ? memUsed.error || memAvailable.error : null}
      isEmpty={data.length === 0}
      stats={
        <>
          {curUsed !== null && (
            <span>
              {t('common.used')}: <strong>{formatBytes(curUsed)}</strong>
            </span>
          )}
          {curAvail !== null && (
            <span>
              {t('common.available')}: <strong>{formatBytes(curAvail)}</strong>
            </span>
          )}
        </>
      }
    >
      <TimeSeriesChart
        data={data}
        multiDay={win.multiDay}
        variant="line"
        valueFormatter={formatBytes}
        series={series}
      />
    </ChartCard>
  )
})

const NodeDiskThroughputCard = memo(function NodeDiskThroughputCard({
  join,
  duration,
  refreshMs,
}: NodeCardProps) {
  const { t } = useTranslation()
  const win = getDurationMeta(duration)
  const opts = {
    enabled: Boolean(join),
    refreshInterval: refreshMs || undefined,
  }

  const readQ = usePromRange(
    `sum(rate(node_disk_read_bytes_total{device=~"${PHYSICAL_DISK_DEVICES}"}[${win.rateWindow}])${join})`,
    duration,
    opts
  )
  const writeQ = usePromRange(
    `sum(rate(node_disk_written_bytes_total{device=~"${PHYSICAL_DISK_DEVICES}"}[${win.rateWindow}])${join})`,
    duration,
    opts
  )

  const data = useMemo(
    () =>
      mergeMatrixSeries({
        read: parseMatrixSeries(readQ.data)[0]?.points,
        write: parseMatrixSeries(writeQ.data)[0]?.points,
      }),
    [readQ.data, writeQ.data]
  )
  const series = useMemo<SeriesConfig[]>(
    () => [
      { key: 'read', label: t('common.read'), color: 'hsl(160, 68%, 42%)' },
      { key: 'write', label: t('common.write'), color: 'hsl(262, 70%, 55%)' },
    ],
    [t]
  )

  return (
    <ChartCard
      title={t('nodes.diskThroughput')}
      isLoading={readQ.isPending && writeQ.isPending}
      error={data.length === 0 ? readQ.error || writeQ.error : null}
      isEmpty={data.length === 0}
    >
      <TimeSeriesChart
        data={data}
        multiDay={win.multiDay}
        valueFormatter={formatBytesPerSec}
        series={series}
      />
    </ChartCard>
  )
})

const NodeDiskIopsCard = memo(function NodeDiskIopsCard({
  join,
  duration,
  refreshMs,
}: NodeCardProps) {
  const { t } = useTranslation()
  const win = getDurationMeta(duration)
  const opts = {
    enabled: Boolean(join),
    refreshInterval: refreshMs || undefined,
  }

  const readOps = usePromRange(
    `sum(rate(node_disk_reads_completed_total{device=~"${PHYSICAL_DISK_DEVICES}"}[${win.rateWindow}])${join})`,
    duration,
    opts
  )
  const writeOps = usePromRange(
    `sum(rate(node_disk_writes_completed_total{device=~"${PHYSICAL_DISK_DEVICES}"}[${win.rateWindow}])${join})`,
    duration,
    opts
  )

  const data = useMemo(
    () =>
      mergeMatrixSeries({
        readOps: parseMatrixSeries(readOps.data)[0]?.points,
        writeOps: parseMatrixSeries(writeOps.data)[0]?.points,
      }),
    [readOps.data, writeOps.data]
  )
  const series = useMemo<SeriesConfig[]>(
    () => [
      {
        key: 'readOps',
        label: t('nodes.readIops'),
        color: 'hsl(160, 68%, 42%)',
      },
      {
        key: 'writeOps',
        label: t('nodes.writeIops'),
        color: 'hsl(25, 90%, 52%)',
      },
    ],
    [t]
  )

  return (
    <ChartCard
      title={t('nodes.diskIops')}
      isLoading={readOps.isPending && writeOps.isPending}
      error={data.length === 0 ? readOps.error || writeOps.error : null}
      isEmpty={data.length === 0}
    >
      <TimeSeriesChart
        data={data}
        multiDay={win.multiDay}
        variant="line"
        valueFormatter={formatIops}
        yAxisFormatter={formatPlainRate}
        series={series}
      />
    </ChartCard>
  )
})

const NodeNetworkTrafficCard = memo(function NodeNetworkTrafficCard({
  join,
  duration,
  refreshMs,
}: NodeCardProps) {
  const { t } = useTranslation()
  const win = getDurationMeta(duration)
  const opts = {
    enabled: Boolean(join),
    refreshInterval: refreshMs || undefined,
  }

  const rxQ = usePromRange(
    `sum(rate(node_network_receive_bytes_total{device!~"${VIRTUAL_NET_DEVICES}"}[${win.rateWindow}])${join})`,
    duration,
    opts
  )
  const txQ = usePromRange(
    `sum(rate(node_network_transmit_bytes_total{device!~"${VIRTUAL_NET_DEVICES}"}[${win.rateWindow}])${join})`,
    duration,
    opts
  )

  const data = useMemo(
    () =>
      mergeMatrixSeries({
        rx: parseMatrixSeries(rxQ.data)[0]?.points,
        tx: parseMatrixSeries(txQ.data)[0]?.points,
      }),
    [rxQ.data, txQ.data]
  )
  const series = useMemo<SeriesConfig[]>(
    () => [
      { key: 'rx', label: t('common.receive'), color: 'hsl(142, 65%, 45%)' },
      { key: 'tx', label: t('common.transmit'), color: 'hsl(217, 78%, 52%)' },
    ],
    [t]
  )

  return (
    <ChartCard
      title={t('nodes.networkTraffic')}
      isLoading={rxQ.isPending && txQ.isPending}
      error={data.length === 0 ? rxQ.error || txQ.error : null}
      isEmpty={data.length === 0}
    >
      <TimeSeriesChart
        data={data}
        multiDay={win.multiDay}
        valueFormatter={formatBytesPerSec}
        series={series}
      />
    </ChartCard>
  )
})

const NodeNetworkErrorsCard = memo(function NodeNetworkErrorsCard({
  join,
  duration,
  refreshMs,
}: NodeCardProps) {
  const { t } = useTranslation()
  const win = getDurationMeta(duration)
  const opts = {
    enabled: Boolean(join),
    refreshInterval: refreshMs || undefined,
  }

  const dropsQ = usePromRange(
    `sum(rate(node_network_receive_drop_total{device!~"${VIRTUAL_NET_DEVICES}"}[${win.rateWindow}])${join}) + sum(rate(node_network_transmit_drop_total{device!~"${VIRTUAL_NET_DEVICES}"}[${win.rateWindow}])${join})`,
    duration,
    opts
  )
  const errorsQ = usePromRange(
    `sum(rate(node_network_receive_errs_total{device!~"${VIRTUAL_NET_DEVICES}"}[${win.rateWindow}])${join}) + sum(rate(node_network_transmit_errs_total{device!~"${VIRTUAL_NET_DEVICES}"}[${win.rateWindow}])${join})`,
    duration,
    opts
  )

  const data = useMemo(
    () =>
      mergeMatrixSeries({
        drops: parseMatrixSeries(dropsQ.data)[0]?.points,
        errors: parseMatrixSeries(errorsQ.data)[0]?.points,
      }),
    [dropsQ.data, errorsQ.data]
  )
  const series = useMemo<SeriesConfig[]>(
    () => [
      { key: 'drops', label: t('nodes.drops'), color: 'hsl(38, 92%, 50%)' },
      { key: 'errors', label: t('nodes.errors'), color: 'hsl(0, 72%, 51%)' },
    ],
    [t]
  )

  return (
    <ChartCard
      title={t('nodes.networkDropsErrors')}
      isLoading={dropsQ.isPending && errorsQ.isPending}
      error={data.length === 0 ? dropsQ.error || errorsQ.error : null}
      isEmpty={data.length === 0}
    >
      <TimeSeriesChart
        data={data}
        multiDay={win.multiDay}
        variant="line"
        valueFormatter={formatPerSec}
        series={series}
      />
    </ChartCard>
  )
})

const NodeFilesystemsCard = memo(function NodeFilesystemsCard({
  join,
  refreshMs,
}: {
  join: string
  refreshMs: number
}) {
  const { t } = useTranslation()
  const [showRemoteFs, setShowRemoteFs] = useState(false)
  const fsSort = useSortState<MountSortKey>('pct', 'desc')

  const fsExclude = showRemoteFs ? EXCLUDED_PSEUDO_FS_TYPES : EXCLUDED_FS_TYPES
  const opts = {
    enabled: Boolean(join),
    refreshInterval: refreshMs || undefined,
  }
  const fsSize = usePromInstant(
    `(node_filesystem_size_bytes{fstype!="",fstype!~"${fsExclude}"} and (node_filesystem_readonly == 0))${join}`,
    opts
  )
  const fsAvail = usePromInstant(
    `(node_filesystem_avail_bytes{fstype!="",fstype!~"${fsExclude}"} and (node_filesystem_readonly == 0))${join}`,
    opts
  )

  const mountRows = useMemo(() => {
    const map = new Map<
      string,
      {
        device: string
        mountpoint: string
        fstype: string
        size: number
        avail: number | null
      }
    >()
    for (const r of parseVectorRows(fsSize.data)) {
      const key = `${r.metric.device}|${r.metric.mountpoint}`
      map.set(key, {
        device: r.metric.device || '-',
        mountpoint: r.metric.mountpoint || '-',
        fstype: r.metric.fstype || '-',
        size: r.value,
        avail: null,
      })
    }
    for (const r of parseVectorRows(fsAvail.data)) {
      const key = `${r.metric.device}|${r.metric.mountpoint}`
      const row = map.get(key)
      if (row) row.avail = r.value
    }
    const rows: MountRow[] = Array.from(map.values())
      .filter((r) => r.size > 0)
      .map((r) => {
        const used = r.avail !== null ? Math.max(0, r.size - r.avail) : null
        const pct = used !== null ? (used / r.size) * 100 : null
        return { ...r, used, pct }
      })
    return sortRows(rows, fsSort.sort, MOUNT_SORT_GETTERS)
  }, [fsSize.data, fsAvail.data, fsSort.sort])

  const fsError = fsSize.error || fsAvail.error

  return (
    <Card>
      <CardHeader>
        <div className={styles.chartHeader}>
          <CardTitle className={styles.chartTitle}>
            {t('nodes.filesystems')}
          </CardTitle>
          <label className={styles.toggleLabel}>
            <input
              type="checkbox"
              checked={showRemoteFs}
              onChange={(e) => setShowRemoteFs(e.target.checked)}
            />
            {t('nodes.showRemoteFs')}
          </label>
        </div>
      </CardHeader>
      <CardContent>
        {fsSize.isPending && mountRows.length === 0 ? (
          <div className={styles.chartSkeleton} />
        ) : mountRows.length === 0 ? (
          <div className={styles.emptyTable}>
            {fsError ? fsError.message : t('common.noData')}
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <SortTh
                    label={t('nodes.mountpoint')}
                    sortKey="mountpoint"
                    sort={fsSort.sort}
                    onToggle={fsSort.toggle}
                    defaultDir="asc"
                  />
                  <SortTh
                    label={t('nodes.device')}
                    sortKey="device"
                    sort={fsSort.sort}
                    onToggle={fsSort.toggle}
                    defaultDir="asc"
                  />
                  <SortTh
                    label={t('nodes.fstype')}
                    sortKey="fstype"
                    sort={fsSort.sort}
                    onToggle={fsSort.toggle}
                    defaultDir="asc"
                  />
                  <SortTh
                    label={t('common.used')}
                    sortKey="used"
                    sort={fsSort.sort}
                    onToggle={fsSort.toggle}
                    align="right"
                  />
                  <SortTh
                    label={t('common.available')}
                    sortKey="avail"
                    sort={fsSort.sort}
                    onToggle={fsSort.toggle}
                    align="right"
                  />
                  <SortTh
                    label={t('common.total')}
                    sortKey="size"
                    sort={fsSort.sort}
                    onToggle={fsSort.toggle}
                    align="right"
                  />
                  <SortTh
                    label={t('common.usage')}
                    sortKey="pct"
                    sort={fsSort.sort}
                    onToggle={fsSort.toggle}
                  />
                </tr>
              </thead>
              <tbody>
                {mountRows.map((m) => (
                  <tr key={`${m.device}:${m.mountpoint}`}>
                    <td className={styles.mono}>{m.mountpoint}</td>
                    <td className={styles.mono}>{m.device}</td>
                    <td>
                      <Badge variant="secondary">{m.fstype}</Badge>
                    </td>
                    <td className={styles.alignRight}>
                      {m.used !== null ? formatBytes(m.used) : '-'}
                    </td>
                    <td className={styles.alignRight}>
                      {m.avail !== null ? formatBytes(m.avail) : '-'}
                    </td>
                    <td className={styles.alignRight}>{formatBytes(m.size)}</td>
                    <td>
                      <UsageBar percent={m.pct} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  )
})

export const NodesTab = memo(function NodesTab({
  duration,
  refreshMs,
  selectedNode,
  onSelectNode,
}: NodesTabProps) {
  const { t } = useTranslation()
  const queryOpts = { refreshInterval: refreshMs || undefined }

  const nodeListQuery = usePromInstant(
    `max by (nodename, instance) (node_uname_info)`,
    queryOpts
  )
  const k8sNodeInfoQuery = usePromInstant(
    `max by (node, internal_ip) (kube_node_info)`,
    queryOpts
  )

  const nodes = useMemo<NodeEntry[]>(() => {
    const k8sNodes = new Set<string>()
    const ipToK8sNode = new Map<string, string>()
    for (const r of parseVectorRows(k8sNodeInfoQuery.data)) {
      const node = r.metric.node
      if (!node) continue
      k8sNodes.add(node)
      if (r.metric.internal_ip) ipToK8sNode.set(r.metric.internal_ip, node)
    }

    const byName = new Map<string, NodeEntry>()
    for (const r of parseVectorRows(nodeListQuery.data)) {
      const nodename = r.metric.nodename
      if (!nodename || byName.has(nodename)) continue
      const host = r.metric.instance ? extractHost(r.metric.instance) : ''
      let k8sNode: string | null = null
      if (k8sNodes.has(nodename)) {
        k8sNode = nodename
      } else if (host && ipToK8sNode.has(host)) {
        k8sNode = ipToK8sNode.get(host) ?? null
      } else if (k8sNodes.size === 0) {
        k8sNode = nodename
      }
      byName.set(nodename, { nodename, k8sNode })
    }
    return Array.from(byName.values()).sort((a, b) =>
      (a.k8sNode ?? a.nodename).localeCompare(b.k8sNode ?? b.nodename)
    )
  }, [nodeListQuery.data, k8sNodeInfoQuery.data])

  const activeNode =
    selectedNode && nodes.some((n) => n.nodename === selectedNode)
      ? selectedNode
      : (nodes[0]?.nodename ?? '')

  const join = activeNode ? nodeJoinClause(activeNode) : ''

  const errorKind = classifyPrometheusError(nodeListQuery.error)
  if (errorKind) {
    return (
      <AccessNotice kind={errorKind} message={nodeListQuery.error?.message} />
    )
  }

  return (
    <div className={styles.sectionStack}>
      {!activeNode && !nodeListQuery.isPending ? (
        <div className={styles.noticeCard}>
          <p className={styles.noticeText}>{t('nodes.noExporter')}</p>
        </div>
      ) : (
        <>
          <NodesOverviewCard
            refreshMs={refreshMs}
            nodes={nodes}
            activeNode={activeNode}
            onSelectNode={onSelectNode}
          />

          <div className={styles.chartGrid}>
            <NodeCpuModesCard
              join={join}
              duration={duration}
              refreshMs={refreshMs}
            />
            <NodeMemoryCard
              join={join}
              duration={duration}
              refreshMs={refreshMs}
            />
            <NodeDiskThroughputCard
              join={join}
              duration={duration}
              refreshMs={refreshMs}
            />
            <NodeDiskIopsCard
              join={join}
              duration={duration}
              refreshMs={refreshMs}
            />
            <NodeNetworkTrafficCard
              join={join}
              duration={duration}
              refreshMs={refreshMs}
            />
            <NodeNetworkErrorsCard
              join={join}
              duration={duration}
              refreshMs={refreshMs}
            />
          </div>

          <NodeFilesystemsCard join={join} refreshMs={refreshMs} />
        </>
      )}
    </div>
  )
})
