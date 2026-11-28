import { Link, useNavigate } from 'react-router-dom'
import { Printer } from 'lucide-react'
import { useToday } from '@/api/queries'
import { usePhone } from '@/mobile/useMedia'
import { TodayMobile } from './TodayMobile'
import type { TodayList } from '@/api/types'
import { useAuth } from '@/app/auth'
import { ButtonLink } from '@/ui/Button'
import { Empty, ErrorState, PageHeader, Section, Skeleton } from '@/ui/States'
import { Table, Td, Th, THead, Tr } from '@/ui/Table'
import { Tag } from '@/ui/Tag'
import { cn } from '@/lib/cn'
import { count, date, inv, num, ROLE_TITLE } from '@/lib/format'
import { getLang } from '@/i18n'

const PREVIEW = 10

function cell(v: string | number | null | undefined, key: string) {
  if (v == null || v === '')
    return key === 'note' || key === 'overdue' ? null : <span className="text-faint">—</span>
  if (typeof v === 'number') return num(v, Number.isInteger(v) ? 0 : 1)
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return date(v)
  if (key === 'overdue' || key === 'note') return <Tag tone="warning">{v}</Tag>
  return v
}

function TodayTable({ list, full }: { list: TodayList; full: boolean }) {
  const nav = useNavigate()
  const rows = full ? list.rows : list.rows.slice(0, PREVIEW)
  const danger = list.key === 'milk_withhold'
  return (
    <>
      <ul className="hidden divide-y divide-border phone:block">
        {rows.map((r) => (
          <li key={r.animal_id}>
            <Link
              to={`/animals/${r.animal_id}`}
              className="flex items-start gap-3 px-4 py-3 active:bg-sunken"
            >
              <span
                className={cn(
                  'min-w-[52px] font-mono text-lg font-medium',
                  danger ? 'text-danger' : 'text-accent-ink',
                )}
              >
                {inv(r.inv)}
              </span>
              <span className="min-w-0 flex-1 text-sm">
                <span className="block text-md text-ink">
                  {[r.name, r.group].filter(Boolean).join(' · ') || '—'}
                </span>
                <span className="mt-0.5 block text-muted">
                  {list.columns
                    .filter((c) => r.cells[c.key] != null && r.cells[c.key] !== '')
                    .map(
                      (c) =>
                        `${c.title ? c.title.toLowerCase() + ': ' : ''}${typeof r.cells[c.key] === 'number' ? num(r.cells[c.key] as number, Number.isInteger(r.cells[c.key]) ? 0 : 1) : /^\d{4}-\d{2}-\d{2}$/.test(String(r.cells[c.key])) ? date(String(r.cells[c.key])) : r.cells[c.key]}`,
                    )
                    .join(' · ')}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="phone:hidden">
        <Table>
          <THead sticky={false}>
            <tr>
              <Th className="w-20">Инв. №</Th>
              <Th>Кличка</Th>
              <Th>Группа</Th>
              {list.columns.map((c) => (
                <Th key={c.key} numeric={c.numeric}>
                  {c.title}
                </Th>
              ))}
            </tr>
          </THead>
          <tbody>
            {rows.map((r) => (
              <Tr key={r.animal_id} interactive onClick={() => nav(`/animals/${r.animal_id}`)}>
                <Td mono className={cn('text-base font-medium', danger && 'text-danger')}>
                  <Link
                    to={`/animals/${r.animal_id}`}
                    onClick={(e) => e.stopPropagation()}
                    className="hover:underline"
                  >
                    {inv(r.inv)}
                  </Link>
                </Td>
                <Td>{r.name ?? <span className="text-faint">—</span>}</Td>
                <Td className="text-muted">{r.group ?? '—'}</Td>
                {list.columns.map((c) => (
                  <Td
                    key={c.key}
                    numeric={c.numeric}
                    className={cn(danger && c.key === 'until' && 'font-medium text-danger')}
                  >
                    {cell(r.cells[c.key], c.key)}
                  </Td>
                ))}
              </Tr>
            ))}
          </tbody>
        </Table>
      </div>
    </>
  )
}

function ListSection({ list }: { list: TodayList }) {
  const more = list.total > PREVIEW
  const isMilk = list.key === 'milk_withhold'
  return (
    <Section
      id={list.key}
      className={cn(
        'scroll-mt-24',
        isMilk && list.total > 0 && 'border-[#f1c9c4] [&>div:first-child]:bg-danger-soft',
      )}
      marker={
        isMilk && list.total > 0 ? (
          <span aria-hidden className="pulse-dot h-2 w-2 shrink-0 rounded-full bg-danger text-danger" />
        ) : undefined
      }
      title={
        <span className="flex items-baseline gap-2">
          <span className={cn(isMilk && list.total > 0 && 'text-danger')}>{list.title}</span>
          <span className="text-base font-normal text-muted">{num(list.total)}</span>
        </span>
      }
      aside={
        isMilk && list.total > 0 ? (
          <ButtonLink to="/print/milk-list" target="_blank" size="sm" variant="secondary">
            <Printer size={16} aria-hidden /> Печать списка для доильного зала
          </ButtonLink>
        ) : null
      }
    >
      {list.total === 0 ? (
        <Empty>{list.empty}</Empty>
      ) : (
        <>
          <TodayTable list={list} full={false} />
          {more && (
            <details className="group border-t border-border">
              <summary className="flex h-10 cursor-pointer list-none items-center px-3 text-sm font-medium text-accent hover:underline group-open:hidden">
                все {num(list.total)} →
              </summary>
              <div className="border-t border-border">
                <TodayTable list={{ ...list, rows: list.rows.slice(PREVIEW) }} full />
              </div>
            </details>
          )}
        </>
      )}
    </Section>
  )
}

export default function TodayPage() {
  const phone = usePhone()
  if (phone) return <TodayMobile />
  return <TodayDesktop />
}

function TodayDesktop() {
  const { me } = useAuth()
  const q = useToday()
  const total = q.data?.lists.reduce((s, l) => s + l.total, 0) ?? 0

  return (
    <>
      <PageHeader
        title="Сегодня"
        mark="Сегодня"
        eyebrow={`${ROLE_TITLE[me.user.role]} · ${me.user.full_name}`}
        sub={
          q.data ? (
            <>
              {getLang() === 'kk'
                ? `${date(q.data.as_of)} — ${q.data.lists.length} тізімде ${num(total)} тапсырма`
                : `На ${date(q.data.as_of)} — ${count(total, 'задача', 'задачи', 'задач')} в ${count(q.data.lists.length, 'списке', 'списках', 'списках')}`}
            </>
          ) : (
            'Дела на дату данных'
          )
        }
      />
      {q.isPending && (
        <div className="space-y-6">
          {[0, 1].map((i) => (
            <div key={i} className="card p-4">
              <Skeleton className="w-56" />
              <div className="mt-4 space-y-3">
                {Array.from({ length: 4 }, (_, j) => (
                  <Skeleton key={j} className="h-3" />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && (
        <>
          <nav
            aria-label="Списки"
            className="-mx-4 mb-6 flex gap-2 overflow-x-auto px-4 pb-1 text-sm [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 [&>a]:shrink-0 [&>a]:whitespace-nowrap"
          >
            {q.data.lists.map((l) => (
              <a
                key={l.key}
                href={`#${l.key}`}
                className="enter inline-flex h-10 items-center gap-2 rounded-full border border-[rgba(51,51,51,0.18)] bg-surface pl-4 pr-1.5 text-ed-graphite transition-[background-color,border-color,color,transform] hover:-translate-y-0.5 hover:border-ed-graphite hover:bg-ed-graphite hover:text-ed-milk"
                style={{ '--i': q.data.lists.indexOf(l) } as React.CSSProperties}
              >
                {l.title}{' '}
                <span
                  className={cn(
                    'min-w-[28px] rounded-full px-2 text-center font-medium leading-7 tabular-nums',
                    l.key === 'milk_withhold' && l.total
                      ? 'bg-danger-soft text-danger'
                      : 'bg-ed-mint text-ed-graphite',
                  )}
                >
                  {num(l.total)}
                </span>
              </a>
            ))}
          </nav>
          <div className="space-y-6">
            {q.data.lists.map((l) => (
              <ListSection key={l.key} list={l} />
            ))}
          </div>
        </>
      )}
    </>
  )
}
