import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import * as RD from '@radix-ui/react-dialog'
import { Clock, ScanLine, Search, X } from 'lucide-react'
import { useSearch } from '@/api/queries'
import type { SearchHit } from '@/api/types'
import { useDebounced } from '@/lib/hooks'
import { inv, STATUS_TITLE } from '@/lib/format'
import { InsetSection, ListRow } from './InsetList'
import { haptic } from './haptics'

const KEY = 'boviid.recent-search'
type Recent = Pick<SearchHit, 'id' | 'inv' | 'name' | 'group'>

function loadRecent(): Recent[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Recent[]
  } catch {
    return []
  }
}
function saveRecent(h: Recent) {
  try {
    const next = [h, ...loadRecent().filter((r) => r.id !== h.id)].slice(0, 6)
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    /* private mode — recents are a convenience only */
  }
}

/** Full-screen search (iOS Spotlight / Mail search): field + «Отменить», recents, results. */
export function SearchScreen({
  open,
  onOpenChange,
  onScan,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  onScan: () => void
}) {
  const nav = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState('')
  const dq = useDebounced(q, 140)
  const { data, isFetching } = useSearch(dq)
  const [recent, setRecent] = useState<Recent[]>([])

  useEffect(() => {
    if (open) {
      setRecent(loadRecent())
      setQ('')
    }
  }, [open])

  const go = (h: Recent) => {
    saveRecent(h)
    haptic.tick()
    onOpenChange(false)
    nav(`/animals/${h.id}`)
  }

  const hits = dq ? (data ?? []) : []
  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      <RD.Portal>
        <RD.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            // focus synchronously inside the tap → iOS opens the keyboard
            e.preventDefault()
            input.current?.focus()
          }}
          className="fixed inset-0 z-50 flex flex-col bg-bg outline-none data-[state=closed]:animate-[fade_160ms_ease-in_reverse_both] data-[state=open]:animate-[search-in_320ms_cubic-bezier(0.32,0.72,0,1)]"
        >
          <RD.Title className="sr-only">Поиск животного</RD.Title>
          <div className="flex items-center gap-2 px-4 pb-2 pt-[calc(env(safe-area-inset-top)+10px)]">
            <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-[10px] bg-[rgba(118,118,128,0.12)] px-2.5 ring-accent transition-shadow focus-within:ring-2">
              <Search size={18} className="shrink-0 text-muted" aria-hidden />
              <input
                ref={input}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                type="search"
                inputMode="search"
                enterKeyHint="search"
                autoComplete="off"
                spellCheck={false}
                placeholder="Инв. №, ИНЖ или кличка"
                aria-label="Инв. №, ИНЖ или кличка"
                className="min-w-0 flex-1 bg-transparent text-[17px] text-ink outline-none placeholder:text-faint focus-visible:shadow-none [&::-webkit-search-cancel-button]:hidden"
                onKeyDown={(e) => e.key === 'Enter' && hits[0] && go(hits[0])}
              />
              {q && (
                <button
                  onClick={() => setQ('')}
                  aria-label="Очистить"
                  className="grid h-6 w-6 place-items-center rounded-full bg-[rgba(60,60,67,0.3)] text-white"
                >
                  <X size={13} strokeWidth={3} />
                </button>
              )}
            </label>
            <RD.Close className="h-10 px-1 text-[17px] text-accent transition-opacity active:opacity-50">
              Отменить
            </RD.Close>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(env(safe-area-inset-bottom)+24px)] pt-3">
            {!dq && (
              <div className="space-y-6">
                <button
                  onClick={() => {
                    onOpenChange(false)
                    setTimeout(onScan, 150)
                  }}
                  className="flex w-full items-center gap-3 rounded-[12px] bg-accent px-4 py-3.5 text-left text-white shadow-[0_8px_20px_-10px_rgba(11,110,117,0.8)] transition-transform active:scale-[0.98]"
                >
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-[rgba(255,255,255,0.16)]">
                    <ScanLine size={22} />
                  </span>
                  <span>
                    <span className="block text-[17px] font-semibold">Сканировать бирку</span>
                    <span className="block text-[13px] text-[#cfe7e5]">QR выписки или штрихкод ИНЖ</span>
                  </span>
                </button>
                {recent.length > 0 && (
                  <InsetSection
                    header="Недавние"
                    aside={
                      <button
                        className="text-[15px] text-accent"
                        onClick={() => {
                          try {
                            localStorage.removeItem(KEY)
                          } catch {
                            /* ignore */
                          }
                          setRecent([])
                        }}
                      >
                        Очистить
                      </button>
                    }
                  >
                    {recent.map((r, i) => (
                      <ListRow
                        key={r.id}
                        i={i}
                        onClick={() => go(r)}
                        leading={<Clock size={18} className="text-faint" />}
                        title={
                          <>
                            <span className="font-mono font-medium">{inv(r.inv)}</span>{' '}
                            {r.name && <span className="text-muted">· {r.name}</span>}
                          </>
                        }
                        value={<span className="text-[15px]">{r.group ?? ''}</span>}
                      />
                    ))}
                  </InsetSection>
                )}
                <p className="px-4 text-center text-[13px] text-faint">
                  ИНЖ можно вводить в любом написании: «kz t1 49332680» найдёт KZT149332680.
                </p>
              </div>
            )}

            {dq && (
              <InsetSection
                header={isFetching && !hits.length ? 'Ищем…' : hits.length ? 'Животные' : undefined}
              >
                {hits.map((h, i) => (
                  <ListRow
                    key={h.id}
                    i={i}
                    onClick={() => go(h)}
                    leading={
                      <span className="w-[52px] font-mono text-[17px] font-semibold text-accent-ink">
                        {inv(h.inv)}
                      </span>
                    }
                    title={h.name ?? 'без клички'}
                    subtitle={
                      <>
                        {h.status === 'in_herd' ? (h.group ?? 'без группы') : STATUS_TITLE[h.status]}
                        {h.inzh && <span className="font-mono text-[13px]"> · {h.inzh}</span>}
                      </>
                    }
                  />
                ))}
                {!isFetching && !hits.length && (
                  <div className="px-4 py-6 text-center text-[15px] text-muted">
                    Ничего не найдено. Проверьте номер или кличку.
                  </div>
                )}
              </InsetSection>
            )}
          </div>
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  )
}
