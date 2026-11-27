import { Link, useNavigate } from 'react-router-dom'
import { useHerdSummary } from '@/api/queries'
import type { HerdGroupRow } from '@/api/types'
import { ErrorState, PageHeader, Section, Skeleton } from '@/ui/States'
import { ShareBar, Table, Td, Th, THead, Tr } from '@/ui/Table'
import { Flag } from '@/ui/Tag'
import { cn } from '@/lib/cn'
import { count, date, kg, monthLong, num } from '@/lib/format'
import { DisposalReasonsChart, MonthlyMilkChart } from './charts'

type Col = { key: keyof HerdGroupRow; title: string; filter: string; tone: 'accent' | 'ok' | 'warning' | 'danger' }
const COLS: Col[] = [
  { key: 'pregnant', title: 'Стельные', filter: 'phys=pregnant', tone: 'ok' },
  { key: 'open', title: 'Яловые', filter: 'phys=open', tone: 'accent' },
  { key: 'inseminated', title: 'Осеменены без УЗИ', filter: 'phys=inseminated', tone: 'accent' },
  { key: 'on_treatment', title: 'На лечении', filter: 'phys=on_treatment', tone: 'danger' },
  { key: 'with_gaps', title: 'Пробелы', filter: 'gaps=1', tone: 'warning' },
]

function Stat({ label, value, to, sub }: { label: string; value: React.ReactNode; to?: string; sub?: React.ReactNode }) {
  const body = (
    <>
      <div className="text-2xl font-semibold leading-8">{value}</div>
      <div className="mt-1 text-sm text-muted">{label}</div>
      {sub && <div className="text-xs text-faint">{sub}</div>}
    </>
  )
  return (
    <div className="min-w-0 px-5 py-4 first:pl-0 tablet:px-4 tablet:first:pl-4">
      {to ? (
        <Link to={to} className="block rounded-sm hover:[&>div:first-child]:text-accent">
          {body}
        </Link>
      ) : (
        body
      )}
    </div>
  )
}

export default function HerdPage() {
  const q = useHerdSummary()
  const nav = useNavigate()
  const d = q.data

  return (
    <>
      <PageHeader
        title="Картина стада"
        sub={d ? `Состояние на ${date(d.as_of)}. Клик по числу открывает список животных.` : 'Состояние стада на дату данных'}
      />
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.isPending && <Skeleton className="h-[480px] w-full" />}
      {d && (
        <div className="space-y-6">
          <div className="grid grid-cols-4 divide-x divide-border border-y border-border tablet:grid-cols-2 tablet:divide-x-0 tablet:[&>*]:border-b tablet:[&>*]:border-border">
            <Stat label="голов в стаде" value={num(d.totals.in_herd)} to="/animals" />
            <Stat label="дойных коров" value={num(d.totals.lactating)} />
            <Stat
              label="средний удой, контрольная дойка"
              value={kg(d.totals.avg_milk_last_test)}
              sub={d.totals.last_test_month ? monthLong(d.totals.last_test_month) : null}
            />
            <Stat label="с неполной историей" value={num(d.totals.with_gaps)} to="/herd/gaps" />
          </div>

          {(d.totals.alarms > 0 || d.totals.milk_withhold > 0) && (
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-base">
              {d.totals.milk_withhold > 0 && (
                <Link to="/animals?milk_withhold=1" className="hover:underline">
                  <Flag tone="danger">Молоко не сдавать: {count(d.totals.milk_withhold, 'корова', 'коровы', 'коров')}</Flag>
                </Link>
              )}
              {d.totals.alarms > 0 && (
                <Link to="/animals?alarm=1" className="hover:underline">
                  <Flag tone="danger">Лейкоз, положительный результат: {count(d.totals.alarms, 'голова', 'головы', 'голов')}</Flag>
                </Link>
              )}
            </div>
          )}

          <Section title="Группы и состояние" aside={<span className="text-sm text-muted">в производственном порядке</span>}>
            <Table>
              <THead>
                <tr>
                  <Th>Группа</Th>
                  <Th numeric>Всего</Th>
                  {COLS.map((c) => (
                    <Th key={c.key} numeric>
                      {c.title}
                    </Th>
                  ))}
                </tr>
              </THead>
              <tbody>
                {d.groups.map((g) => (
                  <Tr key={g.name}>
                    <Td className="font-medium">
                      <Link className="hover:underline" to={`/animals?group=${encodeURIComponent(g.name)}`}>
                        {g.name}
                      </Link>
                    </Td>
                    <Td numeric className="font-medium">
                      {num(g.total)}
                    </Td>
                    {COLS.map((c) => {
                      const v = g[c.key] as number
                      return (
                        <Td key={c.key} numeric className="w-[14%] min-w-[96px]">
                          {v > 0 ? (
                            <button
                              type="button"
                              onClick={() => nav(`/animals?group=${encodeURIComponent(g.name)}&${c.filter}`)}
                              className={cn('block w-full rounded-sm text-right hover:underline', c.key === 'with_gaps' && 'text-warning', c.key === 'on_treatment' && 'text-danger')}
                              aria-label={`${g.name}: ${c.title.toLowerCase()} — ${v}`}
                            >
                              {num(v)}
                              <ShareBar value={v} total={g.total} tone={c.tone} />
                            </button>
                          ) : (
                            <span className="text-faint">·</span>
                          )}
                        </Td>
                      )
                    })}
                  </Tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-border-strong bg-sunken font-medium">
                  <Td>Итого</Td>
                  <Td numeric>{num(d.groups.reduce((s, g) => s + g.total, 0))}</Td>
                  {COLS.map((c) => (
                    <Td key={c.key} numeric>
                      {num(d.groups.reduce((s, g) => s + (g[c.key] as number), 0))}
                    </Td>
                  ))}
                </tr>
              </tfoot>
            </Table>
          </Section>

          <div className="grid grid-cols-2 gap-6 tablet:grid-cols-1">
            <Section title="Средний удой на корову по месяцам" aside={<span className="text-sm text-muted">кг, контрольные дойки</span>}>
              <div className="px-2 pb-2 pt-3">
                <MonthlyMilkChart data={d.monthly_milk} />
              </div>
            </Section>
            <Section title="Причины выбытия за 12 месяцев" aside={<span className="text-sm text-muted">без продажи бычков и племмолодняка</span>}>
              <div className="px-4 py-3">
                {d.disposal_reasons.length ? <DisposalReasonsChart data={d.disposal_reasons} /> : <p className="text-muted">За 12 месяцев выбраковки не было</p>}
              </div>
            </Section>
          </div>
        </div>
      )}
    </>
  )
}
