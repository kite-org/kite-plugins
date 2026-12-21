import { useEffect, useRef, useState } from 'react'
import { patchResource } from '@kite-dev/plugin-sdk/resources'
import { Button, toast } from '@kite-dev/plugin-sdk/ui'

import { useTranslation } from '../i18n'
import {
  forceSyncBlocker,
  forceSyncPatch,
  resources,
  type ExternalSecret,
} from '../resources'

/**
 * Sets the force-sync annotation, which ESO treats as a change to the
 * ExternalSecret. Disabled, with the reason, for refresh modes where ESO
 * ignores metadata changes.
 */
export function ForceSyncButton({
  externalSecret,
  onRefresh,
  size = 'sm',
}: {
  externalSecret: ExternalSecret
  onRefresh: () => Promise<unknown>
  size?: 'sm' | 'default'
}) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const followUp = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(followUp.current), [])

  const blocker = forceSyncBlocker(externalSecret.spec)
  const deleting = Boolean(externalSecret.metadata.deletionTimestamp)
  const name = externalSecret.metadata.name

  const sync = async () => {
    setBusy(true)
    try {
      await patchResource(
        resources.externalsecrets.reference,
        name,
        forceSyncPatch(),
        { namespace: externalSecret.metadata.namespace }
      )
      toast.success(t('forceSync.requested', { name }))
      await onRefresh()
      // ESO reconciles within seconds; refresh once more to show the result.
      clearTimeout(followUp.current)
      followUp.current = setTimeout(() => void onRefresh(), 4000)
    } catch (error) {
      toast.error(t('forceSync.failed'), {
        description: error instanceof Error ? error.message : String(error),
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Button
      variant="outline"
      size={size}
      disabled={busy || deleting || Boolean(blocker)}
      title={blocker ? t(blocker) : t('forceSync.hint')}
      onClick={() => void sync()}
    >
      {busy ? t('forceSync.running') : t('forceSync.action')}
    </Button>
  )
}
