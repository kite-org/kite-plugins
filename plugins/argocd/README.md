# Argo CD for Kite

See and operate [Argo CD](https://argo-cd.readthedocs.io) Applications from Kite: sync and health status, revisions, the last operation and its per-resource results, deployment history, and which Application manages a workload. Sync, refresh, and terminate operations without leaving Kite. The plugin uses Kite's current cluster, namespace selection, language, and appearance settings.

## Requirements

- A Kite installation matching `>=0.16.0` with access to the cluster where Argo CD's Applications live (the cluster running Argo CD).
- Argo CD with its CustomResourceDefinitions (API group `argoproj.io`, version `v1alpha1`). Written and tested against Argo CD 3; Argo CD 2 uses the same API version but is untested.
- Permission to view `applications`, `applicationsets`, and `appprojects` in `argoproj.io` in Kite. **Sync**, **Refresh**, **Hard refresh**, and **Terminate** require `patch` on `applications.argoproj.io`.

## How actions work

The plugin talks only to the Kubernetes API through Kite. It does not call Argo CD's API server, so it needs no Argo CD account or token, and the same actions work wherever the Applications are visible:

| Action       | Change to the Application                                                                    |
| ------------ | -------------------------------------------------------------------------------------------- |
| Refresh      | Sets the `argocd.argoproj.io/refresh: normal` annotation, which the controller removes.      |
| Hard refresh | Sets `argocd.argoproj.io/refresh: hard`, regenerating manifests without the cache.           |
| Sync         | Writes a sync `operation` without a revision, so every source syncs to its `targetRevision`. |
| Terminate    | Sets `status.operationState.phase: Terminating`, as Argo CD's API server does.               |

Sync uses the Application's sync options and retry strategy, and records the Kite user name as the initiator. The application controller still enforces the AppProject's restrictions.

**Argo CD RBAC does not apply to these actions.** Who can sync or refresh is decided by Kubernetes RBAC on `applications.argoproj.io` (through Kite's own permissions), not by Argo CD's `policy.csv`. Grant `patch` on Applications only to users who may sync them.

## Install

A Kite administrator can install the plugin from **Avatar → Plugin management**: select **Argo CD** in a catalog that provides it, or use **Install from file** with `argocd-<version>.tar.gz`.

Optionally, open **Configure** on the installed plugin and enter the Argo CD web URL (for example `https://argocd.example.com`) to show **Open in Argo CD** links.

## Pages

The **Argo CD** sidebar group contains:

| Page            | Information                                                                                                                                                 |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Applications    | Sync and health status, project, sources, synced revisions, destination, auto-sync policy, and last sync, with **Out of sync** and **Not healthy** filters. |
| ApplicationSets | Generators, generated Applications, and errors.                                                                                                             |
| Projects        | Description, source repositories, destinations, and how many Applications belong to each project.                                                           |

Application details include:

- **Overview:** failed operations and Application conditions, sync and health status, synced revisions, the last operation, the sync policy, each source with its target and synced revision, images, and external URLs.
- **Resources:** every managed resource with its sync status, pruning and hook markers, and sync wave (when any is set), linked to its page in Kite. **Needs attention** narrows the list to resources that are out of sync, need pruning, or cause the Application's health. Argo CD 3 keeps per-resource health outside the Application by default (`resourceHealthSource: appTree`); the resource Argo CD names as the reason for the Application's health (for example a DaemonSet that is still rolling out) is marked and listed first.
- **Last sync:** the last operation's result, scope (all or selected resources), revisions, initiator, and time, then the result of each resource, failures first.
- **History:** deployed revisions, who initiated each deployment, and how long it took. Argo CD records only successful full syncs there; when the latest operation was a partial sync or a dry run, the tab says so.
- **YAML** and **Events**.

## Managed resources

Resources that Argo CD tracks through the `argocd.argoproj.io/tracking-id` annotation (the default tracking method since Argo CD 3) get an **Argo CD** tab on their Kite detail pages: Deployments, StatefulSets, DaemonSets, CronJobs, Services, Ingresses, ConfigMaps, and PersistentVolumeClaims. The tab shows the managing Application, this resource's sync status, the Application's sync and health, the refresh and sync actions, and whether changes made in Kite are reverted (self-heal) or stay until the next sync.

The Deployment, StatefulSet, and DaemonSet lists get an **Argo CD** column with the managing Application and its health.
