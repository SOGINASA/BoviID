import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, ArrowUpRight, Beef, Droplets, FileWarning, Milk, type LucideIcon } from 'lucide-react'
import { useCountUp } from '@/lib/motion'
import { useAuth } from '@/app/auth'
import { usePhone } from '@/mobile/useMedia'
import { HerdGroupsMobile } from './HerdGroupsMobile'
import { ButtonLink } from '@/ui/Button'
import { useHerdSummary } from '@/api/queries'
import type { HerdGroupRow } from '@/api/types'
import { ErrorState, PageHeader, Section, Skeleton } from '@/ui/States'
import { ShareBar, Table, Td, Th, THead, Tr } from '@/ui/Table'
import { Flag } from '@/ui/Tag'
import { cn } from '@/lib/cn'
import { EdIcon } from '@/ui/editorial'
import { count, date, monthLong, num } from '@/lib/format'
import { DisposalReasonsChart, MonthlyMilkChart } from './charts'
import { CullRiskPanel } from './CullRiskPanel'

type Col = {
  key: keyof HerdGroupRow
  title: string
  filter: string
  tone: 'accent' | 'ok' | 'warning' | 'danger'
}
const COLS: Col[] = [
  { key: 'pregnant', title: 'Стельные', filter: 'phys=pregnant', tone: 'ok' },
  { key: 'open', title: 'Яловые', filter: 'phys=open', tone: 'accent' },
  { key: 'inseminated', title: 'Осеменены без УЗИ', filter: 'phys=inseminated', tone: 'accent' },
  { key: 'on_treatment', title: 'На лечении', filter: 'phys=on_treatment', tone: 'danger' },
  { key: 'with_gaps', title: 'Пробелы', filter: 'gaps=1', tone: 'warning' },
]

function Stat({
  label,
  value,
  to,
  sub,
  icon: Icon,
  tone = 'accent',
  i,
}: {
  label: string
  value: React.ReactNode
  to?: string
  sub?: React.ReactNode
  icon: LucideIcon
  tone?: 'accent' | 'gold' | 'ok' | 'warning'
  i: number
}) {
  const chip = ({ accent: 'mint', gold: 'milk', ok: 'sage', warning: 'peach' } as const)[tone]
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <EdIcon tone={chip} size={44}>
          <Icon size={20} />
        </EdIcon>
        {to && (
          <ArrowUpRight
            size={18}
            className="text-faint transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-accent"
            aria-hidden
          />
        )}
      </div>
      <div className="mt-5 font-display text-[40px] font-semibold leading-none tracking-[-0.04em] text-ed-graphite phone:text-[32px]">
        {value}
      </div>
      <div className="mt-2 text-sm text-[#4d4d4d]">{label}</div>
      {sub && <div className="text-xs text-faint">{sub}</div>}
    </>
  )
  const cls = 'card enter group block min-w-0 p-5'
  return to ? (
    <Link to={to} className={cn(cls, 'card-hover')} style={{ '--i': i } as React.CSSProperties}>
      {body}
    </Link>
  ) : (
    <div className={cls} style={{ '--i': i } as React.CSSProperties}>
      {body}
    </div>
  )
}

function CountNum({ value, digits = 0 }: { value: number | null; digits?: number }) {
  const { n, ref } = useCountUp(value == null ? null : value * 10 ** digits, 900)
  return (
    <span ref={ref as React.RefObject<HTMLSpanElement>}>
      {value == null ? '—' : num(n / 10 ** digits, digits)}
    </span>
  )
}

