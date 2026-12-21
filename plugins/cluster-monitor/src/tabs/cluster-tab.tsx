import { memo, useMemo } from 'react'

import {
  AccessNotice,
  ChartCard,
  TimeSeriesChart,
  type SeriesConfig,
} from '../components/charts'
import { formatBytesPerSec, formatInteger, formatPercent } from '../format'
import { useTranslation } from '../i18n'
import {
  classifyPrometheusError,
  CONTAINER_FILTER,
  getDurationMeta,
  latestValue,
  mergeMatrixSeries,
  parseMatrixSeries,
  PHYSICAL_DISK_DEVICES,
  usePromRange,
  VIRTUAL_NET_DEVICES,
  type DurationKey,
} from '../prometheus'
import styles from '../styles.module.css'

const PERCENT_DOMAIN: [number, number] = [0, 100]
const formatPercentInt = (v: number) => `${Math.round(v)}%`
const POD_PHASE_SERIES: SeriesConfig[] = [
  { key: 'Running', label: 'Running', color: 'hsl(142, 65%, 45%)' },
  { key: 'Pending', label: 'Pending', color: 'hsl(38, 92%, 50%)' },
  { key: 'Failed', label: 'Failed', color: 'hsl(0, 72%, 51%)' },
]

interface ClusterTabProps {
  duration: DurationKey
  refreshMs: number
}

const ClusterAllocationCards = memo(function ClusterAllocationCards({
  duration,
  refreshMs,
}: {
  duration: DurationKey
  refreshMs: number
}) {
  const { t } = useTranslation()
  const win = getDurationMeta(duration)
  const queryOpts = { refreshInterval: refreshMs || undefined }

  const reqRange = usePromRange(
    `sum by (resource) (max by (namespace, pod, container, resource) (kube_pod_container_resource_requests{resource=~"cpu|memory"}) * on (namespace, pod) group_left() (max by (namespace, pod) (kube_pod_status_phase{phase=~"Pending|Running"}) == 1)) / clamp_min(sum by (resource) (max by (node, resource) (kube_node_status_allocatable{resource=~"cpu|memory"})), 1e-9) * 100`,
    duration,
    queryOpts
  )
  const limRange = usePromRange(
    `sum by (resource) (max by (namespace, pod, container, resource) (kube_pod_container_resource_limits{resource=~"cpu|memory"}) * on (namespace, pod) group_left() (max by (namespace, pod) (kube_pod_status_phase{phase=~"Pending|Running"}) == 1)) / clamp_min(sum by (resource) (max by (node, resource) (kube_node_status_allocatable{resource=~"cpu|memory"})), 1e-9) * 100`,
    duration,
    queryOpts
  )

  const parsed = useMemo(() => {
    let cpuReq: { ts: number; value: number }[] | undefined
    let memReq: { ts: number; value: number }[] | undefined
    let cpuLim: { ts: number; value: number }[] | undefined
    let memLim: { ts: number; value: number }[] | undefined
    for (const s of parseMatrixSeries(reqRange.data)) {
      if (s.metric.resource === 'cpu') cpuReq = s.points
      else if (s.metric.resource === 'memory') memReq = s.points
    }
    for (const s of parseMatrixSeries(limRange.data)) {
      if (s.metric.resource === 'cpu') cpuLim = s.points
      else if (s.metric.resource === 'memory') memLim = s.points
    }
    return { cpuReq, memReq, cpuLim, memLim }
  }, [reqRange.data, limRange.data])

  const cpuData = useMemo(
    () =>
      mergeMatrixSeries({
        requests: parsed.cpuReq,
        limits: parsed.cpuLim,
      }),
    [parsed.cpuReq, parsed.cpuLim]
  )
  const memData = useMemo(
    () =>
      mergeMatrixSeries({
        requests: parsed.memReq,
        limits: parsed.memLim,
      }),
    [parsed.memReq, parsed.memLim]
  )

  const cpuSeries = useMemo<SeriesConfig[]>(
    () => [
      { key: 'requests', label: 'Requests', color: 'hsl(217, 78%, 52%)' },
      {
        key: 'limits',
        label: 'Limits',
        color: 'hsl(38, 92%, 50%)',
        dashed: true,
      },
    ],
    []
  )
  const memSeries = useMemo<SeriesConfig[]>(
    () => [
      { key: 'requests', label: 'Requests', color: 'hsl(142, 65%, 45%)' },
      {
        key: 'limits',
        label: 'Limits',
        color: 'hsl(38, 92%, 50%)',
        dashed: true,
      },
    ],
    []
  )

  const curCpuReq = latestValue(parsed.cpuReq)
  const curCpuLim = latestValue(parsed.cpuLim)
  const curMemReq = latestValue(parsed.memReq)
  const curMemLim = latestValue(parsed.memLim)
  const isLoading = reqRange.isPending && limRange.isPending
  const allocError = reqRange.error || limRange.error

  return (
    <>
      <ChartCard
        title={t('cluster.cpuAllocation')}
        isLoading={isLoading}
        error={cpuData.length === 0 ? allocError : null}
        isEmpty={cpuData.length === 0}
        stats={
          <>
            {curCpuReq !== null && (
              <span>
                Requests: <strong>{formatPercent(curCpuReq)}</strong>
              </span>
            )}
            {curCpuLim !== null && (
              <span>
                Limits: <strong>{formatPercent(curCpuLim)}</strong>
              </span>
            )}
          </>
        }
      >
        <TimeSeriesChart
          data={cpuData}
          multiDay={win.multiDay}
          valueFormatter={formatPercent}
          yAxisFormatter={formatPercentInt}
          series={cpuSeries}
        />
      </ChartCard>

      <ChartCard
        title={t('cluster.memoryAllocation')}
        isLoading={isLoading}
        error={memData.length === 0 ? allocError : null}
        isEmpty={memData.length === 0}
        stats={
          <>
            {curMemReq !== null && (
              <span>
                Requests: <strong>{formatPercent(curMemReq)}</strong>
              </span>
            )}
            {curMemLim !== null && (
              <span>
                Limits: <strong>{formatPercent(curMemLim)}</strong>
              </span>
            )}
          </>
        }
      >
        <TimeSeriesChart
          data={memData}
          multiDay={win.multiDay}
          valueFormatter={formatPercent}
          yAxisFormatter={formatPercentInt}
          series={memSeries}
        />
      </ChartCard>
    </>
  )
})

