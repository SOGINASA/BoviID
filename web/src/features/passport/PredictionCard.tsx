import type { CSSProperties } from 'react'
import type { Prediction } from '@/api/types'
import { cn } from '@/lib/cn'
import { date, num, pct } from '@/lib/format'
import { Horn } from '@/ui/brand'
import { Link } from 'react-router-dom'

const fmtPp = (x: number) => `${x === 0 ? '' : x > 0 ? '+ ' : '− '}${num(Math.abs(x), 1)} п.п.`

/**
 * Model hint (spec «Прогнозы»): big number + herd average, «Почему» — top-3 factors
 * as bars left (lowers, danger) / right (raises, ok) of a zero axis. No «ИИ», no brains.
 */
export function PredictionView({
  p,
  title,
  higherIsGood = true,
  compact,
}: {
  p: Prediction
  title: string
  higherIsGood?: boolean
  compact?: boolean
}) {
  const factors = [...p.factors].sort((a, b) => Math.abs(b.delta_pp) - Math.abs(a.delta_pp)).slice(0, 3)
  const maxAbs = Math.max(5, ...factors.map((f) => Math.abs(f.delta_pp)))
  const diff = (p.score - p.herd_avg) * 100
  const good = higherIsGood ? diff >= 0 : diff <= 0
  return (
    <div className={cn(compact ? '' : 'p-5')}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-md text-muted">{title}</span>
        <span className="font-display text-3xl font-semibold leading-none">{pct(p.score * 100)}</span>
        <span className={cn('text-sm', good ? 'text-ok' : 'text-warning')}>
          по стаду {pct(p.herd_avg * 100)}
        </span>
      </div>
      {factors.length > 0 ? (
        <>
          <div className="mt-4 eyebrow">Почему</div>
          <ul className="mt-2 space-y-2">
            {factors.map((f, i) => {
              const w = `${(Math.abs(f.delta_pp) / maxAbs) * 50}%`
              const up = f.delta_pp > 0
              const positive = higherIsGood ? up : !up
              return (
                <li
                  key={i}
                  className="enter grid grid-cols-[minmax(0,1fr)_minmax(120px,38%)] items-center gap-4 text-sm phone:grid-cols-1 phone:gap-1"
                  style={{ '--i': i } as CSSProperties}
                >
                  <span>
                    {f.text}{' '}
                    <span
                      className={cn('whitespace-nowrap font-medium', positive ? 'text-ok' : 'text-danger')}
                    >
                      {fmtPp(f.delta_pp)}
                    </span>
                  </span>
                  <span className="relative h-2" aria-hidden>
                    <span className="absolute inset-y-0 left-1/2 w-px bg-border-strong" />
                    <span
                      className={cn(
                        'absolute inset-y-0 rounded-full animate-[grow-x_700ms_var(--ease-out)_both]',
                        positive ? 'bg-ok' : 'bg-danger',
                        up ? 'left-1/2 origin-left' : 'right-1/2 origin-right',
                      )}
                      style={{ width: w }}
                    />
                  </span>
                </li>
              )
            })}
          </ul>
        </>
      ) : (
        <p className="mt-3 text-sm text-muted">Объяснение прогноза не передано.</p>
      )}
      <p className="mt-4 text-xs text-faint">
        Подсказка модели от {date(p.computed_at.slice(0, 10))}, решение принимает специалист. Версия:{' '}
        {p.model_version}.{' '}
        <Link to="/herd/model" className="underline hover:text-ink">
          Как работает модель
        </Link>
      </p>
    </div>
  )
}

/** Quiet state while the ML service has no trained model yet. */
export function PredictionPending({ what, className }: { what: string; className?: string }) {
  return (
    <div className={cn('flex items-start gap-3 text-sm text-muted', className)}>
      <Horn className="mt-0.5 h-4 w-8 shrink-0 text-gold" strokeWidth={3.4} />
      <span>{what} появится после подключения обученной модели.</span>
    </div>
  )
}
