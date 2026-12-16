import { useMemo } from 'react'
import { useResources } from '@kite-dev/plugin-sdk/resources'

import {
  analyzeMesh,
  buildNamespaceStatuses,
  getControlPlaneSummary,
} from '../analyzer'
import {
  coreResources,
  istioResources,
  type AuthorizationPolicy,
  type Deployment,
  type DestinationRule,
  type IstioGateway,
  type IstioSidecar,
  type MeshDataSnapshot,
  type Namespace,
  type PeerAuthentication,
  type Pod,
  type RequestAuthentication,
  type Service,
  type ServiceEntry,
  type VirtualService,
} from '../resources'

export function useMeshData(options?: {
  namespace?: string
  refreshInterval?: number
}) {
  const ns = options?.namespace || '_all'
  const refreshInterval = options?.refreshInterval ?? 30000

  const namespaces = useResources<Namespace>(coreResources.namespaces, {
    refreshInterval,
  })
  const pods = useResources<Pod>(coreResources.pods, {
    namespace: ns,
    refreshInterval,
  })
  const services = useResources<Service>(coreResources.services, {
    namespace: ns,
    refreshInterval,
  })
  const deployments = useResources<Deployment>(coreResources.deployments, {
    namespace: ns,
    refreshInterval,
  })
  const virtualServices = useResources<VirtualService>(
    istioResources.virtualservices,
    { namespace: ns, refreshInterval }
  )
  const destinationRules = useResources<DestinationRule>(
    istioResources.destinationrules,
    { namespace: ns, refreshInterval }
  )
  const gateways = useResources<IstioGateway>(istioResources.gateways, {
    namespace: ns,
    refreshInterval,
  })
  const serviceEntries = useResources<ServiceEntry>(
    istioResources.serviceentries,
    { namespace: ns, refreshInterval }
  )
  const sidecars = useResources<IstioSidecar>(istioResources.sidecars, {
    namespace: ns,
    refreshInterval,
  })
  const peerAuthentications = useResources<PeerAuthentication>(
    istioResources.peerauthentications,
    { namespace: '_all', refreshInterval }
  )
  const authorizationPolicies = useResources<AuthorizationPolicy>(
    istioResources.authorizationpolicies,
    { namespace: ns, refreshInterval }
  )
  const requestAuthentications = useResources<RequestAuthentication>(
    istioResources.requestauthentications,
    { namespace: ns, refreshInterval }
  )

  const snapshot = useMemo<MeshDataSnapshot>(
    () => ({
      namespaces: namespaces.data ?? [],
      pods: pods.data ?? [],
      services: services.data ?? [],
      deployments: deployments.data ?? [],
      virtualServices: virtualServices.data ?? [],
      destinationRules: destinationRules.data ?? [],
      gateways: gateways.data ?? [],
      serviceEntries: serviceEntries.data ?? [],
      sidecars: sidecars.data ?? [],
      peerAuthentications: peerAuthentications.data ?? [],
      authorizationPolicies: authorizationPolicies.data ?? [],
      requestAuthentications: requestAuthentications.data ?? [],
    }),
    [
      namespaces.data,
      pods.data,
      services.data,
      deployments.data,
      virtualServices.data,
      destinationRules.data,
      gateways.data,
      serviceEntries.data,
      sidecars.data,
      peerAuthentications.data,
      authorizationPolicies.data,
      requestAuthentications.data,
    ]
  )

  const controlPlane = useMemo(
    () => getControlPlaneSummary(snapshot.pods, snapshot.namespaces),
    [snapshot.pods, snapshot.namespaces]
  )

  const namespaceStatuses = useMemo(
    () => buildNamespaceStatuses(snapshot, controlPlane.rootNamespace),
    [snapshot, controlPlane.rootNamespace]
  )

  const diagnostics = useMemo(
    () => analyzeMesh(snapshot, controlPlane.rootNamespace),
    [snapshot, controlPlane.rootNamespace]
  )

  const isLoading =
    namespaces.isLoading ||
    pods.isLoading ||
    services.isLoading ||
    virtualServices.isLoading

  const refetchAll = async () => {
    await Promise.allSettled([
      namespaces.refetch(),
      pods.refetch(),
      services.refetch(),
      deployments.refetch(),
      virtualServices.refetch(),
      destinationRules.refetch(),
      gateways.refetch(),
      serviceEntries.refetch(),
      sidecars.refetch(),
      peerAuthentications.refetch(),
      authorizationPolicies.refetch(),
      requestAuthentications.refetch(),
    ])
  }

  return {
    snapshot,
    controlPlane,
    namespaceStatuses,
    diagnostics,
    isLoading,
    refetchAll,
  }
}
