# External Secrets for Kite

See and operate [External Secrets Operator](https://external-secrets.io) (ESO) resources from Kite: which secrets are synced or failing, where each one comes from, which Secret it writes, and when it last synced. Request a sync without leaving Kite. The plugin uses Kite's current cluster, namespace selection, language, and appearance settings.

## Requirements

- A Kite installation matching `>=0.16.0` with access to the target cluster.
- External Secrets Operator and its CustomResourceDefinitions (API group `external-secrets.io`, version `v1`) installed in that cluster. See the [ESO getting started guide](https://external-secrets.io/latest/introduction/getting-started/).
- Permission to view the relevant resources in Kite. **Force sync** and YAML editing require `patch`/`update` on `externalsecrets.external-secrets.io`.

The plugin never reads or displays secret values. Secret pages only use the metadata Kite has already loaded.

## Install

A Kite administrator can install the plugin from **Avatar → Plugin management**: select **External Secrets** in a catalog that provides it, or use **Install from file** with `external-secrets-<version>.tar.gz`.

## Pages

The **External Secrets** sidebar group contains:

| Page                     | Information                                                                                                 |
| ------------------------ | ----------------------------------------------------------------------------------------------------------- |
| External Secrets         | Ready status and reason, stores and generators it reads from, target Secret, refresh mode, and last sync.   |
| Cluster External Secrets | Generated External Secret name, provisioned namespaces, and namespaces that failed with their reasons.      |
| Secret Stores            | Provider, validation status, capabilities, and the External Secrets that use the store, failing ones first. |
| Cluster Secret Stores    | The same across namespaces, plus the namespaces allowed to use the store.                                   |
| Push Secrets             | Source Secret, destination stores, update and deletion policies, pushed keys, and last sync.                |

Lists show how many resources are ready and failing, and **Failing only** narrows the list to resources whose `Ready` condition is `False`. Search covers names, namespaces, labels, status reasons and messages, store and generator names, target Secrets, secret keys, and remote keys.

Detail pages show an overview with the failure message (when there is one), conditions, YAML, and events. External Secret details list each `data` entry as secret key → remote key, property, and version, and each `dataFrom` entry with its source. Values are never shown.

Kite's Secret pages get an **External Secrets** tab that shows which External Secret writes the Secret, its sync status and a **Force sync** button, a warning that manual edits are overwritten, and any Push Secrets that publish the Secret.

## Force sync

**Force sync** sets the `force-sync` annotation to the current Unix time, the same as `kubectl annotate externalsecret <name> force-sync=$(date +%s) --overwrite`. ESO treats the annotation change as an update and fetches the values again.

ESO ignores annotation changes in two refresh modes, so the button is disabled there and explains why:

- `refreshPolicy: CreatedOnce`: the External Secret is synced only when created.
- `refreshPolicy: Periodic` (the default) with `refreshInterval: 0`: the External Secret is synced once and never again.

To sync such an External Secret again, change its `spec` (for example, set a refresh interval or `refreshPolicy: OnChange`).
