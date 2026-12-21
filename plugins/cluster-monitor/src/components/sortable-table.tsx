import { useCallback, useMemo, useState } from 'react'
import { IconArrowDown, IconArrowsSort, IconArrowUp } from '@tabler/icons-react'

import styles from '../styles.module.css'

export type SortDirection = 'asc' | 'desc'

export interface SortState<K extends string> {
  key: K
  dir: SortDirection
}

export function useSortState<K extends string>(
  defaultKey: K,
  defaultDir: SortDirection = 'desc'
) {
  const [sort, setSort] = useState<SortState<K>>({
    key: defaultKey,
    dir: defaultDir,
  })

  const toggle = useCallback((key: K, initialDir: SortDirection = 'desc') => {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: initialDir }
    )
  }, [])

  return { sort, toggle }
}

export function sortRows<T, K extends string>(
  rows: readonly T[],
  sort: SortState<K>,
  getters: Record<K, (row: T) => string | number | boolean | null | undefined>
): T[] {
  const getter = getters[sort.key]
  const factor = sort.dir === 'asc' ? 1 : -1

  return [...rows].sort((a, b) => {
    const va = getter(a)
    const vb = getter(b)
    const aMissing = va === null || va === undefined || Number.isNaN(va)
    const bMissing = vb === null || vb === undefined || Number.isNaN(vb)
    if (aMissing && bMissing) return 0
    if (aMissing) return 1
    if (bMissing) return -1

    if (typeof va === 'string' && typeof vb === 'string') {
      return va.localeCompare(vb) * factor
    }
    return (Number(va) - Number(vb)) * factor
  })
}

export function useSortedRows<T, K extends string>(
  rows: readonly T[],
  sort: SortState<K>,
  getters: Record<K, (row: T) => string | number | boolean | null | undefined>
): T[] {
  return useMemo(() => sortRows(rows, sort, getters), [rows, sort, getters])
}

interface SortThProps<K extends string> {
  label: string
  sortKey: K
  sort: SortState<K>
  onToggle: (key: K, initialDir?: SortDirection) => void
  align?: 'left' | 'right'
  defaultDir?: SortDirection
}

export function SortTh<K extends string>({
  label,
  sortKey,
  sort,
  onToggle,
  align = 'left',
  defaultDir = 'desc',
}: SortThProps<K>) {
  const active = sort.key === sortKey
  const ariaSort = active
    ? sort.dir === 'asc'
      ? 'ascending'
      : 'descending'
    : 'none'

  return (
    <th
      aria-sort={ariaSort}
      className={align === 'right' ? styles.alignRight : undefined}
    >
      <button
        type="button"
        className={`${styles.sortBtn} ${
          align === 'right' ? styles.sortBtnRight : ''
        } ${active ? styles.sortBtnActive : ''}`}
        onClick={() => onToggle(sortKey, defaultDir)}
      >
        <span>{label}</span>
        {active ? (
          sort.dir === 'asc' ? (
            <IconArrowUp size={13} />
          ) : (
            <IconArrowDown size={13} />
          )
        ) : (
          <IconArrowsSort size={13} className={styles.sortIconIdle} />
        )}
      </button>
    </th>
  )
}
