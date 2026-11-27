import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

/**
 * List state lives in the URL (spec: filters, sort, page, tab are shareable).
 * Setting a param resets `page` unless the page itself is being changed.
 */
export function useUrlState() {
  const [sp, setSp] = useSearchParams()
  const get = useCallback((k: string) => sp.get(k) ?? '', [sp])
  const set = useCallback(
    (patch: Record<string, string | number | null | undefined>) => {
      setSp(
        (prev) => {
          const next = new URLSearchParams(prev)
          for (const [k, v] of Object.entries(patch)) {
            if (v === null || v === undefined || v === '') next.delete(k)
            else next.set(k, String(v))
          }
          if (!('page' in patch)) next.delete('page')
          return next
        },
        { replace: true },
      )
    },
    [setSp],
  )
  return { sp, get, set }
}

/** Global hotkeys outside inputs (`/` focuses search). */
export function useHotkey(key: string, fn: (e: KeyboardEvent) => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === key) fn(e)
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [key, fn])
}
