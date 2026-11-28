import { lazy, Suspense, useCallback, useRef, useState } from 'react'
import { ScanLine } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { AnimalCombobox } from '@/ui/Combobox'
import { useHotkey } from '@/lib/hooks'
import type { SearchHit } from '@/api/types'

const ScanDialog = lazy(() => import('@/features/scan/ScanDialog').then((m) => ({ default: m.ScanDialog })))

/** Search from any screen; `/` focuses it. Finds ИНЖ in any spelling (kz t1 …). */
export function GlobalSearch() {
  const ref = useRef<HTMLInputElement>(null)
  const nav = useNavigate()
  const [value, setValue] = useState<SearchHit | null>(null)
  const [scan, setScan] = useState(false)
  useHotkey(
    '/',
    useCallback((e: KeyboardEvent) => {
      e.preventDefault()
      ref.current?.focus()
    }, []),
  )
  return (
    <div className="flex w-full max-w-[500px] items-center gap-2">
      <div className="group relative min-w-0 flex-1">
        <label htmlFor="global-search" className="sr-only">
          Поиск животного
        </label>
        <AnimalCombobox
          id="global-search"
          ref={ref}
          value={value}
          onlyInHerd={false}
          placeholder="Инв. №, ИНЖ или кличка"
          onChange={(h) => {
            if (!h) return setValue(null)
            setValue(null)
            ref.current?.blur()
            nav(`/animals/${h.id}`)
          }}
        />
        <kbd
          aria-hidden
          className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-sm border border-border px-1.5 font-mono text-xs text-faint md:block group-focus-within:hidden"
        >
          /
        </kbd>
      </div>
      <button
        type="button"
        onClick={() => setScan(true)}
        aria-label="Сканировать бирку камерой"
        title="Сканировать бирку или QR выписки"
        className="grid h-11 w-11 shrink-0 place-items-center rounded border border-border-strong bg-surface text-ink transition-[background-color,border-color,transform] duration-150 hover:border-accent hover:text-accent active:scale-95 tablet:h-12 tablet:w-12"
      >
        <ScanLine size={20} aria-hidden />
      </button>
      {scan && (
        <Suspense fallback={null}>
          <ScanDialog open={scan} onOpenChange={setScan} />
        </Suspense>
      )}
    </div>
  )
}
