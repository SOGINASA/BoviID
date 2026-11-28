import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown, Plus } from 'lucide-react'
import { cn } from '@/lib/cn'
import { t } from '@/i18n'

export interface SearchOption {
  value: string
  label: string
  /** quiet second line: bull code and breed, withdrawal days, number of animals */
  hint?: string
}

/**
 * Select with a search field (ARIA 1.2 combobox): type to filter, arrows + Enter, Esc closes.
 * With `allowCustom` a typed value that is not in the list can be added as is
 * («Добавить «…»») — used for a drug missing from the dictionary.
 */
export function SearchSelect({
  id,
  value,
  onChange,
  options,
  placeholder,
  allowCustom,
  invalid,
  describedBy,
  emptyText,
  className,
}: {
  id?: string
  value: string
  onChange: (value: string, option: SearchOption | null) => void
  options: SearchOption[]
  placeholder?: string
  allowCustom?: boolean
  invalid?: boolean
  describedBy?: string
  emptyText?: string
  className?: string
}) {
  const selected = options.find((o) => o.value === value) ?? null
  const shown = selected?.label ?? value
  const [text, setText] = useState(shown)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const listId = useId()
  const listRef = useRef<HTMLUListElement>(null)

  useEffect(() => setText(shown), [shown])

  const query = text.trim().toLowerCase()
  const filtering = open && query && query !== shown.toLowerCase()
  const hits = useMemo(
    () =>
      filtering ? options.filter((o) => `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(query)) : options,
    [filtering, options, query],
  )
  const custom =
    allowCustom && query && !options.some((o) => o.label.toLowerCase() === query) ? text.trim() : null
  const rows = hits.length + (custom ? 1 : 0)

  useEffect(() => setActive(0), [query])
  useEffect(() => {
    listRef.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const pick = (o: SearchOption | null, raw?: string) => {
    if (o) onChange(o.value, o)
    else if (raw) onChange(raw, null)
    setOpen(false)
  }
  const choose = (i: number) => (i < hits.length ? pick(hits[i]) : custom && pick(null, custom))

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setActive((a) => Math.min(a + 1, rows - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter' && open) {
      e.preventDefault()
      choose(active)
    } else if (e.key === 'Escape') {
      setOpen(false)
      setText(shown)
    }
  }

  return (
    <div className={cn('relative', className)}>
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        aria-activedescendant={open && rows ? `${listId}-${active}` : undefined}
        autoComplete="off"
        value={text}
        placeholder={placeholder ?? t('Выберите…')}
        onChange={(e) => {
          setText(e.target.value)
          setOpen(true)
        }}
        onClick={() => setOpen(true)}
        onFocus={(e) => {
          setOpen(true)
          e.currentTarget.select()
        }}
        onBlur={() => {
          setOpen(false)
          setText(shown)
        }}
        onKeyDown={onKey}
        className={cn(
          'h-11 w-full rounded-lg border border-border bg-surface pl-3.5 pr-10 text-md text-ink outline-none transition-[border-color,box-shadow] placeholder:text-faint hover:border-border-strong focus-visible:border-accent focus-visible:shadow-[0_0_0_3px_rgba(11,110,117,0.16)] tablet:h-12 phone:text-[17px]',
          invalid && 'border-danger',
        )}
      />
      <ChevronDown
        size={16}
        aria-hidden
        className={cn(
          'pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-muted transition-transform duration-200',
          open && 'rotate-180',
        )}
      />
      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-[calc(100%+6px)] z-40 max-h-72 overflow-y-auto rounded-lg border border-border bg-surface p-1.5 shadow-pop animate-[pop_180ms_var(--ease-out)]"
        >
          {hits.map((o, i) => (
            <li
              key={o.value}
              id={`${listId}-${i}`}
              data-i={i}
              role="option"
              aria-selected={o.value === value}
              onMouseDown={(e) => {
                e.preventDefault()
                pick(o)
              }}
              onMouseEnter={() => setActive(i)}
              className={cn(
                'flex min-h-10 cursor-pointer items-center gap-3 rounded-sm px-3 py-2 text-md',
                i === active && 'bg-accent-soft',
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate">{o.label}</span>
                {o.hint && <span className="block truncate text-sm text-muted">{o.hint}</span>}
              </span>
              {o.value === value && <Check size={16} aria-hidden className="shrink-0 text-accent" />}
            </li>
          ))}
          {custom && (
            <li
              id={`${listId}-${hits.length}`}
              data-i={hits.length}
              role="option"
              aria-selected={false}
              onMouseDown={(e) => {
                e.preventDefault()
                pick(null, custom)
              }}
              onMouseEnter={() => setActive(hits.length)}
              className={cn(
                'flex min-h-10 cursor-pointer items-center gap-2 rounded-sm px-3 py-2 text-md text-accent-ink',
                active === hits.length && 'bg-accent-soft',
                hits.length > 0 && 'mt-1 border-t border-border pt-2',
              )}
            >
              <Plus size={16} aria-hidden />
              {t('Добавить')} «{custom}»
            </li>
          )}
          {!rows && <li className="px-3 py-2.5 text-sm text-muted">{emptyText ?? t('Ничего не найдено')}</li>}
        </ul>
      )}
    </div>
  )
}