export default function HerdPage() {
  const { can } = useAuth()
  const phone = usePhone()
  const q = useHerdSummary()
  const nav = useNavigate()
  const d = q.data

  return (
    <>
      <PageHeader
        title="Картина стада"
        mark="стада"
        sub={
          d
            ? `Состояние на ${date(d.as_of)}. Клик по числу открывает список животных.`
            : 'Состояние стада на дату данных'
        }
        actions={
          <>
            <ButtonLink to="/herd/groups" variant="secondary">
              Группы
            </ButtonLink>
            {can('repro:read') && (
              <ButtonLink to="/herd/reproduction" variant="soft">
                Быки и техники <ArrowRight size={16} aria-hidden />
              </ButtonLink>
            )}
          </>
        }
      />
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.isPending && <Skeleton className="h-[480px] w-full" />}
      {d && (
        <div className="space-y-6">
          <div className="grid grid-cols-4 gap-4 tablet:grid-cols-2 phone:gap-3">
            <Stat
              i={0}
              icon={Beef}
              label="голов в стаде"
              value={<CountNum value={d.totals.in_herd} />}
              to="/animals"
            />
            <Stat
              i={1}
              icon={Milk}
              tone="ok"
              label="дойных коров"
              value={<CountNum value={d.totals.lactating} />}
            />
            <Stat
              i={2}
              icon={Droplets}
              tone="gold"
              label="средний удой, кг · контрольная дойка"
              value={<CountNum value={d.totals.avg_milk_last_test} digits={1} />}
              sub={d.totals.last_test_month ? monthLong(d.totals.last_test_month) : null}
            />
            <Stat
              i={3}
              icon={FileWarning}
              tone="warning"
              label="с неполной историей"
              value={<CountNum value={d.totals.with_gaps} />}
              to="/herd/gaps"
            />
          </div>

          {(d.totals.alarms > 0 || d.totals.milk_withhold > 0) && (
            <div className="flex flex-wrap gap-2 text-base">
              {d.totals.milk_withhold > 0 && (
                <Link
                  to="/animals?milk_withhold=1"
                  className="rounded-full border border-[#f1c9c4] bg-danger-soft px-3.5 py-1.5 transition-transform hover:-translate-y-0.5"
                >
                  <Flag tone="danger">
                    Молоко не сдавать: {count(d.totals.milk_withhold, 'корова', 'коровы', 'коров')}
                  </Flag>
                </Link>
              )}
              {d.totals.alarms > 0 && (
                <Link
                  to="/animals?alarm=1"
                  className="rounded-full border border-[#f1c9c4] bg-danger-soft px-3.5 py-1.5 transition-transform hover:-translate-y-0.5"
                >
                  <Flag tone="danger">
                    Лейкоз, положительный результат: {count(d.totals.alarms, 'голова', 'головы', 'голов')}
                  </Flag>
                </Link>
              )}
            </div>
          )}

          {phone && <HerdGroupsMobile groups={d.groups} />}
          <Section
            className="phone:hidden"
            title="Группы и состояние"
            aside={<span className="text-sm text-muted">в производственном порядке</span>}
          >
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
                              className={cn(
                                'block w-full rounded-sm text-right hover:underline',
                                c.key === 'with_gaps' && 'text-warning',
                                c.key === 'on_treatment' && 'text-danger',
                              )}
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

          {can('disposal:read') && <CullRiskPanel />}

          <div className="grid grid-cols-2 gap-6 tablet:grid-cols-1">
            <Section
              title="Средний удой на корову по месяцам"
              aside={<span className="text-sm text-muted">кг, контрольные дойки</span>}
            >
              <div className="px-2 pb-2 pt-3">
                <MonthlyMilkChart data={d.monthly_milk} />
              </div>
            </Section>
            <Section
              title="Причины выбытия за 12 месяцев"
              aside={<span className="text-sm text-muted">без продажи бычков и племмолодняка</span>}
            >
              <div className="px-4 py-3">
                {d.disposal_reasons.length ? (
                  <DisposalReasonsChart data={d.disposal_reasons} />
                ) : (
                  <p className="text-muted">За 12 месяцев выбраковки не было</p>
                )}
              </div>
            </Section>
          </div>
        </div>
      )}
    </>
  )
}
