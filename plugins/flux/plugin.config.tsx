import { lazy } from 'react'
import { definePlugin } from '@kite-dev/plugin-sdk'

import { label, translations } from './src/i18n'
import { resources } from './src/resources'

const Dashboard = lazy(() => import('./src/pages/dashboard'))
const ResourceList = lazy(() => import('./src/pages/resource-list'))
const ResourceDetail = lazy(() => import('./src/pages/resource-detail'))

export default definePlugin({
  i18n: translations,
  routes: [
    {
      id: 'dashboard',
      path: '',
      title: label('dashboard.title'),
      element: <Dashboard />,
    },
  ],
  menus: [
    { id: 'manager', label: 'Flux', order: 50 },
    {
      id: 'dashboard',
      parent: 'flux:manager',
      label: label('dashboard.menu'),
      route: 'dashboard',
      icon: 'IconTopologyBus',
      order: 0,
    },
    {
      id: 'kustomizations',
      parent: 'flux:manager',
      label: label('resources.kustomizations'),
      resource: resources.kustomizations.reference,
      icon: 'IconStack2',
      order: 1,
    },
    {
      id: 'helmreleases',
      parent: 'flux:manager',
      label: label('resources.helmreleases'),
      resource: resources.helmreleases.reference,
      icon: 'IconPackage',
      order: 2,
    },
  ],
  resources: [
    {
      ...resources.kustomizations.reference,
      list: <ResourceList type="kustomizations" />,
      detail: <ResourceDetail type="kustomizations" />,
    },
    {
      ...resources.helmreleases.reference,
      list: <ResourceList type="helmreleases" />,
      detail: <ResourceDetail type="helmreleases" />,
    },
  ],
})
