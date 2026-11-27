import { Link, useNavigate } from 'react-router-dom'
import { Printer } from 'lucide-react'
import { useToday } from '@/api/queries'
import type { TodayList } from '@/api/types'
import { useAuth } from '@/app/auth'
import { ButtonLink } from '@/ui/Button'
import { Empty, ErrorState, PageHeader, Section, Skeleton } from '@/ui/States'
import { Table, Td, Th, THead, Tr } from '@/ui/Table'
import { Tag } from '@/ui/Tag'
import { cn } from '@/lib/cn'
import { count, date, inv, num, ROLE_TITLE } from '@/lib/format'

const PREVIEW = 10

function cell(v: string | number | null | undefined, key: string) {
  if (v == null || v === '') return <span className="text-faint">—</span>
  if (typeof v === 'number') return num(v)
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return date(v)
  if (key === 'overdue' || key === 'note') return <Tag tone="warning">{v}</Tag>
  return v
}

function TodayTable({ list, full }: { list: TodayList; full: boolean }) {
  const nav = useNavigate()
  const rows = full ? list.rows : list.rows.slice(0, PREVIEW)
  const danger = list.key === 'milk_withhold'
  return (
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
              <Link to={`/animals/${r.animal_id}`} onClick={(e) => e.stopPropagation()} className="hover:underline">
                {inv(r.inv)}
              </Link>
            </Td>
            <Td>{r.name ?? <span className="text-faint">—</span>}</Td>
            <Td className="text-muted">{r.group ?? '—'}</Td>
            {list.columns.map((c) => (
              <Td key={c.key} numeric={c.numeric} className={cn(danger && c.key === 'until' && 'font-medium text-danger')}>
                {cell(r.cells[c.key], c.key)}
              </Td>
            ))}
          </Tr>
        ))}
      </tbody>
    </Table>
  )
}

function ListSection({ list }: { list: TodayList }) {
  const more = list.total > PREVIEW
  const isMilk = list.key === 'milk_withhold'
  return (
    <Section
      id={list.key}
      className={cn(isMilk && list.total > 0 && 'border-l-[3px] border-l-danger')}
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
  const { me } = useAuth()
  const q = useToday()
  const total = q.data?.lists.reduce((s, l) => s + l.total, 0) ?? 0

  return (
    <>
      <PageHeader
        title="Сегодня"
        eyebrow={`${ROLE_TITLE[me.user.role]} · ${me.user.full_name}`}
        sub={
          q.data ? (
            <>
              На {date(q.data.as_of)} — {count(total, 'задача', 'задачи', 'задач')} в {count(q.data.lists.length, 'списке', 'списках', 'списках')}
            </>
          ) : (
            'Дела на дату данных'
          )
        }
      />
      {q.isPending && (
        <div className="space-y-6">
          {[0, 1].map((i) => (
            <div key={i} className="rounded border border-border bg-surface p-4">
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
          <nav aria-label="Списки" className="mb-5 flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {q.data.lists.map((l) => (
              <a key={l.key} href={`#${l.key}`} className="text-muted hover:text-ink">
                {l.title} <span className={cn('font-medium', l.key === 'milk_withhold' && l.total ? 'text-danger' : 'text-ink')}>{num(l.total)}</span>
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
