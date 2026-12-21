# Kite Plugins

Plugins extend [Kite](https://kitehq.dev) with custom Kubernetes interfaces. They run inside Kite and use its existing APIs, authentication, and cluster context.

This repository contains the official plugins, the [plugin SDK](packages/plugin-sdk/README.md), and the [project creator](packages/create-plugin-sdk/README.md).

## What plugins can do

- Add custom pages, routes, and sidebar menus.
- Provide complete list and detail views for custom resources.
- Add columns to resource lists and tabs to resource details, including native Kubernetes resources.
- Reuse Kite's UI components, resource hooks, namespace selection, and localization.

## Available plugins

| Plugin                                                     | Description                                                                                                                |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| [Admission Policies](plugins/admission-policies/README.md) | List admission webhooks and admission policies in one table.                                                               |
| [Argo CD](plugins/argocd/README.md)                        | Follow and operate Argo CD Applications: sync and health status, history, managed resources, and sync and refresh actions. |
| [cert-manager](plugins/cert-manager/README.md)             | Manage certificates, issuers, certificate requests, and ACME resources.                                                    |
| [External Secrets](plugins/external-secrets/README.md)     | Follow External Secrets Operator sync status, secret stores and the secrets that use them, and force syncs.                |
| [Flux CD](plugins/flux/README.md)                          | Monitor and manage Flux CD Kustomizations, Helm releases, and sources.                                                     |
| [Gateway API](plugins/gateway-plugin/README.md)            | Manage Gateways, HTTPRoutes, BackendTLSPolicies, and ReferenceGrants.                                                      |
| [Resource Map](plugins/resource-map/README.md)             | Visualize Kubernetes resource relationships and health, grouped by namespace or node.                                      |

## Create a plugin

Create an independent project:

```sh
pnpm create @kite-dev/plugin-sdk plugins/my-plugin
cd plugins/my-plugin
pnpm install
```

Edit `plugin.config.tsx` and `src/` to define your pages, menus, and resource extensions.

To distribute the plugin, build and package it:

```sh
pnpm run build
pnpm run pack
```

## Developing a plugin

Run in the plugin directory:

```sh
pnpm dev
```

This runs `kite-plugin dev`, watches the existing Vite build, and serves its output. After the first successful build, the CLI prints:

```text
Plugin URL: http://localhost:5174/plugin.json
```

Start Kite with that address:

```sh
PLUGIN_DEV_URL=http://localhost:5174/plugin.json ./kite
```

## Documentation

- [Plugin overview](https://kitehq.dev/plugins/)
- [Quick start](https://kitehq.dev/plugins/quick-start)
- [API reference](https://kitehq.dev/plugins/api/plugin-config)
- [Localization](https://kitehq.dev/plugins/i18n)
- [Debugging](https://kitehq.dev/plugins/debugging)
- [Publishing](https://kitehq.dev/plugins/publishing)