const ClusterNetworkCard = memo(function ClusterNetworkCard({
  duration,
  refreshMs,
}: {
  duration: DurationKey
  refreshMs: number
}) {
  const { t } = useTranslation()
  const win = getDurationMeta(duration)
  const rw = win.rateWindow
  const queryOpts = { refreshInterval: refreshMs || undefined }

  const netRxRange = usePromRange(
    `sum(rate(node_network_receive_bytes_total{device!~"${VIRTUAL_NET_DEVICES}"}[${rw}])) or sum(max by (namespace, pod, interface) (rate(container_network_receive_bytes_total{namespace!="",pod!="",interface!="lo"}[${rw}])))`,
    duration,
    queryOpts
  )
  const netTxRange = usePromRange(
    `sum(rate(node_network_transmit_bytes_total{device!~"${VIRTUAL_NET_DEVICES}"}[${rw}])) or sum(max by (namespace, pod, interface) (rate(container_network_transmit_bytes_total{namespace!="",pod!="",interface!="lo"}[${rw}])))`,
    duration,
    queryOpts
  )

  const rxPoints = useMemo(
    () => parseMatrixSeries(netRxRange.data)[0]?.points,
    [netRxRange.data]
  )
  const txPoints = useMemo(
    () => parseMatrixSeries(netTxRange.data)[0]?.points,
    [netTxRange.data]
  )
  const data = useMemo(
    () => mergeMatrixSeries({ rx: rxPoints, tx: txPoints }),
    [rxPoints, txPoints]
  )
  const series = useMemo<SeriesConfig[]>(
    () => [
      { key: 'rx', label: t('common.receive'), color: 'hsl(142, 65%, 45%)' },
      { key: 'tx', label: t('common.transmit'), color: 'hsl(217, 78%, 52%)' },
    ],
    [t]
  )

  const curRx = latestValue(rxPoints)
  const curTx = latestValue(txPoints)

  return (
    <ChartCard
      title={t('cluster.networkTraffic')}
      isLoading={netRxRange.isPending && netTxRange.isPending}
      error={data.length === 0 ? netRxRange.error || netTxRange.error : null}
      isEmpty={data.length === 0}
      stats={
        <>
          {curRx !== null && (
            <span>
              {t('common.receive')}: <strong>{formatBytesPerSec(curRx)}</strong>
            </span>
          )}
          {curTx !== null && (
            <span>
              {t('common.transmit')}:{' '}
              <strong>{formatBytesPerSec(curTx)}</strong>
            </span>
          )}
        </>
      }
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

const ClusterDiskCard = memo(function ClusterDiskCard({
  duration,
  refreshMs,
}: {
  duration: DurationKey
  refreshMs: number
}) {
  const { t } = useTranslation()
  const win = getDurationMeta(duration)
  const rw = win.rateWindow
  const queryOpts = { refreshInterval: refreshMs || undefined }

  const diskReadRange = usePromRange(
    `sum(rate(node_disk_read_bytes_total{device=~"${PHYSICAL_DISK_DEVICES}"}[${rw}])) or sum(max by (namespace, pod, container, device) (rate(container_fs_reads_bytes_total{${CONTAINER_FILTER}}[${rw}])))`,
    duration,
    queryOpts
  )
  const diskWriteRange = usePromRange(
    `sum(rate(node_disk_written_bytes_total{device=~"${PHYSICAL_DISK_DEVICES}"}[${rw}])) or sum(max by (namespace, pod, container, device) (rate(container_fs_writes_bytes_total{${CONTAINER_FILTER}}[${rw}])))`,
    duration,
    queryOpts
  )

  const readPoints = useMemo(
    () => parseMatrixSeries(diskReadRange.data)[0]?.points,
    [diskReadRange.data]
  )
  const writePoints = useMemo(
    () => parseMatrixSeries(diskWriteRange.data)[0]?.points,
    [diskWriteRange.data]
  )
  const data = useMemo(
    () => mergeMatrixSeries({ read: readPoints, write: writePoints }),
    [readPoints, writePoints]
  )
  const series = useMemo<SeriesConfig[]>(
    () => [
      { key: 'read', label: t('common.read'), color: 'hsl(160, 68%, 42%)' },
      { key: 'write', label: t('common.write'), color: 'hsl(262, 70%, 55%)' },
    ],
    [t]
  )

  const curRead = latestValue(readPoints)
  const curWrite = latestValue(writePoints)

  return (
    <ChartCard
      title={t('cluster.diskIO')}
      isLoading={diskReadRange.isPending && diskWriteRange.isPending}
      error={
        data.length === 0 ? diskReadRange.error || diskWriteRange.error : null
      }
      isEmpty={data.length === 0}
      stats={
        <>
          {curRead !== null && (
            <span>
              {t('common.read')}: <strong>{formatBytesPerSec(curRead)}</strong>
            </span>
          )}
          {curWrite !== null && (
            <span>
              {t('common.write')}:{' '}
              <strong>{formatBytesPerSec(curWrite)}</strong>
            </span>
          )}
        </>
      }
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

const ClusterPodsCard = memo(function ClusterPodsCard({
  duration,
  refreshMs,
}: {
  duration: DurationKey
  refreshMs: number
}) {
  const { t } = useTranslation()
  const win = getDurationMeta(duration)
  const podsRange = usePromRange(
    `count by (phase) (max by (namespace, pod, phase) (kube_pod_status_phase{phase=~"Running|Pending|Failed"} == 1))`,
    duration,
    { refreshInterval: refreshMs || undefined }
  )

  const byPhase = useMemo(() => {
    const map: Record<string, { ts: number; value: number }[]> = {}
    for (const s of parseMatrixSeries(podsRange.data)) {
      if (s.metric.phase) map[s.metric.phase] = s.points
    }
    return map
  }, [podsRange.data])

  const data = useMemo(() => mergeMatrixSeries(byPhase), [byPhase])
  const curRunning = latestValue(byPhase.Running)
  const curPending = latestValue(byPhase.Pending)
  const curFailed = latestValue(byPhase.Failed)

  return (
    <ChartCard
      title={t('cluster.podStatusTrend')}
      isLoading={podsRange.isPending}
      error={podsRange.error}
      isEmpty={data.length === 0}
      stats={
        <>
          {curRunning !== null && (
            <span>
              Running: <strong>{formatInteger(curRunning)}</strong>
            </span>
          )}
          {curPending !== null && curPending > 0 && (
            <span>
              Pending: <strong>{formatInteger(curPending)}</strong>
            </span>
          )}
          {curFailed !== null && curFailed > 0 && (
            <span>
              Failed: <strong>{formatInteger(curFailed)}</strong>
            </span>
          )}
        </>
      }
    >
      <TimeSeriesChart
        data={data}
        multiDay={win.multiDay}
        valueFormatter={formatInteger}
        series={POD_PHASE_SERIES}
      />
    </ChartCard>
  )
})

export const ClusterTab = memo(function ClusterTab({
  duration,
  refreshMs,
}: ClusterTabProps) {
  const { t } = useTranslation()
  const win = getDurationMeta(duration)
  const rw = win.rateWindow
  const queryOpts = { refreshInterval: refreshMs || undefined }

  const cpuRange = usePromRange(
    `((1 - avg(sum by (instance, cpu) (max by (instance, cpu, mode) (rate(node_cpu_seconds_total{mode=~"idle|iowait|steal"}[${rw}]))))) * 100) or (sum(max by (namespace, pod, container) (rate(container_cpu_usage_seconds_total{${CONTAINER_FILTER}}[${rw}]))) / clamp_min(sum(max by (node) (kube_node_status_allocatable{resource="cpu"})), 1e-9) * 100)`,
    duration,
    queryOpts
  )
  const memRange = usePromRange(
    `((1 - sum(max by (instance) (node_memory_MemAvailable_bytes)) / clamp_min(sum(max by (instance) (node_memory_MemTotal_bytes)), 1)) * 100) or (sum(max by (namespace, pod, container) (container_memory_working_set_bytes{${CONTAINER_FILTER}})) / clamp_min(sum(max by (node) (kube_node_status_allocatable{resource="memory"})), 1) * 100)`,
    duration,
    queryOpts
  )

  const fatalError = cpuRange.error || memRange.error
  const errorKind = classifyPrometheusError(fatalError)

  const cpuPoints = useMemo(
    () => parseMatrixSeries(cpuRange.data)[0]?.points,
    [cpuRange.data]
  )
  const memPoints = useMemo(
    () => parseMatrixSeries(memRange.data)[0]?.points,
    [memRange.data]
  )
  const utilData = useMemo(
    () => mergeMatrixSeries({ cpu: cpuPoints, memory: memPoints }),
    [cpuPoints, memPoints]
  )
  const utilSeries = useMemo<SeriesConfig[]>(
    () => [
      { key: 'cpu', label: 'CPU', color: 'hsl(217, 78%, 52%)' },
      {
        key: 'memory',
        label: t('common.memory'),
        color: 'hsl(142, 65%, 45%)',
      },
    ],
    [t]
  )

  if (errorKind === 'forbidden' || errorKind === 'unavailable') {
    return <AccessNotice kind={errorKind} message={fatalError?.message} />
  }

  const curCpu = latestValue(cpuPoints)
  const curMem = latestValue(memPoints)

  return (
    <div className={styles.sectionStack}>
      <div className={styles.chartGrid}>
        <ChartCard
          title={t('cluster.cpuMemTrend')}
          isLoading={cpuRange.isPending && memRange.isPending}
          error={
            utilData.length === 0 ? cpuRange.error || memRange.error : null
          }
          isEmpty={utilData.length === 0}
          stats={
            <>
              {curCpu !== null && (
                <span>
                  CPU: <strong>{formatPercent(curCpu)}</strong>
                </span>
              )}
              {curMem !== null && (
                <span>
                  {t('common.memory')}: <strong>{formatPercent(curMem)}</strong>
                </span>
              )}
            </>
          }
        >
          <TimeSeriesChart
            data={utilData}
            multiDay={win.multiDay}
            valueFormatter={formatPercent}
            yAxisFormatter={formatPercentInt}
            yDomain={PERCENT_DOMAIN}
            series={utilSeries}
          />
        </ChartCard>

        <ClusterPodsCard duration={duration} refreshMs={refreshMs} />
        <ClusterAllocationCards duration={duration} refreshMs={refreshMs} />
        <ClusterNetworkCard duration={duration} refreshMs={refreshMs} />
        <ClusterDiskCard duration={duration} refreshMs={refreshMs} />
      </div>
    </div>
  )
})
