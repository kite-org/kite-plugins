import { useTranslation } from '../i18n'
import { refreshMode, type ExternalSecretSpec } from '../resources'

export function useRefreshLabel() {
  const { t } = useTranslation()
  return (spec: ExternalSecretSpec): string => {
    const mode = refreshMode(spec)
    switch (mode.mode) {
      case 'createdOnce':
        return t('refresh.createdOnce')
      case 'onChange':
        return t('refresh.onChange')
      case 'once':
        return t('refresh.once')
      case 'periodic':
        return t('refresh.every', {
          interval: spec.refreshInterval ?? '1h',
        })
      default:
        return spec.refreshInterval ?? '—'
    }
  }
}
