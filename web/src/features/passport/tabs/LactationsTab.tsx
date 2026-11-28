import { useMemo } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type DotProps,
  type TooltipProps,
} from 'recharts'
import { useLactations } from '@/api/queries'
import type { Lactation } from '@/api/types'
import { Empty, ErrorState, Section, Skeleton } from '@/ui/States'
import { Table, Td, Th, THead, Tr } from '@/ui/Table'
import { date, kg, num } from '@/lib/format'

const AXIS = { fontSize: 12, fill: 'var(--ink-muted)', fontFamily: 'var(--font-sans)' }

interface Pt {
  dim: number
  milk: number
  suspect: boolean
  date: string
  scc: number | null
  fat: number | null
  protein: number | null
  lac: number
}

function Tip({ active, payload }: TooltipProps<number, string>) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload as Pt
  return (
    <div className="card px-3 py-2 text-sm shadow-pop">
      <div className="text-muted">
        Лактация {p.lac} · {num(p.dim)} дн. доения · {date(p.date)}
      </div>
      <div className="mt-0.5 text-base font-medium">{kg(p.milk)}</div>
      <div className="text-xs text-muted">
        {[
          p.fat != null && `жир ${num(p.fat, 2)}`,
          p.protein != null && `белок ${num(p.protein, 2)}`,
          p.scc != null && `сом. кл. ${num(p.scc)} тыс./мл`,
        ]
          .filter(Boolean)
          .join(' · ')}
      </div>
      {p.suspect && <div className="mt-1 text-xs text-warning">Сомнительный замер — не входит в средние</div>}
    </div>
  )
}

/** Hollow dot for suspect measurements (99,9 / 0 kg). */
function SuspectDot(props: DotProps & { payload?: Pt }) {
  const { cx, cy, payload } = props
  if (!payload?.suspect || cx == null || cy == null) return null
  return <circle cx={cx} cy={cy} r={4} fill="var(--surface)" stroke="var(--warning)" strokeWidth={1.5} />
}

function Curves({ lacs }: { lacs: Lactation[] }) {
  const series = useMemo(
    () =>
      lacs
        .map((l) => ({
          lac: l.number,
          current: !l.end_date,
          pts: l.tests
            .filter((t) => t.milk_kg != null && t.dim <= 400)
            .map(
              (t): Pt => ({
                dim: t.dim,
                milk: t.suspect ? Math.min(t.milk_kg!, 60) : t.milk_kg!,
                suspect: t.suspect,
                date: t.date,
                scc: t.scc_k,
                fat: t.fat_pct,
                protein: t.protein_pct,
                lac: l.number,
              }),
            ),
        }))
        .reverse(),
    [lacs],
  )
  const last = series[series.length - 1]
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-muted">
        <span className="flex items-center gap-2">
          <span aria-hidden className="h-0.5 w-5 bg-ed-graphite" /> Лактация {last?.lac}
          {last?.current ? ' (текущая)' : ' (последняя)'}
        </span>
        {series.length > 1 && (
          <span className="flex items-center gap-2">
            <span aria-hidden className="h-0.5 w-5 bg-border-strong" /> Прошлые лактации
          </span>
        )}
        <span className="flex items-center gap-2">
          <span aria-hidden className="h-2.5 w-2.5 rounded-full border-[1.5px] border-warning" /> Сомнительный
          замер
        </span>
      </div>
      <div className="h-[280px]" role="img" aria-label="Удой по дням доения, по лактациям">
        <ResponsiveContainer>
          <LineChart margin={{ top: 8, right: 16, bottom: 16, left: -8 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              type="number"
              dataKey="dim"
              domain={[0, 'dataMax']}
              tick={AXIS}
              tickLine={false}
              axisLine={{ stroke: 'var(--border-strong)' }}
              label={{
                value: 'дни доения',
                position: 'insideBottomRight',
                offset: -8,
                style: { ...AXIS, fontSize: 12 },
              }}
              allowDuplicatedCategory={false}
            />
            <YAxis
              tick={AXIS}
              tickLine={false}
              axisLine={false}
              width={44}
              tickFormatter={(v: number) => num(v)}
            />
            <Tooltip content={<Tip />} cursor={{ stroke: 'var(--border-strong)' }} />
            {series.map((s) => {
              const isLast = s === last
              return (
                <Line
                  key={s.lac}
                  data={s.pts}
                  dataKey="milk"
                  name={`Лактация ${s.lac}`}
                  type="monotone"
                  stroke={isLast ? 'var(--ed-graphite)' : 'var(--border-strong)'}
                  strokeWidth={isLast ? 2 : 1.5}
                  dot={<SuspectDot />}
                  activeDot={{
                    r: 4,
                    stroke: 'var(--surface)',
                    strokeWidth: 2,
                    fill: isLast ? 'var(--ed-graphite)' : 'var(--ink-muted)',
                  }}
                  isAnimationActive={false}
                />
              )
            })}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

export function LactationsTab({ id }: { id: string }) {
  const q = useLactations(id)
  if (q.isPending) return <Skeleton className="h-80 w-full" />
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const lacs = q.data
  if (!lacs.length) return <Empty className="card">Отёлов не было — лактаций нет</Empty>
  return (
    <div className="space-y-6">
      <Section title="Лактации">
        <Table>
          <THead sticky={false}>
            <tr>
              <Th numeric className="w-12">
                №
              </Th>
              <Th>Отёл</Th>
              <Th>Окончание</Th>
              <Th numeric>Дней</Th>
              <Th numeric>Удой за 305 дн.</Th>
              <Th numeric>Пик</Th>
              <Th numeric>Ср. жир, %</Th>
              <Th numeric>Ср. белок, %</Th>
              <Th numeric>Дойки</Th>
            </tr>
          </THead>
          <tbody>
            {lacs.map((l) => (
              <Tr key={l.id}>
                <Td numeric className="font-medium">
                  {l.number}
                </Td>
                <Td>{date(l.start_date)}</Td>
                <Td className="text-muted">{l.end_date ? date(l.end_date) : 'идёт'}</Td>
                <Td numeric>{num(l.days)}</Td>
                <Td numeric className="font-medium">
                  {l.yield_305 != null ? `${num(l.yield_305)} кг` : '—'}
                  {l.yield_305 != null && !l.complete_305 && (
                    <span
                      className="ml-1 text-xs font-normal text-faint"
                      title="Лактация короче 305 дней — удой на текущий день"
                    >
                      на сегодня
                    </span>
                  )}
                </Td>
                <Td numeric>{kg(l.peak_kg)}</Td>
                <Td numeric>{num(l.avg_fat, 2)}</Td>
                <Td numeric>{num(l.avg_protein, 2)}</Td>
                <Td numeric className={l.tests.length === 0 ? 'text-warning' : undefined}>
                  {num(l.tests.length)}
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
        <p className="border-t border-border px-4 py-2 text-xs text-faint">
          Удой за 305 дней — интерполяция по контрольным дойкам. Сомнительные замеры (99,9 и 0 кг) в средние
          не входят.
        </p>
      </Section>
      <Section title="Удой по дням доения">
        <div className="px-3 py-3">
          <Curves lacs={lacs} />
        </div>
      </Section>
    </div>
  )
}
