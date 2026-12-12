import { lazy } from 'react'
import { definePlugin } from '@kite-dev/plugin-sdk'

import { label, translations } from './src/i18n'
import { resources, type ResourceType } from './src/resources'

const ResourceList = lazy(() => import('./src/pages/resource-list'))
const ResourceDetail = lazy(() => import('./src/pages/resource-detail'))
const SecretSourceTab = lazy(() => import('./src/tabs/secret-source'))

const icons: Record<ResourceType, string> = {
  externalsecrets: 'IconKey',
  clusterexternalsecrets: 'IconKey',
  secretstores: 'IconDatabase',
  clustersecretstores: 'IconDatabase',
  pushsecrets: 'IconLock',
}

export default definePlugin({
  i18n: translations,
  menus: [
    {
      id: 'eso',
      label: label('navigation.group'),
      order: 50,
    },
    ...(Object.keys(resources) as ResourceType[]).map((type, order) => ({
      id: type,
      parent: 'external-secrets:eso',
      label: label(resources[type].label),
      resource: resources[type].reference,
      icon: icons[type],
      order,
    })),
  ],
  resources: [
    ...(Object.keys(resources) as ResourceType[]).map((type) => ({
      ...resources[type].reference,
      list: <ResourceList type={type} />,
      detail: <ResourceDetail type={type} />,
    })),
    {
      group: '',
      resource: 'secrets',
      tabs: [
        {
          id: 'external-secrets',
          label: label('secretTab.title'),
          element: <SecretSourceTab />,
        },
      ],
    },
  ],
})
