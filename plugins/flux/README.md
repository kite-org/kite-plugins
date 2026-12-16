# Flux CD

Monitor and manage [Flux CD](https://fluxcd.io) in Kite. The plugin adds a **Flux** sidebar group with a **Dashboard**, **Kustomizations**, and **Helm Releases**.

## Features

- See the number and status of Kustomizations, Helm releases, and sources (GitRepository, OCIRepository, HelmRepository, HelmChart, and Bucket) on one dashboard, with failures listed first.
- Read the latest status messages and Kubernetes events from the Flux controllers below the overview.
- Search and filter Kustomizations and Helm releases by namespace, status, source, and revision.
- Inspect conditions, dependencies, the objects a Kustomization manages, and the release history of a Helm release.
- Reconcile, suspend, and resume Kustomizations and Helm releases.
- Edit YAML, delete resources, and view Kite's operation history.

Sources link to Kite's standard custom resource pages.

## Status

| Status      | Meaning                                                                           |
| ----------- | --------------------------------------------------------------------------------- |
| Failed      | `Ready` is `False`, or `Stalled` is `True`. This includes unready dependencies.   |
| In progress | `Ready` is unknown or missing, or refers to an older version of the resource.     |
| Suspended   | `spec.suspend` is set. This takes precedence over every other status.             |
| Ready       | `Ready` is `True` for the current version of the resource.                        |
| No status   | Flux does not report a status, as is the case for HelmRepositories of type `oci`. |

## Requirements

- Kite 0.16.0 or later, with the plugin SDK's resource view support.
- Flux with the `kustomize.toolkit.fluxcd.io`, `helm.toolkit.fluxcd.io`, and `source.toolkit.fluxcd.io` CRDs. Kinds that are not installed are skipped.
- Kite permission to read the Flux resources and Events. Reconcile, suspend, and resume require update permission.

If a Kustomization or Helm release is itself managed through GitOps, Flux may revert a suspend or resume made here on its next reconciliation.

## Development

```sh
pnpm install
pnpm dev
```

Start Kite with the printed plugin URL:

```sh
PLUGIN_DEV_URL=http://localhost:5174/plugin.json ./kite
```
