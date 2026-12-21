import { memo } from 'react'
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@kite-dev/plugin-sdk/ui'
import { IconRefresh } from '@tabler/icons-react'
import { useIsFetching } from '@tanstack/react-query'

import { useTranslation } from '../i18n'
import {
  DURATION_OPTIONS,
  PROM_QUERY_PREFIX,
  type DurationKey,
} from '../prometheus'
import styles from '../styles.module.css'

interface DashboardToolbarProps {
  duration: DurationKey
  onDurationChange: (duration: DurationKey) => void
  refreshMs: number
  onRefreshMsChange: (ms: number) => void
  onRefresh: () => void
}

const REFRESH_OPTIONS = [0, 15000, 30000, 60000]

const RefreshButton = memo(function RefreshButton({
  onRefresh,
}: {
  onRefresh: () => void
}) {
  const { t } = useTranslation()
  const isFetching = useIsFetching({ queryKey: [PROM_QUERY_PREFIX] }) > 0
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={onRefresh}
      disabled={isFetching}
    >
      <IconRefresh
        size={15}
        className={isFetching ? styles.spinning : undefined}
      />
      {t('toolbar.refresh')}
    </Button>
  )
})

export const DashboardToolbar = memo(function DashboardToolbar({
  duration,
  onDurationChange,
  refreshMs,
  onRefreshMsChange,
  onRefresh,
}: DashboardToolbarProps) {
  const { t } = useTranslation()

  return (
    <div className={styles.toolbar}>
      <div className={styles.durationGroup} role="group">
        {DURATION_OPTIONS.map((key) => (
          <button
            key={key}
            type="button"
            className={`${styles.durationBtn} ${
              duration === key ? styles.durationBtnActive : ''
            }`}
            onClick={() => onDurationChange(key)}
          >
            {key}
          </button>
        ))}
      </div>

      <Select
        value={String(refreshMs)}
        onValueChange={(v) => onRefreshMsChange(Number(v))}
      >
        <SelectTrigger style={{ width: 112 }}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {REFRESH_OPTIONS.map((ms) => (
            <SelectItem key={ms} value={String(ms)}>
              {ms === 0 ? t('toolbar.refreshOff') : `${ms / 1000}s`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <RefreshButton onRefresh={onRefresh} />
    </div>
  )
})
