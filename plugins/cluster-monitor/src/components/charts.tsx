import { memo, useCallback, useMemo, type ReactNode } from 'react'
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@kite-dev/plugin-sdk/ui'
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts'

import { formatFullTime, formatPercent, formatTimeTick } from '../format'
import { useTranslation } from '../i18n'
import styles from '../styles.module.css'

export interface SeriesConfig {
  key: string
  label: string
  color: string
  dashed?: boolean
}

interface ChartCardProps {
  title: string
  stats?: ReactNode
  isLoading?: boolean
  error?: Error | null
  isEmpty?: boolean
  emptyMessage?: string
  children: ReactNode
}

export const ChartCard = memo(function ChartCard({
  title,
  stats,
  isLoading,
  error,
  isEmpty,
  emptyMessage,
  children,
}: ChartCardProps) {
  const { t } = useTranslation()
  return (
    <Card>
      <CardHeader>
        <div className={styles.chartHeader}>
          <CardTitle className={styles.chartTitle}>{title}</CardTitle>
          {stats ? <div className={styles.chartStats}>{stats}</div> : null}
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className={styles.chartSkeleton} />
        ) : error ? (
          <div className={styles.chartEmpty}>{error.message}</div>
        ) : isEmpty ? (
          <div className={styles.chartEmpty}>
            {emptyMessage ?? t('common.noData')}
          </div>
        ) : (
          <div className={styles.chartBody}>{children}</div>
        )}
      </CardContent>
    </Card>
  )
})

interface TimeSeriesChartProps {
  data: Array<Record<string, number>>
  series: SeriesConfig[]
  multiDay: boolean
  valueFormatter: (value: number) => string
  yAxisFormatter?: (value: number) => string
  yDomain?: [number | 'auto', number | 'auto']
  variant?: 'area' | 'stacked-area' | 'line'
}

const AXIS_TICK = { fontSize: 11, fill: 'var(--muted-foreground)' }
const LEGEND_STYLE = { fontSize: 12 }

