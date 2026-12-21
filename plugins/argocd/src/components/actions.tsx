import { useEffect, useRef, useState } from 'react'
import { useAuth, usePluginSettings } from '@kite-dev/plugin-sdk/hooks'
import { patchResource } from '@kite-dev/plugin-sdk/resources'
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  toast,
} from '@kite-dev/plugin-sdk/ui'

import { useTranslation } from '../i18n'
import styles from '../pages/page.module.css'
import {
  appSources,
  autoSync,
  operationInProgress,
  refreshPatch,
  resources,
  sourceLabel,
  syncPatch,
  terminatePatch,
  type Application,
} from '../resources'
import { SimpleTable } from './common'

export interface ArgoSettings {
  /** Base URL of the Argo CD web UI, for "Open in Argo CD" links. */
  url?: string
}

export function argoAppUrl(base: string | undefined, app: Application) {
  if (!base) return undefined
  try {
    const url = new URL(base)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined
    const path = `applications/${encodeURIComponent(app.metadata.namespace ?? '')}/${encodeURIComponent(app.metadata.name)}`
    return new URL(path, url.href.endsWith('/') ? url.href : `${url.href}/`)
      .href
  } catch {
    return undefined
  }
}

function useFollowUpRefresh(onRefresh: () => Promise<unknown>) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  return async () => {
    await onRefresh()
    // The controller reacts within seconds; show its result without a manual refresh.
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void onRefresh(), 4000)
  }
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

function SyncDialog({
  app,
  open,
  onOpenChange,
  onDone,
}: {
  app: Application
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone: () => Promise<unknown>
}) {
  const { t } = useTranslation()
  const { user } = useAuth()
  const auto = autoSync(app)
  const [prune, setPrune] = useState(auto.prune)
  const [pending, setPending] = useState(false)
  const sources = appSources(app)

  const sync = async () => {
    setPending(true)
    try {
      await patchResource(
        resources.applications.reference,
        app.metadata.name,
        syncPatch(app, { prune, username: user?.username }),
        { namespace: app.metadata.namespace }
      )
      toast.success(t('actions.syncRequested', { name: app.metadata.name }))
      onOpenChange(false)
      await onDone()
    } catch (error) {
      toast.error(t('actions.syncFailed'), { description: errorText(error) })
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => !pending && onOpenChange(value)}
    >
      <DialogContent showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>
            {t('syncDialog.title', { name: app.metadata.name })}
          </DialogTitle>
          <DialogDescription>{t('syncDialog.description')}</DialogDescription>
        </DialogHeader>
        <div className={styles.stack}>
          <SimpleTable
            caption={t('sections.sources')}
            headers={[t('fields.source'), t('fields.targetRevision')]}
            rows={sources.map((source, index) => ({
              key: String(index),
              cells: [
                <span className={styles.mono}>{sourceLabel(source)}</span>,
                source.targetRevision ?? 'HEAD',
              ],
            }))}
            empty={t('common.none')}
          />
          <label className={styles.checkbox}>
            <input
              type="checkbox"
              checked={prune}
              disabled={pending}
              onChange={(event) => setPrune(event.target.checked)}
            />
            <span>
              {t('syncDialog.prune')}
              <span className={styles.muted}> {t('syncDialog.pruneHint')}</span>
            </span>
          </label>
          {app.spec.syncPolicy?.syncOptions?.length ? (
            <p className={styles.muted}>
              {t('syncDialog.options', {
                options: app.spec.syncPolicy.syncOptions.join(', '),
              })}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            {t('actions.cancel')}
          </Button>
          <Button disabled={pending} onClick={() => void sync()}>
            {pending ? t('actions.syncing') : t('actions.sync')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function AppActions({
  app,
  onRefresh,
}: {
  app: Application
  onRefresh: () => Promise<unknown>
}) {
  const { t } = useTranslation()
  const { settings } = usePluginSettings<ArgoSettings>()
  const [busy, setBusy] = useState<string>()
  const [syncing, setSyncing] = useState(false)
  const refreshSoon = useFollowUpRefresh(onRefresh)
  const reference = resources.applications.reference
  const scope = { namespace: app.metadata.namespace }
  const name = app.metadata.name
  const running = operationInProgress(app)
  const phase = app.status?.operationState?.phase
  const deleting = Boolean(app.metadata.deletionTimestamp)
  const externalUrl = argoAppUrl(settings?.url, app)

  const run = async (
    action: string,
    body: object,
    success: string,
    failure: string
  ) => {
    setBusy(action)
    try {
      await patchResource(reference, name, body, scope)
      toast.success(success)
      await refreshSoon()
    } catch (error) {
      toast.error(failure, { description: errorText(error) })
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <div className={styles.toolbar}>
      <Button
        variant="outline"
        size="sm"
        disabled={Boolean(busy) || deleting}
        title={t('actions.refreshHint')}
        onClick={() =>
          void run(
            'refresh',
            refreshPatch(false),
            t('actions.refreshRequested', { name }),
            t('actions.refreshFailed')
          )
        }
      >
        {busy === 'refresh' ? t('actions.refreshing') : t('actions.refreshApp')}
      </Button>
      <Button
        variant="outline"
        size="sm"
        disabled={Boolean(busy) || deleting}
        title={t('actions.hardRefreshHint')}
        onClick={() =>
          void run(
            'hard',
            refreshPatch(true),
            t('actions.refreshRequested', { name }),
            t('actions.refreshFailed')
          )
        }
      >
        {t('actions.hardRefresh')}
      </Button>
      {phase === 'Running' ? (
        <Button
          variant="destructive"
          size="sm"
          disabled={Boolean(busy)}
          onClick={() =>
            void run(
              'terminate',
              terminatePatch(),
              t('actions.terminateRequested', { name }),
              t('actions.terminateFailed')
            )
          }
        >
          {t('actions.terminate')}
        </Button>
      ) : (
        <Button
          size="sm"
          disabled={Boolean(busy) || running || deleting}
          title={running ? t('actions.operationRunning') : undefined}
          onClick={() => setSyncing(true)}
        >
          {t('actions.sync')}
        </Button>
      )}
      {externalUrl && (
        <Button variant="ghost" size="sm" asChild>
          <a href={externalUrl} target="_blank" rel="noreferrer">
            {t('actions.openInArgo')}
          </a>
        </Button>
      )}
      {syncing && (
        <SyncDialog
          app={app}
          open={syncing}
          onOpenChange={setSyncing}
          onDone={refreshSoon}
        />
      )}
    </div>
  )
}
