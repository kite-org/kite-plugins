import type { PluginResourceColumn } from '@kite-dev/plugin-sdk'
import { Badge } from '@kite-dev/plugin-sdk/ui'

import { getNamespaceDataplaneMode } from '../analyzer'
import { label } from '../i18n'
import { hasIstioSidecar, type Namespace, type Pod } from '../resources'

export const podMeshColumns: readonly PluginResourceColumn<Pod, string>[] = [
  {
    id: 'istio-mesh',
    header: label('columns.mesh'),
    order: 35,
    accessorFn: (pod) => {
      if (hasIstioSidecar(pod)) return 'sidecar'
      if (
        pod.metadata?.annotations?.['ambient.istio.io/redirection'] ===
          'enabled' ||
        pod.metadata?.labels?.['istio.io/dataplane-mode'] === 'ambient'
      ) {
        return 'ambient'
      }
      return 'none'
    },
    cell: ({ getValue }) => {
      const value = getValue()
      if (value === 'sidecar') {
        return <Badge variant="outline">Sidecar</Badge>
      }
      if (value === 'ambient') {
        return <Badge variant="secondary">Ambient</Badge>
      }
      return <span style={{ color: 'var(--muted-foreground)' }}>-</span>
    },
  },
]

export const namespaceMeshColumns: readonly PluginResourceColumn<
  Namespace,
  string
>[] = [
  {
    id: 'istio-mesh',
    header: label('columns.mesh'),
    order: 35,
    accessorFn: (ns) => getNamespaceDataplaneMode(ns).mode,
    cell: ({ row }) => {
      const { mode, revision } = getNamespaceDataplaneMode(row.original)
      if (mode === 'sidecar') {
        return (
          <Badge variant="outline">
            Sidecar{revision && revision !== 'default' ? ` (${revision})` : ''}
          </Badge>
        )
      }
      if (mode === 'ambient') {
        return <Badge variant="secondary">Ambient</Badge>
      }
      return <span style={{ color: 'var(--muted-foreground)' }}>-</span>
    },
  },
]
