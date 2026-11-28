import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipProps,
} from 'recharts'
import { monthLong, monthShort, num } from '@/lib/format'

const AXIS = { fontSize: 12, fill: 'var(--ink-muted)', fontFamily: 'var(--font-sans)' }

function TipBox({ children }: { children: React.ReactNode }) {
  return <div className="card px-3 py-2 text-sm shadow-pop">{children}</div>
}

function MilkTip({ active, payload }: TooltipProps<number, string>) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload as { month: string; avg_kg: number; n: number }
  return (
    <TipBox>
      <div className="text-muted">{monthLong(p.month)}</div>
      <div className="mt-0.5 text-base font-medium">{num(p.avg_kg, 1)} кг на корову</div>
      <div className="text-xs text-faint">по {num(p.n)} контрольным дойкам</div>
    </TipBox>
  )
}

/** Average test-day milk per cow, by month (single series → no legend; title names it). */
export function MonthlyMilkChart({ data }: { data: { month: string; avg_kg: number; n: number }[] }) {
  return (
    <div className="h-[240px] w-full" role="img" aria-label="Средний удой на корову по месяцам">
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 12, right: 16, bottom: 0, left: -8 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="0" />
          <XAxis
            dataKey="month"
            tickFormatter={monthShort}
            tick={AXIS}
            tickLine={false}
            axisLine={{ stroke: 'var(--border-strong)' }}
            interval="preserveStartEnd"
            minTickGap={24}
          />
          <YAxis
            tick={AXIS}
            tickLine={false}
            axisLine={false}
            width={44}
            domain={[
              (min: number) => Math.floor((min - 1) / 5) * 5,
              (max: number) => Math.ceil((max + 1) / 5) * 5,
            ]}
            allowDecimals={false}
            tickCount={5}
            tickFormatter={(v: number) => num(v)}
          />
          <Tooltip
            content={<MilkTip />}
            cursor={{ stroke: 'var(--ed-graphite)', strokeWidth: 1, strokeDasharray: '3 3' }}
          />
          <defs>
            <linearGradient id="milk-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--ed-mint)" stopOpacity={0.85} />
              <stop offset="100%" stopColor="var(--ed-mint)" stopOpacity={0.1} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="avg_kg"
            stroke="var(--ed-graphite)"
            strokeWidth={2}
            fill="url(#milk-fill)"
            baseValue="dataMin"
            dot={false}
            activeDot={{ r: 4.5, fill: 'var(--ed-graphite)', stroke: 'var(--surface)', strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

function ReasonTip({ active, payload }: TooltipProps<number, string>) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload as { reason: string; count: number }
  return (
    <TipBox>
      <div className="text-muted">{p.reason}</div>
      <div className="mt-0.5 text-base font-medium">{num(p.count)} гол.</div>
    </TipBox>
  )
}

/** Sorted horizontal bars with direct value labels — no pie charts. */
export function DisposalReasonsChart({ data }: { data: { reason: string; count: number }[] }) {
  const rows = data.slice(0, 10)
  return (
    <div
      className="w-full"
      style={{ height: Math.max(120, rows.length * 30 + 16) }}
      role="img"
      aria-label="Причины выбытия за 12 месяцев"
    >
      <ResponsiveContainer>
        <BarChart
          data={rows}
          layout="vertical"
          margin={{ top: 4, right: 40, bottom: 4, left: 0 }}
          barCategoryGap={8}
        >
          <XAxis type="number" hide />
          <YAxis
            type="category"
            dataKey="reason"
            width={240}
            tick={{ ...AXIS, fill: 'var(--ink)', fontSize: 13 }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip content={<ReasonTip />} cursor={{ fill: 'var(--surface-sunken)' }} />
          <Bar
            dataKey="count"
            fill="var(--ed-sage)"
            radius={[0, 4, 4, 0]}
            maxBarSize={16}
            isAnimationActive={false}
            label={{ position: 'right', fill: 'var(--ink)', fontSize: 13, formatter: (v: number) => num(v) }}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
