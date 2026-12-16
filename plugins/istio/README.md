# Istio (Beta)

> **Beta Notice:** This plugin is currently in **beta**. Features, UI layouts, and write operations (including canary Deployment cloning, namespace injection toggling, and Istio CRD editing) are still under active testing and may change. Please evaluate it in a non-production cluster before using it on production workloads.

Day-2 Istio service mesh management inside Kite: control plane overview, namespace injection management, built-in config diagnostics, canary release workflows, dual-mode traffic topology, visual CRD configuration editors, and on-demand Envoy proxy inspection.

## Features

- **Mesh Overview & Diagnostics**: Control plane (`istiod` / `ztunnel`) health, Sidecar & Ambient coverage, one-click Namespace injection toggle, and built-in `istioctl analyze`-style validation (`IST0101`–`IST0125`).
- **Canary Releases**: Create, monitor, promote, roll back, and clean up weighted or header-based canary rollouts—either across existing versioned workloads or by cloning a single Deployment with a new image.
- **Traffic & Topology**: Interactive React Flow canvas supporting **Config Flow** (zero external dependencies, highlights broken subset/gateway links) and **Live Traffic** (auto-enabled when Prometheus is configured in Kite).
- **Unified Istio Config & Detail Editors**: Tabbed view across `VirtualService`, `DestinationRule`, `Gateway`, `PeerAuthentication`, `AuthorizationPolicy`, `ServiceEntry`, `Sidecar`, and `RequestAuthentication`, with read-first detail views and dialog editors for weights, header matching, timeouts, retries, fault injection, circuit breaking, subsets, and mTLS mode.
- **Native Resource Integration**:
  - `Services` detail → **Istio** tab: visual canary weight slider, one-click canary setup, RED metrics (when Prometheus is enabled), `DestinationRule` subsets/outlier detection, and readable `AuthorizationPolicy` rules.
  - `Pods` detail → **Istio Proxy** tab: SPIFFE identity, mTLS mode, on-demand Envoy `Routes` / `Clusters` / `Certs` / `xDS syncz` inspection via `execPodCommand`, and inline `istio-proxy` logs.
  - `Pods` & `Namespaces` lists → **Mesh** column (`Sidecar` / `Ambient`).

## Build and install

From the `kite-plugins` workspace root:

```sh
pnpm install
pnpm --filter 'istio...' run build
pnpm --filter istio run pack
```

Install `plugins/istio/istio-0.1.0.tar.gz` in Kite from **Plugin management → Install from file**, or develop live with:

```sh
pnpm --filter istio dev
```
