import { useState } from 'react'
import { usePluginSettings } from '@kite-dev/plugin-sdk/hooks'
import { Button, Input, Label } from '@kite-dev/plugin-sdk/ui'

import type { ArgoSettings } from './components/actions'
import { useTranslation } from './i18n'
import styles from './pages/page.module.css'

function validUrl(value: string) {
  if (!value) return true
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

export default function Settings() {
  const { t } = useTranslation()
  const { settings, isLoading, isSaving, save } =
    usePluginSettings<ArgoSettings>()
  const [draft, setDraft] = useState<string>()
  const url = (draft ?? settings?.url ?? '').trim()

  if (isLoading) return null
  const valid = validUrl(url)

  return (
    <form
      className={styles.stack}
      onSubmit={(event) => {
        event.preventDefault()
        if (valid) void save({ url: url || undefined })
      }}
    >
      <Label htmlFor="argocd-url">{t('settings.url')}</Label>
      <Input
        id="argocd-url"
        type="url"
        inputMode="url"
        placeholder="https://argocd.example.com"
        value={draft ?? settings?.url ?? ''}
        aria-invalid={!valid}
        onChange={(event) => setDraft(event.target.value)}
      />
      <p className={valid ? styles.muted : styles.error}>
        {valid ? t('settings.urlHint') : t('settings.urlInvalid')}
      </p>
      <div>
        <Button type="submit" disabled={isSaving || !valid}>
          {t('settings.save')}
        </Button>
      </div>
    </form>
  )
}
