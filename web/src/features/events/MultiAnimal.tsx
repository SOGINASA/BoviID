import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { X } from 'lucide-react'
import { useAnimal, useUndoEvent } from '@/api/queries'
import type { AnimalDetail, SearchHit } from '@/api/types'
import { ApiError } from '@/api/client'
import { AnimalCombobox } from '@/ui/Combobox'
import { Field } from '@/ui/Field'
import { useToast } from '@/ui/Toast'
import { count, inv } from '@/lib/format'
import { useT } from '@/i18n'

/**
 * Several animals for one event (treatment, pregnancy check, calving, movement): the same
 * record is written for each, one request per animal, so every animal gets its own history
 * line, audit entry and server-side checks. One chosen animal behaves exactly like before.
 */

export interface Done {
  id: string
  animal_id: string
  message: string
}

export function useSelectedAnimals(initialId: string | null) {
  const [hits, setHits] = useState<SearchHit[]>([])
  const first = hits[0]?.id ?? initialId ?? ''
  const detail = useAnimal(first)
  useEffect(() => {
    if (initialId && detail.data && !hits.length) {
      const a = detail.data
      setHits([
        {
          id: a.id,
          inv: a.inv,
          inzh: a.inzh,
          name: a.name,
          group: a.state.group,
          status: a.status,
          matched: 'inv',
        },
      ])
    }
  }, [initialId, detail.data, hits.length])
  const single = hits.length === 1
  return {
    hits,
    single,
    /** the one chosen animal (passport card, voice draft, hints) — only when exactly one */
    hit: single ? hits[0] : null,
    animal: single && first ? (detail.data ?? null) : null,
    add: (h: SearchHit) => setHits((xs) => (xs.some((x) => x.id === h.id) ? xs : [...xs, h])),
    remove: (id: string) => setHits((xs) => xs.filter((x) => x.id !== id)),
    keepOnly: (ids: string[]) => setHits((xs) => xs.filter((x) => ids.includes(x.id))),
    clear: () => setHits([]),
  }
}

export type Selection = ReturnType<typeof useSelectedAnimals>

/** Picker + chips. `row` renders per-animal fields (pregnancy result, calf) when several are chosen. */
export function AnimalsField({
  sel,
  error,
  autoFocus,
  label,
  row,
}: {
  sel: Selection
  error?: string
  autoFocus?: boolean
  label?: string
  row?: (h: SearchHit) => ReactNode
}) {
  const t = useT()
  return (
    <Field
      label={label ?? t('Животные')}
      error={error}
      hint={
        sel.hits.length > 1
          ? t('Запись сохранится для каждого животного отдельно')
          : t('Инв. №, ИНЖ в любом написании или кличка. Можно выбрать несколько')
      }
    >
      {(id, desc) => (
        <div className="space-y-2">
          {sel.hits.length > 0 && (
            <ul className="space-y-1.5" aria-label={t('Выбранные животные')}>
              {sel.hits.map((h) => (
                <li
                  key={h.id}
                  className="enter-fade flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[14px] border border-[rgba(51,51,51,0.14)] bg-surface py-1.5 pl-3 pr-1.5"
                >
                  <span className="font-mono text-base font-medium text-ed-graphite">{inv(h.inv)}</span>
                  <span className="text-sm">{h.name ?? t('без клички')}</span>
                  {h.group && <span className="text-sm text-muted">{h.group}</span>}
                  {row && sel.hits.length > 1 && (
                    <span className="ml-auto flex items-center gap-2">{row(h)}</span>
                  )}
                  <button
                    type="button"
                    onClick={() => sel.remove(h.id)}
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-danger-soft hover:text-danger ${row && sel.hits.length > 1 ? '' : 'ml-auto'}`}
                    aria-label={`${t('Убрать')} ${inv(h.inv)}`}
                  >
                    <X size={16} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <AnimalCombobox
            id={id}
            describedBy={desc}
            value={null}
            onChange={(h) => h && sel.add(h)}
            clearOnPick
            exclude={sel.hits.map((h) => h.id)}
            invalid={!!error}
            autoFocus={autoFocus}
            placeholder={sel.hits.length ? t('Добавить ещё животное') : undefined}
          />
          {sel.hits.length > 1 && (
            <div className="flex items-center justify-between text-sm text-muted">
              <span>{count(sel.hits.length, 'животное', 'животных', 'животных')}</span>
              <button type="button" onClick={sel.clear} className="text-accent hover:underline">
                {t('Очистить')}
              </button>
            </div>
          )}
        </div>
      )}
    </Field>
  )
}

export function AnimalLink({ a }: { a: AnimalDetail }) {
  const t = useT()
  return (
    <Link to={`/animals/${a.id}`} className="ml-auto text-accent hover:underline">
      {t('паспорт')} →
    </Link>
  )
}

/**
 * Writes one record per chosen animal. Succeeded animals leave the selection; failed ones stay
 * with the server's reason, so the person fixes and resubmits only those.
 */
export function useSaveForEach() {
  const toast = useToast()
  const undo = useUndoEvent()
  const nav = useNavigate()
  const t = useT()
  return async function saveForEach(
    sel: Selection,
    title: string,
    write: (h: SearchHit) => Promise<Done>,
    danger = false,
  ): Promise<{ ok: boolean; failed: string | null; single?: unknown }> {
    const done: Done[] = []
    const failed: { h: SearchHit; msg: string }[] = []
    for (const h of sel.hits) {
      try {
        done.push(await write(h))
      } catch (e) {
        if (sel.hits.length === 1) throw e // one animal: the form maps field errors as before
        failed.push({ h, msg: e instanceof ApiError ? e.message : t('Не удалось сохранить') })
      }
    }
    const undoAll = () =>
      Promise.all(done.map((d) => undo.mutateAsync(d.id))).then(
        () => toast({ text: t('Записи отменены'), tone: 'info' }),
        (e) => toast({ text: (e as Error).message, tone: 'danger' }),
      )
    if (done.length) {
      const text =
        done.length === 1 ? done[0].message : `${title}: ${t('записано на')} ${done.length} ${t('гол.')}`
      if (!failed.length) nav('/home')
      toast({ text, tone: danger ? 'danger' : 'ok', action: { label: t('Отменить'), onClick: undoAll } })
    }
    if (failed.length) {
      sel.keepOnly(failed.map((f) => f.h.id))
      return {
        ok: false,
        failed: failed.map((f) => `${inv(f.h.inv)}: ${f.msg}`).join('; '),
      }
    }
    sel.clear()
    return { ok: true, failed: null }
  }
}

/** Compact per-animal choice inside a chip row (pregnancy result, calf sex). */
export function RowChoice<T extends string>({
  value,
  onChange,
  options,
  label,
  invalid,
}: {
  value: T | undefined
  onChange: (v: T) => void
  options: { value: T; label: string }[]
  label: string
  invalid?: boolean
}) {
  return (
    <span
      role="radiogroup"
      aria-label={label}
      className={`inline-flex rounded-full p-0.5 ${invalid ? 'ring-2 ring-danger' : 'bg-sunken'}`}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`h-8 rounded-full px-3 text-sm transition-colors ${
            value === o.value ? 'bg-ed-graphite text-ed-milk' : 'text-muted hover:text-ed-graphite'
          }`}
        >
          {o.label}
        </button>
      ))}
    </span>
  )
}
