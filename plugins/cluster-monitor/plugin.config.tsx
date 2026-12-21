import { lazy } from 'react'
import { definePlugin } from '@kite-dev/plugin-sdk'
import { IconChartAreaLine } from '@tabler/icons-react'

import { label, translations } from './src/i18n'

const DashboardPage = lazy(() => import('./src/dashboard-page'))

export default definePlugin({
  i18n: translations,
  routes: [
    {
      id: 'dashboard',
      path: '',
      title: label('title'),
      element: <DashboardPage />,
    },
  ],
  menus: [
    {
      id: 'cluster-monitor',
      parent: 'core:application',
      label: label('title'),
      route: 'dashboard',
      icon: <IconChartAreaLine />,
    },
  ],
})
