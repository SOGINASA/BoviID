import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useIssueCounts, useIssues, useResolveIssue } from '@/api/queries'
import type { ImportIssue, Role } from '@/api/types'
import { useAuth } from '@/app/auth'
import { useHotkey, useUrlState } from '@/lib/hooks'
import { Button } from '@/ui/Button'
import { Input, Select } from '@/ui/Field'
import { Empty, ErrorState, PageHeader, Skeleton } from '@/ui/States'
import { Tag } from '@/ui/Tag'
import { useToast } from '@/ui/Toast'
import { cn } from '@/lib/cn'
import { inv, num, PHYS_TITLE, STATUS_TITLE } from '@/lib/format'

const VET_SHEETS = ['Ветжурнал', 'Ветмероприятия']
/** Zootech: W on the whole import centre; vet: W on vet records only (spec role matrix). */
const canResolve = (role: Role, sheet: string) =>
  role === 'admin' || role === 'zootech' || (role === 'vet' && VET_SHEETS.includes(sheet))

type Mode = 'link' | 'inzh' | 'accept'
const COW_SHEETS = ['Контрольные дойки', 'Осеменения', 'Отёлы', 'Ветжурнал']
const modeOf = (code: string): Mode =>
  code === 'inzh_missing' || code === 'inzh_invalid'
    ? 'inzh'
    : [
          'twins_incomplete',
          'lactation_zero',
          'status_mismatch',
          'inzh_duplicate',
          'pregnant_no_calving',
        ].includes(code)
      ? 'accept'
      : 'link'

const ACCEPT_LABEL: Record<string, string> = {
  twins_incomplete: 'Принять: второй телёнок неизвестен',
  lactation_zero: 'Принять расчётный № лактации',
  status_mismatch: 'Верно по акту выбытия',
  inzh_duplicate: 'Разные животные — оставить обе записи',
  pregnant_no_calving: 'Стельность прервана без записи',
}

// Column order of the customer's sheets: the server stores the row as JSON, which keeps no key order.
const SHEET_COLUMNS: Record<string, string[]> = {
  Реестр: [
    'Инв. №',
    'ИНЖ',
    'Кличка',
    'Пол',
    'Порода',
    'Дата рождения',
    'Мать',
    'Отец',
    'Происхождение',
    'Номер страны происхождения',
    'Дата поступления',
    'Группа',
    'Статус',
    'Примечание',
  ],
  Осеменения: [
    'Дата',
    'Инв. №',
    'Бык',
    'Семя с заданным полом',
    'Техник',
    'Как выявили готовность',
    'Дата УЗИ',
    'Результат УЗИ',
  ],
  Отёлы: [
    'Дата отёла',
    'Инв. № коровы',
    '№ лактации',
    'Ход отёла',
    'Пол телёнка',
    'Вес телёнка, кг',
    'Инв. № телёнка',
    'Примечание',
  ],
  'Контрольные дойки': [
    'Animal ID',
    'Test date',
    'Milk (kg)',
    'Fat (%)',
    'Protein (%)',
    'SCC (x1000/ml)',
    'DIM',
  ],
  Ветжурнал: [
    'Дата',
    'Животное',
    'Диагноз',
    'Препарат',
    'Доза',
    'Способ введения',
    'Курс, дн.',
    'Ожидание по молоку, дн.',
    'Ветврач',
  ],
  Ветмероприятия: ['Дата', 'ИНЖ', 'Мероприятие', 'Препарат / метод', 'Серия', 'Результат'],
  Перемещения: ['Дата', 'Инв. №', 'Откуда', 'Куда', 'Основание'],
  Выбытие: ['Дата', 'ИНЖ', 'Инв. №', 'Вид выбытия', 'Причина', 'Живой вес, кг', 'Акт №'],
}