export const TimeSeriesChart = memo(function TimeSeriesChart({
  data,
  series,
  multiDay,
  valueFormatter,
  yAxisFormatter,
  yDomain = [0, 'auto'],
  variant = 'area',
}: TimeSeriesChartProps) {
  const tickFmt = yAxisFormatter ?? valueFormatter
  const labelMap = useMemo(
    () => new Map(series.map((s) => [s.key, s])),
    [series]
  )

  const xTickFormatter = useCallback(
    (v: number | string) => formatTimeTick(Number(v), multiDay),
    [multiDay]
  )
  const yTickFormatter = useCallback(
    (v: number | string) => tickFmt(Number(v)),
    [tickFmt]
  )

  const renderTooltip = useCallback(
    ({ active, payload, label }: TooltipContentProps) => {
      if (!active || !payload || payload.length === 0) return null
      return (
        <div className={styles.tooltip}>
          <div className={styles.tooltipTitle}>
            {typeof label === 'number' ? formatFullTime(label) : String(label)}
          </div>
          {payload.map((entry, index) => {
            const key =
              typeof entry.dataKey === 'string' ||
              typeof entry.dataKey === 'number'
                ? String(entry.dataKey)
                : String(entry.name ?? index)
            const cfg = labelMap.get(key)
            const num = Number(entry.value)
            return (
              <div key={key} className={styles.tooltipRow}>
                <span className={styles.tooltipSeries}>
                  <span
                    className={styles.tooltipDot}
                    style={{ backgroundColor: cfg?.color ?? entry.color }}
                  />
                  {cfg?.label ?? key}
                </span>
                <span className={styles.tooltipVal}>
                  {Number.isFinite(num) ? valueFormatter(num) : '-'}
                </span>
              </div>
            )
          })}
        </div>
      )
    },
    [labelMap, valueFormatter]
  )

  if (variant === 'line') {
    return (
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data}>
          <CartesianGrid
            strokeDasharray="3 3"
            vertical={false}
            stroke="var(--border)"
          />
          <XAxis
            dataKey="ts"
            tickLine={false}
            axisLine={false}
            minTickGap={36}
            tick={AXIS_TICK}
            tickFormatter={xTickFormatter}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={68}
            domain={yDomain}
            tick={AXIS_TICK}
            tickFormatter={yTickFormatter}
          />
          <Tooltip content={renderTooltip} isAnimationActive={false} />
          {series.length > 1 && (
            <Legend
              iconType="square"
              iconSize={8}
              wrapperStyle={LEGEND_STYLE}
            />
          )}
          {series.map((s) => (
            <Line
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stroke={s.color}
              strokeWidth={2}
              strokeDasharray={s.dashed ? '4 4' : undefined}
              dot={false}
              connectNulls
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    )
  }

  const stacked = variant === 'stacked-area'

  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data}>
        <CartesianGrid
          strokeDasharray="3 3"
          vertical={false}
          stroke="var(--border)"
        />
        <XAxis
          dataKey="ts"
          tickLine={false}
          axisLine={false}
          minTickGap={36}
          tick={AXIS_TICK}
          tickFormatter={xTickFormatter}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={68}
          domain={yDomain}
          tick={AXIS_TICK}
          tickFormatter={yTickFormatter}
        />
        <Tooltip content={renderTooltip} isAnimationActive={false} />
        {series.length > 1 && (
          <Legend iconType="square" iconSize={8} wrapperStyle={LEGEND_STYLE} />
        )}
        {series.map((s) => (
          <Area
            key={s.key}
            type="monotone"
            dataKey={s.key}
            name={s.label}
            stackId={stacked ? '1' : undefined}
            stroke={s.color}
            fill={s.color}
            fillOpacity={stacked ? 0.45 : s.dashed ? 0 : 0.14}
            strokeWidth={s.dashed ? 1.5 : 2}
            strokeDasharray={s.dashed ? '4 4' : undefined}
            dot={false}
            connectNulls={!stacked}
            isAnimationActive={false}
          />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  )
})

interface UsageBarProps {
  percent: number | null
  warnAt?: number
  critAt?: number
}

export const UsageBar = memo(function UsageBar({
  percent,
  warnAt = 75,
  critAt = 90,
}: UsageBarProps) {
  if (percent === null || !Number.isFinite(percent)) {
    return <span className={styles.muted}>-</span>
  }
  const clamped = Math.max(0, Math.min(100, percent))
  const tone =
    percent >= critAt
      ? styles.barCrit
      : percent >= warnAt
        ? styles.barWarn
        : styles.barOk
  return (
    <div className={styles.barCell}>
      <div className={styles.barTrack}>
        <div
          className={`${styles.barFill} ${tone}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
      <span className={styles.barLabel}>{formatPercent(percent)}</span>
    </div>
  )
})

interface KpiCardProps {
  label: string
  value: string
  sub?: string
}

export const KpiCard = memo(function KpiCard({
  label,
  value,
  sub,
}: KpiCardProps) {
  return (
    <div className={styles.kpiCard}>
      <span className={styles.kpiLabel}>{label}</span>
      <span className={styles.kpiValue}>{value}</span>
      {sub ? <span className={styles.kpiSub}>{sub}</span> : null}
    </div>
  )
})

interface AccessNoticeProps {
  kind: 'forbidden' | 'unavailable' | 'other'
  message?: string
}

export function AccessNotice({ kind, message }: AccessNoticeProps) {
  const { t } = useTranslation()
  if (kind === 'forbidden') {
    return (
      <div className={styles.noticeCard} role="alert">
        <h3 className={styles.noticeTitle}>{t('errors.forbiddenTitle')}</h3>
        <p className={styles.noticeText}>{t('errors.forbiddenDesc')}</p>
        <pre className={styles.codeBlock}>
          {`{
  "clusters": ["*"],
  "namespaces": ["*"],
  "resources": ["prometheus"],
  "verbs": ["get"]
}`}
        </pre>
      </div>
    )
  }
  if (kind === 'unavailable') {
    return (
      <div className={styles.noticeCard} role="alert">
        <h3 className={styles.noticeTitle}>{t('errors.unavailableTitle')}</h3>
        <p className={styles.noticeText}>{t('errors.unavailableDesc')}</p>
      </div>
    )
  }
  return (
    <div className={styles.noticeCard} role="alert">
      <h3 className={styles.noticeTitle}>{t('errors.queryFailedTitle')}</h3>
      <p className={styles.noticeText}>{message}</p>
    </div>
  )
}
