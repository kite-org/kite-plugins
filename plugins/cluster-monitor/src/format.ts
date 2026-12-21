export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes === 0) return '0 B'
  const sign = bytes < 0 ? '-' : ''
  const abs = Math.abs(bytes)
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB']
  const idx = Math.max(
    0,
    Math.min(Math.floor(Math.log(abs) / Math.log(1024)), units.length - 1)
  )
  const val = abs / 1024 ** idx
  const digits = idx === 0 ? (abs < 1 ? 1 : 0) : decimals
  return `${sign}${val.toFixed(digits)} ${units[idx]}`
}

export function formatBytesPerSec(bps: number): string {
  return `${formatBytes(bps)}/s`
}

export function formatCores(cores: number): string {
  if (!Number.isFinite(cores)) return '0'
  if (Math.abs(cores) < 1) {
    return `${Math.round(cores * 1000)}m`
  }
  return `${cores.toFixed(2)} cores`
}

export function formatCoresShort(cores: number): string {
  if (!Number.isFinite(cores)) return '0'
  if (Math.abs(cores) < 1) {
    return `${Math.round(cores * 1000)}m`
  }
  return `${cores.toFixed(2)}`
}

export function formatPercent(pct: number, decimals = 1): string {
  if (!Number.isFinite(pct)) return '0%'
  return `${pct.toFixed(decimals)}%`
}

export function formatRate(val: number, unit = '/s'): string {
  if (!Number.isFinite(val)) return `0${unit}`
  if (val >= 1000) return `${(val / 1000).toFixed(1)}k${unit}`
  if (val >= 10) return `${val.toFixed(1)}${unit}`
  return `${val.toFixed(2)}${unit}`
}

export function formatDurationMs(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0 ms'
  if (seconds < 0.001) return `${(seconds * 1e6).toFixed(0)} µs`
  if (seconds < 1) return `${(seconds * 1000).toFixed(1)} ms`
  return `${seconds.toFixed(2)} s`
}

export function formatTTL(seconds: number): string {
  if (!Number.isFinite(seconds)) return '-'
  if (seconds <= 0) return '0s'
  const days = Math.floor(seconds / 86400)
  if (days >= 1) return `${days}d`
  const hours = Math.floor(seconds / 3600)
  if (hours >= 1) return `${hours}h`
  return `${Math.floor(seconds / 60)}m`
}

export function formatInteger(val: number): string {
  if (!Number.isFinite(val)) return '0'
  return Math.round(val).toLocaleString()
}

export function formatTimeTick(unixSec: number, multiDay: boolean): string {
  const date = new Date(unixSec * 1000)
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  if (!multiDay) return `${hh}:${mm}`
  const mo = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  return `${mo}-${dd} ${hh}:${mm}`
}

export function formatFullTime(unixSec: number): string {
  const date = new Date(unixSec * 1000)
  const y = date.getFullYear()
  const mo = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  const ss = String(date.getSeconds()).padStart(2, '0')
  return `${y}-${mo}-${dd} ${hh}:${mm}:${ss}`
}
