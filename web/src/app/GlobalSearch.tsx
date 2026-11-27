import { useCallback, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimalCombobox } from '@/ui/Combobox'
import { useHotkey } from '@/lib/hooks'
import type { SearchHit } from '@/api/types'

/** Search from any screen; `/` focuses it. Finds ИНЖ in any spelling (kz t1 …). */
export function GlobalSearch() {
  const ref = useRef<HTMLInputElement>(null)
  const nav = useNavigate()
  const [value, setValue] = useState<SearchHit | null>(null)
  useHotkey(
    '/',
    useCallback((e: KeyboardEvent) => {
      e.preventDefault()
      ref.current?.focus()
    }, []),
  )
  return (
    <div className="group relative w-full max-w-[440px]">
      <label htmlFor="global-search" className="sr-only">
        Поиск животного
      </label>
      <AnimalCombobox
        id="global-search"
        ref={ref}
        value={value}
        onlyInHerd={false}
        placeholder="Поиск: инв. №, ИНЖ, кличка"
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
  )
}
