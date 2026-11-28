import { Link } from 'react-router-dom'
import type { CSSProperties } from 'react'
import { useReproAnalytics } from '@/api/queries'
import type { ReproStat } from '@/api/types'
import { useUrlState } from '@/lib/hooks'
import { cn } from '@/lib/cn'
import { date, num, pct } from '@/lib/format'
import { ErrorState, PageHeader, Section, Skeleton } from '@/ui/States'

/** Verdict only when the 95% interval clears the herd average — no conclusions from noise. */
function verdict(s: ReproStat, herd: number): 'above' | 'below' | 'same' {
  if (s.ci_low > herd) return 'above'
  if (s.ci_high < herd) return 'below'
  return 'same'
}

const pp = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : '±'}${num(Math.abs(x * 100), 0)} п.п.`

function StatRows({ rows, herd, scaleMax }: { rows: ReproStat[]; herd: number; scaleMax: number }) {
  const x = (v: number) => `${Math.min(100, (v / scaleMax) * 100)}%`
  return (
    <ul className="divide-y divide-border">
      {rows.map((s, i) => {
        const v = verdict(s, herd)
        return (
          <li
            key={s.key}
            className="enter grid grid-cols-[minmax(0,220px)_minmax(0,1fr)_112px] items-center gap-x-5 gap-y-2 px-5 py-3.5 phone:grid-cols-[minmax(0,1fr)_auto]"
            style={{ '--i': i } as CSSProperties}
            title={`${s.label}: ${num(s.pregnant)} стельных из ${num(s.n)} осеменений с УЗИ. 95% интервал: ${pct(s.ci_low * 100)}–${pct(s.ci_high * 100)}`}
          >
            <div className="min-w-0">
              <div className="truncate text-md font-medium">{s.label}</div>
              <div className="truncate text-xs text-muted">
                {s.sub ? `${s.sub} · ` : ''}
                {num(s.n)} осем.
                {s.small && (
                  <span className="ml-1 rounded-full bg-sunken px-1.5 py-px text-faint">мало данных</span>
                )}
              </div>
            </div>

            {/* bar: rate + 95% interval + herd mean */}
            <div className="relative h-7 phone:col-span-2 phone:row-start-2" aria-hidden>
              <div className="absolute inset-y-[9px] left-0 right-0 rounded-full bg-sunken" />
              <div
                className={cn(
                  'absolute inset-y-[9px] left-0 origin-left rounded-full animate-[grow-x_800ms_var(--ease-out)_both]',
                  v === 'above' ? 'bg-ok' : v === 'below' ? 'bg-gold' : 'bg-accent',
                  s.small && 'opacity-50',
                )}
                style={{ width: x(s.rate), animationDelay: `${i * 50}ms` }}
              />
              <div
                className="absolute top-1/2 h-px -translate-y-1/2 bg-ink"
                style={{ left: x(s.ci_low), width: `calc(${x(s.ci_high)} - ${x(s.ci_low)})` }}
              />
              <div className="absolute top-[8px] h-[12px] w-px bg-ink" style={{ left: x(s.ci_low) }} />
              <div className="absolute top-[8px] h-[12px] w-px bg-ink" style={{ left: x(s.ci_high) }} />
              <div
                className="absolute inset-y-0 w-0 border-l-2 border-dashed border-l-[var(--ink-muted)]"
                style={{ left: x(herd) }}
              />
            </div>

            <div className="text-right">
              <div className="font-display text-xl font-semibold leading-6">{pct(s.rate * 100)}</div>
              <div
                className={cn(
                  'text-xs',
                  v === 'above' ? 'text-ok' : v === 'below' ? 'text-warning' : 'text-muted',
                )}
              >
                {pp(s.rate - herd)}
              </div>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

function Legend({ herd }: { herd: number }) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted">
      <span className="flex items-center gap-1.5">
        <span className="h-2 w-5 rounded-full bg-ok" /> выше стада (надёжно)
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-2 w-5 rounded-full bg-gold" /> ниже стада (надёжно)
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-2 w-5 rounded-full bg-accent" /> разница в пределах погрешности
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-3 w-0 border-l-2 border-dashed border-l-[var(--ink-muted)]" /> среднее по стаду{' '}
        {pct(herd * 100)}
      </span>
      <span className="flex items-center gap-1.5">
        <span className="relative h-3 w-6">
          <span className="absolute inset-x-0 top-1/2 h-px bg-ink" />
          <span className="absolute left-0 top-0 h-3 w-px bg-ink" />
          <span className="absolute right-0 top-0 h-3 w-px bg-ink" />
        </span>
        95% интервал
      </span>
    </div>
  )
}

export default function ReproAnalyticsPage() {
  const { get, set } = useUrlState()
  const period = get('period') === 'all' ? 'all' : '12m'
  const q = useReproAnalytics(period)
  const d = q.data
  const scaleMax = d
    ? Math.max(
        0.6,
        ...[...d.by_bull, ...d.by_technician, ...d.by_detection, ...d.by_attempt, ...d.by_sexed].map(
          (s) => s.ci_high,
        ),
      ) * 1.05
    : 1
  const best = d?.by_bull.filter((b) => !b.small)[0]

  return (
    <>
      <PageHeader
        eyebrow={
          <Link to="/herd" className="hover:underline">
            ← Стадо
          </Link>
        }
        title="Осеменения: быки и техники"
        mark="быки и техники"
        sub="Доля стельных по результату УЗИ. Сравниваем со средним по стаду и показываем погрешность — выводы только там, где разница надёжна."
        actions={
          <div
            role="radiogroup"
            aria-label="Период"
            className="inline-flex rounded-full border border-border bg-surface p-1 shadow-card"
          >
            {(
              [
                ['12m', '12 месяцев'],
                ['all', 'Весь период'],
              ] as const
            ).map(([v, l]) => (
              <button
                key={v}
                role="radio"
                aria-checked={period === v}
                onClick={() => set({ period: v === '12m' ? null : v })}
                className={cn(
                  'rounded-full px-4 py-1.5 text-sm transition-[background-color,color] duration-200',
                  period === v ? 'bg-accent text-white' : 'text-muted hover:text-ink',
                )}
              >
                {l}
              </button>
            ))}
          </div>
        }
      />
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.isPending && <Skeleton className="h-[520px] w-full" />}
      {d && (
        <div className={cn('space-y-6', q.isPlaceholderData && 'opacity-60')}>
          <div className="grid grid-cols-3 gap-4 tablet:grid-cols-1">
            <div className="card enter p-5">
              <div className="text-sm text-muted">Стельность с первого УЗИ, стадо</div>
              <div className="mt-2 font-display text-3xl font-semibold">{pct(d.herd_rate * 100)}</div>
              <div className="mt-1 text-xs text-faint">
                {num(d.pregnant)} из {num(d.total)} осеменений · по {date(d.as_of)}
              </div>
            </div>
            {best && (
              <div className="card enter p-5" style={{ '--i': 1 } as CSSProperties}>
                <div className="text-sm text-muted">Лучший бык (достаточно данных)</div>
                <div className="mt-2 font-display text-3xl font-semibold">{best.label}</div>
                <div className="mt-1 text-xs text-faint">
                  {pct(best.rate * 100)} · {pp(best.rate - d.herd_rate)} к стаду · {num(best.n)} осем.
                </div>
              </div>
            )}
            {d.by_attempt[0] && (
              <div className="card enter p-5" style={{ '--i': 2 } as CSSProperties}>
                <div className="text-sm text-muted">С первой попытки после отёла</div>
                <div className="mt-2 font-display text-3xl font-semibold">
                  {pct(d.by_attempt[0].rate * 100)}
                </div>
                <div className="mt-1 text-xs text-faint">
                  каждая неудачная попытка — ещё ≈ 21 день без стельности
                </div>
              </div>
            )}
          </div>

          <Legend herd={d.herd_rate} />

          <Section
            title="Быки"
            aside={<span className="text-sm text-muted">{d.by_bull.length} в справочнике</span>}
          >
            <StatRows rows={d.by_bull} herd={d.herd_rate} scaleMax={scaleMax} />
          </Section>
          <div className="grid grid-cols-2 gap-6 tablet:grid-cols-1">
            <Section title="Техники-осеменаторы">
              <StatRows rows={d.by_technician} herd={d.herd_rate} scaleMax={scaleMax} />
            </Section>
            <Section title="Номер попытки после отёла">
              <StatRows rows={d.by_attempt} herd={d.herd_rate} scaleMax={scaleMax} />
            </Section>
            <Section title="Как выявили охоту">
              <StatRows rows={d.by_detection} herd={d.herd_rate} scaleMax={scaleMax} />
            </Section>
            <Section title="Семя">
              <StatRows rows={d.by_sexed} herd={d.herd_rate} scaleMax={scaleMax} />
            </Section>
          </div>
          <p className="text-xs text-faint">
            Учитываются осеменения с записанным результатом УЗИ. Интервал Уилсона, 95%. Разница между быками
            зависит и от того, каким коровам их назначали, — это подсказка для зоотехника, а не рейтинг.
          </p>
        </div>
      )}
    </>
  )
}
