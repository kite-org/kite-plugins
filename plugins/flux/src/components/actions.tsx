import { useState } from 'react'
import { patchResource, useResource } from '@kite-dev/plugin-sdk/resources'
import { Button, toast } from '@kite-dev/plugin-sdk/ui'

import { useTranslation } from '../i18n'
import {
  resources,
  type HelmRelease,
  type Kustomization,
  type WorkloadType,
} from '../resources'

const reconcileAnnotation = 'reconcile.fluxcd.io/requestedAt'

export function Actions({
  type,
  resource,
}: {
  type: WorkloadType
  resource: Kustomization | HelmRelease
}) {
  const { t } = useTranslation()
  const [pending, setPending] = useState(false)
  const { name, namespace, annotations } = resource.metadata
  const { reference } = resources[type]
  const suspended = !!resource.spec.suspend
  const requestedAt = annotations?.[reconcileAnnotation]
  const reconciling =
    !suspended &&
    !!requestedAt &&
    requestedAt !== resource.status?.lastHandledReconcileAt
  // Shares its cache entry with the detail page, so polling here keeps the
  // whole page current until the controller has handled the request.
  const { refetch } = useResource<Kustomization | HelmRelease>(
    reference,
    name,
    { namespace, refreshInterval: reconciling ? 3000 : undefined }
  )

  async function patch(
    body: Parameters<typeof patchResource<Kustomization | HelmRelease>>[2],
    message: string
  ) {
    setPending(true)
    try {
      await patchResource<Kustomization | HelmRelease>(reference, name, body, {
        namespace,
      })
      toast.success(message)
      await refetch()
    } catch (error) {
      toast.error(t('actions.failed'), {
        description: error instanceof Error ? error.message : undefined,
      })
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        disabled={pending || suspended}
        onClick={() =>
          void patch(
            {
              metadata: {
                annotations: {
                  [reconcileAnnotation]: new Date().toISOString(),
                },
              },
            },
            t('actions.reconcileRequested')
          )
        }
      >
        {t(reconciling ? 'actions.reconciling' : 'actions.reconcile')}
      </Button>
      <Button
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() =>
          void patch(
            { spec: { suspend: !suspended } },
            t(suspended ? 'actions.resumed' : 'actions.suspended')
          )
        }
      >
        {t(suspended ? 'actions.resume' : 'actions.suspend')}
      </Button>
    </>
  )
}
