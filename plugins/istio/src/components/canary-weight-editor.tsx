import { useMemo, useState } from 'react'
import { ResourceLink } from '@kite-dev/plugin-sdk/navigation'
import { patchResource } from '@kite-dev/plugin-sdk/resources'
import { Badge, Button, Card, toast } from '@kite-dev/plugin-sdk/ui'

import { useTranslation } from '../i18n'
import { istioResources, shortHost, type VirtualService } from '../resources'
import styles from '../styles/istio.module.css'

const BAR_COLORS = ['#3b82f6', '#10b981', '#8b5cf6', '#f59e0b', '#ec4899']

interface CanaryWeightEditorProps {
  virtualService: VirtualService
  onUpdated?: () => Promise<unknown>
}

export function CanaryWeightEditor({
  virtualService,
  onUpdated,
}: CanaryWeightEditorProps) {
  const { t } = useTranslation()
  const httpRoutes = useMemo(
    () => virtualService.spec?.http ?? [],
    [virtualService.spec?.http]
  )
  const editableIndex = httpRoutes.findIndex((r) => (r.route?.length ?? 0) >= 2)
  const routeIndex = editableIndex >= 0 ? editableIndex : 0
  const destinations = useMemo(
    () => httpRoutes[routeIndex]?.route ?? [],
    [httpRoutes, routeIndex]
  )

  const initialWeights = useMemo(
    () =>
      destinations.map((d) =>
        d.weight !== undefined
          ? d.weight
          : Math.round(100 / Math.max(1, destinations.length))
      ),
    [destinations]
  )

  const [weights, setWeights] = useState<number[]>(initialWeights)
  const [saving, setSaving] = useState(false)

  const total = weights.reduce((sum, w) => sum + w, 0)
  const isDirty =
    weights.length === initialWeights.length &&
    weights.some((w, i) => w !== initialWeights[i])

  const updateWeight = (index: number, nextValue: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(nextValue)))
    setWeights((prev) => {
      const next = [...prev]
      next[index] = clamped
      if (next.length === 2) {
        next[1 - index] = 100 - clamped
      }
      return next
    })
  }

  const handleSave = async () => {
    if (total !== 100) {
      toast.error(t('canary.totalMustBe100'))
      return
    }
    const ns = virtualService.metadata.namespace ?? 'default'
    setSaving(true)
    try {
      const nextHttp = httpRoutes.map((rule, idx) =>
        idx !== routeIndex
          ? rule
          : {
              ...rule,
              route: (rule.route ?? []).map((dest, dIdx) => ({
                ...dest,
                weight: weights[dIdx] ?? 0,
              })),
            }
      )
      await patchResource(
        istioResources.virtualservices,
        virtualService.metadata.name,
        { spec: { http: nextHttp } },
        { namespace: ns }
      )
      toast.success(t('canary.saved'))
      await onUpdated?.()
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('common.operationFailed')
      )
    } finally {
      setSaving(false)
    }
  }

  if (destinations.length === 0) {
    return null
  }

  return (
    <Card className={styles.card}>
      <div className={styles.cardHeader}>
        <div>
          <div className={styles.cardTitle}>
            {t('canary.title')} ·{' '}
            <ResourceLink
              resource={istioResources.virtualservices}
              namespace={virtualService.metadata.namespace}
              name={virtualService.metadata.name}
              className={styles.link}
            >
              {virtualService.metadata.name}
            </ResourceLink>
          </div>
          <div className={styles.cardSub}>{t('canary.subtitle')}</div>
        </div>
        <Badge
          variant="outline"
          className={total === 100 ? styles.badgeBlue : styles.badgeRed}
        >
          {t('canary.total')}: {total}%
        </Badge>
      </div>

      <div className={styles.cardBody}>
        <div className={styles.weightBar}>
          {destinations.map((_, idx) => (
            <div
              key={idx}
              style={{
                width: `${weights[idx] ?? 0}%`,
                background: BAR_COLORS[idx % BAR_COLORS.length],
                transition: 'width 0.15s ease',
              }}
            />
          ))}
        </div>

        {destinations.map((dest, idx) => (
          <div key={idx} className={styles.sliderRow}>
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontWeight: 600,
                  fontSize: '0.84rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: BAR_COLORS[idx % BAR_COLORS.length],
                    flexShrink: 0,
                  }}
                />
                <span>{dest.destination.subset || 'default'}</span>
              </div>
              <div className={`${styles.mono} ${styles.muted}`}>
                {shortHost(dest.destination.host)}
              </div>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={weights[idx] ?? 0}
              onChange={(e) => updateWeight(idx, Number(e.target.value))}
              className={styles.rangeInput}
            />
            <div
              className={styles.mono}
              style={{ textAlign: 'right', fontWeight: 600 }}
            >
              {weights[idx] ?? 0}%
            </div>
          </div>
        ))}

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            paddingTop: 10,
            borderTop: '1px solid var(--border)',
          }}
        >
          <div className={styles.actions}>
            {destinations.length === 2 && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setWeights([100, 0])}
                >
                  100 / 0
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setWeights([50, 50])}
                >
                  50 / 50
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setWeights([0, 100])}
                >
                  0 / 100
                </Button>
              </>
            )}
          </div>
          <Button
            size="sm"
            disabled={!isDirty || total !== 100 || saving}
            onClick={() => void handleSave()}
          >
            {saving ? t('common.saving') : t('canary.apply')}
          </Button>
        </div>
      </div>
    </Card>
  )
}
