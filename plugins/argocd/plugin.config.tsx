import { lazy, Suspense } from 'react'
import { definePlugin, type PluginResourceColumn } from '@kite-dev/plugin-sdk'
import type { KubernetesResource } from '@kite-dev/plugin-sdk/resources'

import { label, translations } from './src/i18n'
import { resources, trackingApp, type ResourceType } from './src/resources'

const ResourceList = lazy(() => import('./src/pages/resource-list'))
const ApplicationDetail = lazy(() => import('./src/pages/application-detail'))
const TrackedTab = lazy(() => import('./src/tabs/tracked'))
const TrackedAppCell = lazy(() =>
  import('./src/tabs/tracked').then((module) => ({
    default: module.TrackedAppCell,
  }))
)
const Settings = lazy(() => import('./src/settings'))

const icons: Record<ResourceType, string> = {
  applications: 'IconRocket',
  applicationsets: 'IconStack2',
  appprojects: 'IconBoxMultiple',
}

/** Kinds Argo CD commonly manages, which get an "Argo CD" detail tab. */
const trackedTargets = [
  { group: 'apps', resource: 'deployments' },
  { group: 'apps', resource: 'statefulsets' },
  { group: 'apps', resource: 'daemonsets' },
  { group: 'batch', resource: 'cronjobs' },
  { group: '', resource: 'services' },
  { group: 'networking.k8s.io', resource: 'ingresses' },
  { group: '', resource: 'configmaps' },
  { group: '', resource: 'persistentvolumeclaims' },
]

/** Workload lists also get a column naming the managing Application. */
const columnTargets = new Set(['deployments', 'statefulsets', 'daemonsets'])

const appColumn = [
  {
    id: 'application',
    header: label('columns.application'),
    accessorFn: (resource) => trackingApp(resource.metadata) ?? '',
    cell: ({ row }) => (
      <Suspense fallback="…">
        <TrackedAppCell resource={row.original} />
      </Suspense>
    ),
    order: 0,
  },
] satisfies PluginResourceColumn<KubernetesResource>[]

export default definePlugin({
  i18n: translations,
  menus: [
    { id: 'argocd', label: label('navigation.group'), order: 50 },
    ...(Object.keys(resources) as ResourceType[]).map((type, order) => ({
      id: type,
      parent: 'argocd:argocd',
      label: label(resources[type].label),
      resource: resources[type].reference,
      icon: icons[type],
      order,
    })),
  ],
  resources: [
    {
      ...resources.applications.reference,
      list: <ResourceList type="applications" />,
      detail: <ApplicationDetail />,
    },
    {
      ...resources.applicationsets.reference,
      list: <ResourceList type="applicationsets" />,
    },
    {
      ...resources.appprojects.reference,
      list: <ResourceList type="appprojects" />,
    },
    ...trackedTargets.map((target) => ({
      ...target,
      tabs: [
        {
          id: 'argocd',
          label: label('trackedTab.title'),
          element: <TrackedTab />,
        },
      ],
      ...(columnTargets.has(target.resource) ? { columns: appColumn } : {}),
    })),
  ],
  settings: {
    label: label('settings.title'),
    element: <Settings />,
  },
})