/** The source row as it looked in Excel: header cells + values, monospace grid. */
function RawRow({ issue }: { issue: ImportIssue }) {
  const order = SHEET_COLUMNS[issue.sheet] ?? []
  const rank = (k: string) => (order.includes(k) ? order.indexOf(k) : order.length)
  const cols = Object.entries(issue.raw).sort(([a], [b]) => rank(a) - rank(b))
  return (
    <div className="overflow-x-auto rounded border border-border">
      <table className="min-w-full border-collapse font-mono text-sm">
        <thead>
          <tr className="bg-sunken">
            <th className="border-r border-border px-2 py-1 text-right text-xs font-normal text-faint">#</th>
            {cols.map(([k]) => (
              <th
                key={k}
                className="whitespace-nowrap border-r border-border px-2 py-1 text-left text-xs font-medium text-muted last:border-r-0"
              >
                {k}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="bg-surface">
            <td className="border-r border-border px-2 py-1.5 text-right text-xs text-faint">{issue.row}</td>
            {cols.map(([k, v]) => (
              <td key={k} className="whitespace-nowrap border-r border-border px-2 py-1.5 last:border-r-0">
                {v == null || v === '' ? <span className="text-faint">∅</span> : String(v)}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  )
}

function Detail({ issue, onDone, role }: { issue: ImportIssue; onDone: () => void; role: Role }) {
  const resolve = useResolveIssue()
  const toast = useToast()
  const [pick, setPick] = useState<string | null>(
    issue.candidates[0]?.animal.id ?? issue.linked_animal?.id ?? null,
  )
  useEffect(
    () => setPick(issue.candidates[0]?.animal.id ?? issue.linked_animal?.id ?? null),
    [issue.id, issue.candidates, issue.linked_animal],
  )
  const allowed = canResolve(role, issue.sheet) && issue.status === 'open'

  const mode = modeOf(issue.code)
  const [inzh, setInzh] = useState('')
  const [inzhErr, setInzhErr] = useState<string>()
  useEffect(() => {
    setInzh('')
    setInzhErr(undefined)
  }, [issue.id])

  // rows of these sheets always describe a cow; elsewhere the reviewer states the sex
  const needsSex = !COW_SHEETS.includes(issue.sheet)
  const act = useCallback(
    (action: 'link' | 'create' | 'ignore' | 'set_inzh' | 'accept', sex?: 'female' | 'male') => {
      if (!allowed || resolve.isPending) return
      if (action === 'link' && !pick) return
      resolve.mutate(
        {
          id: issue.id,
          action,
          animal_id: action === 'link' ? pick! : undefined,
          value: action === 'set_inzh' ? inzh : undefined,
          sex: action === 'create' ? sex : undefined,
        },
        {
          onSuccess: (r) => {
            toast({ text: `${issue.sheet}, стр. ${issue.row}: ${r.resolution}`, tone: 'ok' })
            onDone()
          },
          onError: (e) => {
            const d = (e as { details?: Record<string, string> }).details
            if (d?.value) setInzhErr(d.value)
            else toast({ text: (e as Error).message, tone: 'danger' })
          },
        },
      )
    },
    [allowed, issue, pick, resolve, toast, onDone, inzh],
  )
  const primary = mode === 'link' ? 'link' : mode === 'inzh' ? 'set_inzh' : 'accept'
  useHotkey(
    '1',
    useCallback(() => mode !== 'inzh' && act(primary), [act, primary, mode]),
  )
  useHotkey(
    '2',
    useCallback(() => mode === 'link' && !needsSex && act('create'), [act, mode, needsSex]),
  )
  useHotkey(
    '3',
    useCallback(() => act('ignore'), [act]),
  )

  return (
    <div className="space-y-5">
      <div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          <span>
            {issue.sheet}, строка {issue.row}
          </span>
          <Tag
            tone={issue.severity === 'error' ? 'danger' : issue.severity === 'warning' ? 'warning' : 'info'}
          >
            {issue.severity === 'error'
              ? 'не сопоставлено'
              : issue.severity === 'warning'
                ? 'нужна проверка'
                : 'к сведению'}
          </Tag>
          {issue.status !== 'open' && <Tag tone="ok">{issue.resolution}</Tag>}
        </div>
        <h2 className="mt-1 text-xl">{issue.message}</h2>
      </div>
      <div>
        <div className="mb-1.5 text-sm font-medium text-muted">Исходная строка в Excel</div>
        <RawRow issue={issue} />
      </div>

      {issue.candidates.length > 0 && (
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-muted">
            Кандидаты{issue.candidates.length > 1 ? ` · ${issue.candidates.length}` : ''}
          </legend>
          <div className="space-y-2">
            {issue.candidates.map((c) => {
              const on = pick === c.animal.id
              return (
                <label
                  key={c.animal.id}
                  className={cn(
                    'flex cursor-pointer gap-3 rounded border px-4 py-3 transition-colors',
                    on
                      ? 'border-accent bg-accent-soft'
                      : 'border-border bg-surface hover:border-border-strong',
                    'has-[:focus-visible]:shadow-[var(--focus)]',
                  )}
                >
                  <input
                    type="radio"
                    name="cand"
                    className="sr-only"
                    checked={on}
                    onChange={() => setPick(c.animal.id)}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-3">
                      <span className="font-mono text-lg font-medium">{inv(c.animal.inv)}</span>
                      <span className="text-base">{c.animal.name ?? 'без клички'}</span>
                      <span className="text-sm text-muted">
                        {c.animal.status === 'in_herd'
                          ? `сейчас: ${c.animal.group ?? 'без группы'} · ${PHYS_TITLE[c.animal.phys].toLowerCase()}`
                          : `сейчас: ${STATUS_TITLE[c.animal.status].toLowerCase()}`}
                      </span>
                      <Link
                        to={`/animals/${c.animal.id}`}
                        target="_blank"
                        className="ml-auto text-sm text-accent hover:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        паспорт ↗
                      </Link>
                    </div>
                    {c.reasons.length > 0 && (
                      <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-sm">
                        {c.reasons.map((r) => (
                          <li
                            key={r}
                            className={cn(
                              'flex items-center gap-1.5',
                              /маловероятно/.test(r) ? 'text-warning' : 'text-ink',
                            )}
                          >
                            <span
                              aria-hidden
                              className={cn(
                                'h-1.5 w-1.5 rounded-full',
                                /маловероятно/.test(r) ? 'bg-warning' : 'bg-ok',
                              )}
                            />
                            {r}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </label>
              )
            })}
          </div>
        </fieldset>
      )}
      {!issue.candidates.length && issue.linked_animal && (
        <p className="text-base">
          Относится к{' '}
          <Link
            to={`/animals/${issue.linked_animal.id}`}
            className="font-mono font-medium text-accent hover:underline"
          >
            {inv(issue.linked_animal.inv)}
          </Link>{' '}
          {issue.linked_animal.name}
        </p>
      )}

      {allowed ? (
        <div className="space-y-3 border-t border-border pt-4">
          {mode === 'inzh' && (
            <form
              className="flex flex-wrap items-start gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                act('set_inzh')
              }}
            >
              <div className="w-[260px]">
                <label htmlFor="inzh" className="sr-only">
                  ИНЖ с ушной бирки
                </label>
                <Input
                  id="inzh"
                  value={inzh}
                  onChange={(e) => (setInzh(e.target.value), setInzhErr(undefined))}
                  placeholder="ИНЖ с бирки: KZT…"
                  className="font-mono"
                  invalid={!!inzhErr}
                  autoComplete="off"
                />
                {inzhErr && (
                  <p role="alert" className="mt-1 text-sm text-danger">
                    {inzhErr}
                  </p>
                )}
              </div>
              <Button
                type="submit"
                variant="primary"
                size="lg"
                pending={resolve.isPending}
                disabled={!inzh.trim()}
              >
                Присвоить ИНЖ
              </Button>
            </form>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {mode === 'link' && (
              <>
                <Button
                  variant="primary"
                  size="lg"
                  onClick={() => act('link')}
                  disabled={!pick}
                  pending={resolve.isPending}
                >
                  Это она <kbd className="ml-1 font-mono text-xs opacity-70">1</kbd>
                </Button>
                {needsSex ? (
                  <>
                    <Button size="lg" onClick={() => act('create', 'female')} disabled={resolve.isPending}>
                      Новое животное: тёлка
                    </Button>
                    <Button size="lg" onClick={() => act('create', 'male')} disabled={resolve.isPending}>
                      Новое животное: бычок
                    </Button>
                  </>
                ) : (
                  <Button size="lg" onClick={() => act('create')} disabled={resolve.isPending}>
                    Создать новое животное <kbd className="ml-1 font-mono text-xs text-faint">2</kbd>
                  </Button>
                )}
              </>
            )}
            {mode === 'accept' && (
              <Button variant="primary" size="lg" onClick={() => act('accept')} pending={resolve.isPending}>
                {ACCEPT_LABEL[issue.code] ?? 'Принять'}{' '}
                <kbd className="ml-1 font-mono text-xs opacity-70">1</kbd>
              </Button>
            )}
            <Button size="lg" variant="ghost" onClick={() => act('ignore')} disabled={resolve.isPending}>
              Пропустить <kbd className="ml-1 font-mono text-xs text-faint">3</kbd>
            </Button>
            <span className="ml-auto text-sm text-faint tablet:hidden">J / K — следующая / предыдущая</span>
          </div>
        </div>
      ) : issue.status === 'open' ? (
        <p className="border-t border-border pt-4 text-sm text-muted">
          Руководитель видит очередь только на чтение. Разбирают зоотехник и ветврач (ветзаписи).
        </p>
      ) : null}
    </div>
  )
}

const LIMIT = 100

export default function ReviewPage() {
  const { me } = useAuth()
  const { get, set } = useUrlState()
  const sheet = get('sheet')
  const code = get('code')
  const status = get('status') || 'open'
  const counts = useIssueCounts()
  const q = useIssues({ sheet, code, status, limit: LIMIT, offset: 0 })
  const items = q.data?.items ?? []
  const [cur, setCur] = useState(0)
  useEffect(() => setCur(0), [sheet, code, status])
  const issue = items[Math.min(cur, items.length - 1)]

  useHotkey(
    'j',
    useCallback(() => setCur((c) => Math.min(c + 1, items.length - 1)), [items.length]),
  )
  useHotkey(
    'k',
    useCallback(() => setCur((c) => Math.max(c - 1, 0)), []),
  )

  return (
    <>
      <PageHeader
        eyebrow={
          <Link to="/imports" className="hover:underline">
            ← Импорт
          </Link>
        }
        title="Очередь разбора"
        mark="разбора"
        tone="peach"
        sub="Записи, которые нельзя было привязать автоматически. Автоматически не склеиваем — решает человек."
      />
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="w-[220px]">
          <label htmlFor="r-sheet" className="sr-only">
            Лист
          </label>
          <Select id="r-sheet" value={sheet} onChange={(e) => set({ sheet: e.target.value })}>
            <option value="">Все листы</option>
            {counts.data?.by_sheet.map((s) => (
              <option key={s.sheet} value={s.sheet}>
                {s.sheet} · {s.count}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-[320px] tablet:w-full">
          <label htmlFor="r-code" className="sr-only">
            Тип проблемы
          </label>
          <Select id="r-code" value={code} onChange={(e) => set({ code: e.target.value })}>
            <option value="">Все типы проблем</option>
            {counts.data?.by_code.map((c) => (
              <option key={c.code} value={c.code}>
                {c.title} · {c.count}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-[180px]">
          <label htmlFor="r-status" className="sr-only">
            Статус
          </label>
          <Select
            id="r-status"
            value={status}
            onChange={(e) => set({ status: e.target.value === 'open' ? null : e.target.value })}
          >
            <option value="open">Ждут разбора</option>
            <option value="resolved">Разобраны</option>
            <option value="ignored">Пропущены</option>
          </Select>
        </div>
      </div>

      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      <div className="grid grid-cols-[340px_minmax(0,1fr)] items-start gap-6 tablet:grid-cols-1">
        <div className="max-h-[calc(100vh-260px)] overflow-y-auto card tablet:max-h-[320px]">
          {q.isPending && (
            <div className="space-y-3 p-4">
              {Array.from({ length: 8 }, (_, i) => (
                <Skeleton key={i} className="h-3" />
              ))}
            </div>
          )}
          {q.data && !items.length && (
            <Empty>{status === 'open' ? 'Очередь пуста — всё разобрано' : 'Записей нет'}</Empty>
          )}
          <ul role="listbox" aria-label="Записи">
            {items.map((it, i) => (
              <li key={it.id} role="option" aria-selected={i === cur}>
                <button
                  onClick={() => setCur(i)}
                  className={cn(
                    'block w-full border-b border-border px-4 py-2.5 text-left',
                    i === cur ? 'bg-accent-soft' : 'hover:bg-bg',
                  )}
                >
                  <div className="flex items-baseline justify-between gap-2 text-xs text-muted">
                    <span>
                      {it.sheet}, стр. {it.row}
                    </span>
                    {it.candidates.length > 0 && <span>{it.candidates.length} канд.</span>}
                  </div>
                  <div className="mt-0.5 line-clamp-2 text-sm text-ink">{it.message}</div>
                </button>
              </li>
            ))}
          </ul>
          {q.data && q.data.total > items.length && (
            <p className="px-4 py-2 text-xs text-faint">
              Показаны первые {num(items.length)} из {num(q.data.total)} — сузьте фильтром
            </p>
          )}
        </div>
        <div className="min-w-0 card p-5">
          {issue ? (
            <Detail issue={issue} role={me.user.role} onDone={() => q.refetch()} />
          ) : (
            q.data && <p className="text-muted">Выберите запись слева</p>
          )}
        </div>
      </div>
    </>
  )
}
