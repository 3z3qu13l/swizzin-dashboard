import { useEffect, useMemo, useState } from 'react'

const read = () => {
  const s = getComputedStyle(document.documentElement)
  const v = (n: string) => s.getPropertyValue(`--${n}`).trim()
  return Object.fromEntries(['text', 'muted', 'line', 'surface', 'accent', 'cpu', 'mem', 'swap', 'warn', 'danger', 'info'].map((k) => [k, v(k)]))
}

/** Theme colors for the charts, updated when the theme changes. */
export function useThemeColors(): Record<string, string> {
  const [c, setC] = useState(read)
  useEffect(() => {
    const o = new MutationObserver(() => setC(read()))
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => o.disconnect()
  }, [])
  return c
}

/** Current time, refreshed every `everyMs`: keeps renders pure. */
export function useNow(everyMs = 5000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs)
    return () => clearInterval(t)
  }, [everyMs])
  return now
}

export type Sort<K extends string> = { key: K; desc: boolean } | null

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/**
 * `rows` sorted by the column the user picked, as they came until one is. `by` reads each column's
 * value (define it outside the component: it is a dependency of the sort); a first click sorts
 * ascending, or descending for the keys in `descFirst` (the largest first), a second click reverses
 * it. Ties keep their order.
 */
export function useSorted<T, K extends string>(rows: T[], by: Record<K, (row: T) => string | number>, descFirst: readonly NoInfer<K>[] = []) {
  const [sort, setSort] = useState<Sort<K>>(null)
  const sorted = useMemo(() => {
    if (!sort) return rows
    const value = by[sort.key]
    const dir = sort.desc ? -1 : 1
    return [...rows].sort((a, b) => {
      const x = value(a)
      const y = value(b)
      return dir * (typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y)))
    })
  }, [rows, by, sort])
  const toggle = (key: K) => setSort((s) => (s?.key === key ? { key, desc: !s.desc } : { key, desc: descFirst.includes(key) }))
  return { sorted, sort, toggle }
}

/** One page of `rows` and the props of its Pager. When the list shrinks, the page never stays past the end. */
export function usePaged<T>(rows: T[]) {
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(20)
  const pages = Math.max(1, Math.ceil(rows.length / perPage))
  const current = Math.min(page, pages)
  return {
    shown: rows.slice((current - 1) * perPage, current * perPage),
    reset: () => setPage(1),
    pager: { page: current, pages, onPage: setPage, total: rows.length, perPage, onPerPage: (n: number) => (setPerPage(n), setPage(1)) },
  }
}
