import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  Baby,
  ClipboardCheck,
  FileSearch,
  FlaskConical,
  HeartCrack,
  Milk,
  MoonStar,
  Printer,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react'
import { useToday } from '@/api/queries'
import type { TodayList, TodayRow } from '@/api/types'
import { cn } from '@/lib/cn'
import { count, date, dayMonth, inv, num } from '@/lib/format'
import { InsetSection, ListRow } from '@/mobile/InsetList'
import { LargeTitle } from '@/mobile/LargeTitle'
import { ErrorState, Skeleton } from '@/ui/States'
import { EdIcon, Mark } from '@/ui/editorial'

const META: Partial<
  Record<
    TodayList['key'],
    { icon: LucideIcon; tone: 'danger' | 'gold' | 'accent' | 'ok' | 'warning' | 'info'; short: string }
  >
> = {
  milk_withhold: { icon: Milk, tone: 'danger', short: 'Молоко не сдавать' },
  dry_off: { icon: MoonStar, tone: 'gold', short: 'Запуск' },
  preg_check: { icon: ClipboardCheck, tone: 'accent', short: 'УЗИ' },
  calvings: { icon: Baby, tone: 'ok', short: 'Отёлы' },
  repeat_breeders: { icon: HeartCrack, tone: 'warning', short: 'Повторные осеменения' },
  high_scc: { icon: FlaskConical, tone: 'info', short: 'Сом. клетки' },
  overdue_tests: { icon: TriangleAlert, tone: 'warning', short: 'Исследования' },
  data_review: { icon: FileSearch, tone: 'info', short: 'Проверка данных' },
}

// tile icons are illustrative, so they take editorial tones; red stays only for the urgent milk tile
const ED_TONE = {
  danger: 'peach',
  gold: 'milk',
  accent: 'mint',
  ok: 'mint',
  warning: 'peach',
  info: 'sage',
} as const

const n = (v: unknown) => Number(v)
const d = (v: unknown) => (v ? dayMonth(String(v)) : '—')

/** One clear line per list kind — what the person needs to act on. */
function describe(list: TodayList, r: TodayRow): { sub: ReactNode; value: ReactNode; danger?: boolean } {
  const c = r.cells
  const has = (k: string) => c[k] != null && c[k] !== ''
  switch (list.key) {
    case 'milk_withhold':
      return {
        sub: `${c.drug} · ${String(c.diagnosis).toLowerCase()}`,
        value: <span className="font-medium text-danger">{`до ${d(c.until)}`}</span>,
        danger: true,
      }
    case 'dry_off':
      return {
        sub: `запуск ${d(c.dry_on)} · отёл ${d(c.calving)}`,
        value:
          n(c.left) < 0 ? (
            <span className="text-warning">−{-n(c.left)} дн.</span>
          ) : n(c.left) === 0 ? (
            'сегодня'
          ) : (
            `через ${n(c.left)} дн.`
          ),
      }
    case 'preg_check':
      return {
        sub: `осеменение ${d(c.inseminated)}${c.bull ? ` · ${c.bull}` : ''}`,
        value: <span className={c.overdue ? 'text-warning' : undefined}>{n(c.days)} дн.</span>,
      }
    case 'calvings':
      return {
        sub: `ожидается ${date(String(c.expected))}`,
        value:
          n(c.left) < 0 ? (
            <span className="text-warning">перехаживает</span>
          ) : n(c.left) === 0 ? (
            'сегодня'
          ) : (
            `через ${n(c.left)} дн.`
          ),
      }
    case 'repeat_breeders':
      return {
        sub:
          [has('last') && `последнее УЗИ ${d(c.last)}`, has('dim') && `${num(n(c.dim))} дн. доения`]
            .filter(Boolean)
            .join(' · ') || 'неудачные осеменения подряд',
        value: `${n(c.attempts)} неудач`,
      }
    case 'high_scc':
      return {
        sub: `сом. клетки ${num(n(c.prev))} → ${num(n(c.last))} тыс./мл${has('note') ? ` · ${c.note}` : ''}`,
        value: d(c.date),
      }
    case 'overdue_tests':
    case 'data_review':
      return { sub: String(c.what ?? ''), value: null }
    default:
      // unknown list from a newer API: show its cells in column order
      return {
        sub: list.columns
          .filter((col) => has(col.key))
          .map(
            (col) =>
              `${col.title ? col.title.toLowerCase() + ': ' : ''}${typeof c[col.key] === 'number' ? num(n(c[col.key])) : /^\d{4}-\d{2}-\d{2}$/.test(String(c[col.key])) ? dayMonth(String(c[col.key])) : c[col.key]}`,
          )
          .join(' · '),
        value: null,
      }
  }
}

