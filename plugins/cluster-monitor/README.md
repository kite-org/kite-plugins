# Cluster Monitor

Detailed Prometheus monitoring for [Kite](https://kitehq.dev), keeping Kite core lightweight while providing deep cluster, node, resource, and control plane visibility.

## Features

- **Cluster**: Real host CPU/memory utilization (`node-exporter` with cAdvisor fallback), pod status trend, CPU & memory allocation trends (Requests / Limits vs. Allocatable), network traffic, and disk I/O.
- **Nodes**: Sortable node overview table (click any row to switch the active node), CPU mode breakdown (`user`, `system`, `iowait`, `steal`), memory usage (`Used`, `Cached`, `Buffers`, `Available`), disk throughput & IOPS, network traffic & drops/errors, and a per-mountpoint filesystem table (excluding FUSE/network mounts by default with an optional toggle).
- **Resources**: Top 10 container diagnostics — CPU throttling (>1%), recent restarts & `OOMKilled`, CPU & memory Top 10 rankings (`Usage` / `Near Limit` / `Underutilized`), and a sortable namespace resource usage table.
- **Control Plane**: Live scrape-health filter pills (`All / API Server / etcd / Controller Manager / Scheduler / CoreDNS / Kubelet / kube-proxy`) with per-component charts, top APIs, workqueue backlog, and actionable scrape hints when targets are unreachable.

All nodes, namespaces, and pods link directly to their native Kite detail pages.

## Requirements

- Kite `>= 0.18.0` with a Prometheus data source configured for the target cluster.
- Your Kite role must allow cluster-wide Prometheus queries (`prometheus/get` with `namespaces: ["*"]` and no namespace exclusions):

```json
{
  "clusters": ["*"],
  "namespaces": ["*"],
  "resources": ["prometheus"],
  "verbs": ["get"]
}
```
