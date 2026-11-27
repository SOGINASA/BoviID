import { forwardRef, useEffect, useId, useState, type KeyboardEvent } from 'react'
import { Search, X } from 'lucide-react'
import { useSearch } from '@/api/queries'
import type { SearchHit } from '@/api/types'
import { cn } from '@/lib/cn'
import { inv } from '@/lib/format'
import { useDebounced } from '@/lib/hooks'

/** Text of a hit for suggestion rows: «1034 · Liesl · Дойное 1». */
export function hitLabel(h: Pick<SearchHit, 'inv' | 'name' | 'group'>) {
  return [inv(h.inv), h.name, h.group].filter(Boolean).join(' · ')
}

interface AnimalComboboxProps {
  value: SearchHit | null
  onChange: (hit: SearchHit | null) => void
  placeholder?: string
  autoFocus?: boolean
  invalid?: boolean
  id?: string
  describedBy?: string
  onlyInHerd?: boolean
  size?: 'md' | 'lg'
}

/** ARIA 1.2 combobox: type inv. № / ИНЖ (any spelling) / name, arrows + Enter. */
export const AnimalCombobox = forwardRef<HTMLInputElement, AnimalComboboxProps>(function AnimalCombobox(
  { value, onChange, placeholder = 'Инв. №, ИНЖ или кличка', autoFocus, invalid, id, describedBy, onlyInHerd = true, size = 'md' },
  ref,
) {
  const [text, setText] = useState(value ? hitLabel(value) : '')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const q = useDebounced(text, 150)
  const { data, isFetching } = useSearch(value ? '' : q)
  const hits = (data ?? []).filter((h) => !onlyInHerd || h.status === 'in_herd')
  const listId = useId()

  useEffect(() => setText(value ? hitLabel(value) : ''), [value])
  useEffect(() => setActive(0), [q])

  const pick = (h: SearchHit) => {
    onChange(h)
    setOpen(false)
  }

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setActive((a) => Math.min(a + 1, hits.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter' && open && hits[active]) {
      e.preventDefault()
      pick(hits[active])
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  const showList = open && !value && text.trim().length > 0

  return (
    <div className="relative">
      <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
      <input
        ref={ref}
        id={id}
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && hits[active] ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        autoFocus={autoFocus}
        autoComplete="off"
        spellCheck={false}
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          setText(e.target.value)
          setOpen(true)
          if (value) onChange(null)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={onKey}
        className={cn(
          'block w-full rounded border border-border-strong bg-surface pl-9 pr-9 text-base text-ink placeholder:text-faint',
          'focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-soft aria-[invalid=true]:border-danger',
          size === 'lg' ? 'h-12 text-lg' : 'h-10 tablet:h-12 tablet:text-lg',
          value && 'font-medium',
        )}
      />
      {(value || text) && (
        <button
          type="button"
          aria-label="Очистить"
          onClick={() => {
            onChange(null)
            setText('')
          }}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1.5 text-muted hover:bg-sunken hover:text-ink"
        >
          <X size={14} />
        </button>
      )}
      {showList && (
        <ul
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 top-full z-30 mt-1 max-h-80 overflow-y-auto rounded border border-border bg-surface py-1 shadow-pop"
        >
          {hits.length === 0 && (
            <li className="px-3 py-2 text-sm text-muted">{isFetching ? 'Ищем…' : 'Ничего не найдено. Проверьте номер или кличку.'}</li>
          )}
          {hits.map((h, i) => (
            <li
              key={h.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault()
                pick(h)
              }}
              onMouseEnter={() => setActive(i)}
              className={cn('flex cursor-pointer items-baseline gap-3 px-3 py-2 tablet:py-3', i === active && 'bg-sunken')}
            >
              <span className="w-14 shrink-0 font-mono font-medium">{inv(h.inv)}</span>
              <span className="min-w-0 flex-1 truncate">{h.name ?? <span className="text-faint">без клички</span>}</span>
              <span className="shrink-0 text-sm text-muted">{h.group ?? ''}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
})