function ListBlock({ list }: { list: TodayList }) {
  const [all, setAll] = useState(false)
  const rows = all ? list.rows : list.rows.slice(0, 5)
  return (
    <InsetSection
      id={list.key}
      header={
        <span className={cn(list.key === 'milk_withhold' && list.total > 0 && 'text-danger')}>
          {list.title} · {num(list.total)}
        </span>
      }
      aside={
        list.key === 'milk_withhold' && list.total > 0 ? (
          <Link
            to="/print/milk-list"
            target="_blank"
            className="flex items-center gap-1 text-[15px] text-accent active:opacity-50"
          >
            <Printer size={15} aria-hidden /> Лист
          </Link>
        ) : null
      }
      footer={
        list.total === 0
          ? undefined
          : list.key === 'milk_withhold'
            ? 'Срок посчитан при сохранении лечения: дата + курс + ожидание по молоку.'
            : undefined
      }
    >
      {list.total === 0 && <div className="px-4 py-3.5 text-[15px] text-muted">{list.empty}</div>}
      {rows.map((r, i) => {
        const x = describe(list, r)
        return (
          <ListRow
            key={r.animal_id}
            i={i}
            to={`/animals/${r.animal_id}`}
            leading={
              <span
                className={cn(
                  'w-[50px] font-mono text-[17px] font-semibold',
                  x.danger ? 'text-danger' : 'text-accent-ink',
                )}
              >
                {inv(r.inv)}
              </span>
            }
            title={[r.name, r.group].filter(Boolean).join(' · ') || 'без клички'}
            subtitle={x.sub}
            value={x.value}
          />
        )
      })}
      {list.total > 5 && (
        <button
          onClick={() => setAll(!all)}
          className="flex w-full items-center justify-center border-t border-[rgba(60,60,67,0.14)] py-3 text-[15px] text-accent transition-colors active:bg-[rgba(60,60,67,0.1)]"
        >
          {all ? 'Свернуть' : `Показать все ${num(list.total)}`}
        </button>
      )}
    </InsetSection>
  )
}

/** Phone «Сегодня»: widget tiles on top (tap → jump), then inset grouped lists. */
export function TodayMobile() {
  const q = useToday()
  const total = q.data?.lists.reduce((s, l) => s + l.total, 0) ?? 0
  return (
    <div>
      <LargeTitle
        text="Сегодня"
        sub={
          q.data
            ? `${date(q.data.as_of)} · ${count(total, 'задача', 'задачи', 'задач')}`
            : 'Дела на дату данных'
        }
      >
        <Mark>Сегодня</Mark>
      </LargeTitle>

      {q.isPending && (
        <div className="mt-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-[92px] rounded-[16px]" />
            ))}
          </div>
          <Skeleton className="h-48 rounded-[12px]" />
        </div>
      )}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} className="mt-4" />}

      {q.data && (
        <>
          <div className="mt-5 grid grid-cols-2 gap-3">
            {q.data.lists.map((l, i) => {
              const m = META[l.key] ?? { icon: FileSearch, tone: 'accent' as const, short: l.title }
              const Icon = m.icon
              const urgent = l.key === 'milk_withhold' && l.total > 0
              return (
                <a
                  key={l.key}
                  href={`#${l.key}`}
                  className={cn(
                    'enter flex min-h-[92px] flex-col justify-between rounded-[16px] p-3.5 shadow-[0_1px_2px_rgba(28,36,32,0.05)] ring-1 transition-transform duration-150 active:scale-[0.97]',
                    urgent
                      ? 'bg-danger text-white ring-transparent'
                      : 'bg-surface text-ed-graphite ring-[rgba(51,51,51,0.1)]',
                  )}
                  style={{ '--i': i } as React.CSSProperties}
                >
                  <span className="flex items-center justify-between">
                    {urgent ? (
                      <span className="grid h-[30px] w-[30px] place-items-center rounded-[8px] bg-[rgba(255,255,255,0.2)]">
                        <Icon size={18} />
                      </span>
                    ) : (
                      <EdIcon tone={ED_TONE[m.tone]} size={34}>
                        <Icon size={17} />
                      </EdIcon>
                    )}
                    <span className="font-display text-[28px] font-bold leading-none">{num(l.total)}</span>
                  </span>
                  <span
                    className={cn(
                      'mt-2 text-[13px] font-semibold leading-tight',
                      urgent ? 'text-white' : 'text-[#4d4d4d]',
                    )}
                  >
                    {m.short}
                  </span>
                </a>
              )
            })}
          </div>
          <div className="mt-7 space-y-7">
            {q.data.lists.map((l) => (
              <ListBlock key={l.key} list={l} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}
