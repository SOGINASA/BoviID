import { Link } from 'react-router-dom'
import { useHerdGaps } from '@/api/queries'
import { useUrlState } from '@/lib/hooks'
import { Empty, ErrorState, PageHeader, Section } from '@/ui/States'
import { SkeletonRows, Table, Td, Th, THead, Tr } from '@/ui/Table'
import { Pagination } from '@/ui/Pagination'
import { Button } from '@/ui/Button'
import { cn } from '@/lib/cn'
import { inv, num } from '@/lib/format'

const LIMIT = 50

export default function GapsPage() {
  const { get, set } = useUrlState()
  const code = get('code')
  const page = Number(get('page') || 1)
  const q = useHerdGaps({ code, limit: LIMIT, offset: (page - 1) * LIMIT })
  const codes = q.data?.codes ?? []
  const items = q.data?.page.items ?? []

  return (
    <>
      <PageHeader
        eyebrow={
          <Link to="/herd" className="hover:underline">
            ← Стадо
          </Link>
        }
        title="Неполная история"
        mark="история"
        tone="peach"
        sub="Животные в стаде, у которых в истории есть пробелы или противоречия. Причина — в каждой строке."
      />
      <div className="grid grid-cols-[280px_minmax(0,1fr)] items-start gap-6 tablet:grid-cols-1">
        <nav aria-label="Причины" className="card py-1">
          <button
            onClick={() => set({ code: null })}
            className={cn(
              'flex w-full items-center justify-between px-4 py-2 text-left text-base hover:bg-sunken',
              !code && 'bg-accent-soft font-medium text-accent',
            )}
          >
            Все причины <span className="text-sm text-muted">{q.data ? num(q.data.total) : ''}</span>
          </button>
          {codes.map((c) => (
            <button
              key={c.code}
              onClick={() => set({ code: c.code })}
              className={cn(
                'flex w-full items-start justify-between gap-3 px-4 py-2 text-left text-base hover:bg-sunken',
                code === c.code && 'bg-accent-soft font-medium text-accent',
              )}
            >
              <span>{c.title}</span>
              <span className="pt-0.5 text-sm text-muted">{num(c.count)}</span>
            </button>
          ))}
        </nav>

        <Section
          title={
            code ? (codes.find((c) => c.code === code)?.title ?? 'Животные') : 'Все животные с пробелами'
          }
          aside={q.data && <span className="text-sm text-muted">{num(q.data.page.total)} гол.</span>}
        >
          {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} className="m-3" />}
          <Table>
            <THead>
              <tr>
                <Th className="w-20">Инв. №</Th>
                <Th>Кличка</Th>
                <Th>Группа</Th>
                <Th>Что не так</Th>
              </tr>
            </THead>
            <tbody>
              {q.isPending && <SkeletonRows cols={4} />}
              {items.map((a) => (
                <Tr key={a.id}>
                  <Td mono className="align-top text-base font-medium">
                    <Link to={`/animals/${a.id}?tab=log`} className="hover:underline">
                      {inv(a.inv)}
                    </Link>
                  </Td>
                  <Td className="align-top">{a.name ?? <span className="text-faint">—</span>}</Td>
                  <Td className="align-top text-muted">{a.group ?? '—'}</Td>
                  <Td>
                    <ul className="space-y-0.5 py-0.5">
                      {a.gaps
                        .filter((g) => !code || g.code === code)
                        .slice(0, 4)
                        .map((g, i) => (
                          <li key={i} className="text-sm">
                            <span
                              className="mr-2 inline-block h-1.5 w-1.5 -translate-y-0.5 rounded-full bg-warning"
                              aria-hidden
                            />
                            {g.text}
                          </li>
                        ))}
                      {a.gaps.filter((g) => !code || g.code === code).length > 4 && (
                        <li className="text-sm text-muted">
                          и ещё {a.gaps.filter((g) => !code || g.code === code).length - 4}
                        </li>
                      )}
                    </ul>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          {q.data && !items.length && (
            <Empty
              action={
                code ? (
                  <Button size="sm" onClick={() => set({ code: null })}>
                    Показать все причины
                  </Button>
                ) : undefined
              }
            >
              {code ? 'По этой причине пробелов нет' : 'У всех животных в стаде история полная'}
            </Empty>
          )}
          {q.data && (
            <Pagination
              total={q.data.page.total}
              limit={LIMIT}
              offset={q.data.page.offset}
              onPage={(p) => set({ page: p })}
            />
          )}
        </Section>
      </div>
    </>
  )
}
