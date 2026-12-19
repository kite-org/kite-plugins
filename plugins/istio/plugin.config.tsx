import { lazy } from 'react'
import { definePlugin } from '@kite-dev/plugin-sdk'
import {
  IconAdjustments,
  IconGitBranch,
  IconRoute,
  IconSailboat,
} from '@tabler/icons-react'

import {
  namespaceMeshColumns,
  podMeshColumns,
} from './src/components/mesh-columns'
import { label, translations } from './src/i18n'
import { istioResources } from './src/resources'

const MeshOverviewPage = lazy(() => import('./src/pages/mesh-overview'))
const CanaryReleasesPage = lazy(() => import('./src/pages/canary-releases'))
const TrafficTopologyPage = lazy(() => import('./src/pages/traffic-topology'))
const IstioConfigPage = lazy(() => import('./src/pages/istio-config'))
const VirtualServiceDetailPage = lazy(
  () => import('./src/pages/virtual-service-detail')
)
const DestinationRuleDetailPage = lazy(
  () => import('./src/pages/destination-rule-detail')
)
const PeerAuthenticationDetailPage = lazy(() =>
  import('./src/pages/security-gateway-detail').then((m) => ({
    default: m.PeerAuthenticationDetailPage,
  }))
)
const GatewayDetailPage = lazy(() =>
  import('./src/pages/security-gateway-detail').then((m) => ({
    default: m.GatewayDetailPage,
  }))
)
const AuthorizationPolicyDetailPage = lazy(() =>
  import('./src/pages/security-gateway-detail').then((m) => ({
    default: m.AuthorizationPolicyDetailPage,
  }))
)
const ServiceIstioTab = lazy(() => import('./src/components/service-istio-tab'))
const PodIstioTab = lazy(() => import('./src/components/pod-istio-tab'))

export default definePlugin({
  i18n: translations,
  routes: [
    {
      id: 'overview',
      path: '',
      title: label('nav.overview'),
      element: <MeshOverviewPage />,
    },
    {
      id: 'canary',
      path: 'canary',
      title: label('nav.canary'),
      element: <CanaryReleasesPage />,
    },
    {
      id: 'topology',
      path: 'topology',
      title: label('nav.topology'),
      element: <TrafficTopologyPage />,
    },
    {
      id: 'config',
      path: 'config',
      title: label('nav.config'),
      element: <IstioConfigPage />,
    },
  ],
  menus: [
    {
      id: 'istio',
      label: label('nav.group'),
      order: 45,
    },
    {
      id: 'overview',
      parent: 'istio:istio',
      label: label('nav.overview'),
      route: 'overview',
      icon: <IconSailboat />,
      order: 1,
    },
    {
      id: 'canary',
      parent: 'istio:istio',
      label: label('nav.canary'),
      route: 'canary',
      icon: <IconGitBranch />,
      order: 2,
    },
    {
      id: 'topology',
      parent: 'istio:istio',
      label: label('nav.topology'),
      route: 'topology',
      icon: <IconRoute />,
      order: 3,
    },
    {
      id: 'config',
      parent: 'istio:istio',
      label: label('nav.config'),
      route: 'config',
      icon: <IconAdjustments />,
      order: 4,
    },
  ],
  resources: [
    {
      ...istioResources.virtualservices,
      detail: <VirtualServiceDetailPage />,
    },
    {
      ...istioResources.destinationrules,
      detail: <DestinationRuleDetailPage />,
    },
    {
      ...istioResources.gateways,
      detail: <GatewayDetailPage />,
    },
    {
      ...istioResources.peerauthentications,
      detail: <PeerAuthenticationDetailPage />,
    },
    {
      ...istioResources.authorizationpolicies,
      detail: <AuthorizationPolicyDetailPage />,
    },
    {
      group: '',
      resource: 'pods',
      columns: podMeshColumns,
      tabs: [
        {
          id: 'istio-proxy',
          label: label('tabs.podIstio'),
          order: 30,
          element: <PodIstioTab />,
        },
      ],
    },
    {
      group: '',
      resource: 'services',
      tabs: [
        {
          id: 'istio',
          label: label('tabs.serviceIstio'),
          order: 30,
          element: <ServiceIstioTab />,
        },
      ],
    },
    {
      group: '',
      resource: 'namespaces',
      columns: namespaceMeshColumns,
    },
  ],
})
