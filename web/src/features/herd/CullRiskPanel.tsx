import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useHerdPredictions } from '@/api/queries'
import { isModelNotReady } from '@/api/predictions'
import { date, inv, num, pct } from '@/lib/format'
import { PredictionPending, PredictionView } from '@/features/passport/PredictionCard'
import { Button } from '@/ui/Button'
import { Empty, ErrorState, Section, Skeleton } from '@/ui/States'

export function CullRiskPanel() {
  const [offset, setOffset] = useState(0)
  const query = useHerdPredictions(offset)
  const result = query.data
  return (
    <Section
      title="Группа риска выбраковки"
      aside={<span className="text-sm text-muted">горизонт 90 дней</span>}
    >
      {query.isPending ? (
        <div role="status" className="p-5">
          <span className="sr-only">Загрузка группы риска</span>
          <Skeleton className="h-24" />
        </div>
      ) : query.error && !isModelNotReady(query.error) ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} className="m-4" />
      ) : !result?.models_ready ? (
        <PredictionPending what="Группа риска с объяснением причин" className="px-5 py-4" />
      ) : (
        <>
          <p className="px-5 py-3 text-sm text-muted">
            На {date(result.as_of)}. Порог включения от модели: {pct(result.threshold! * 100)}. В группе:{' '}
            {num(result.total)}. Решение о выбраковке принимает специалист.
          </p>
          {result.items.length === 0 ? (
            <Empty>
              {result.total === 0
                ? 'По текущему прогнозу животных выше порога риска нет.'
                : 'На этой странице прогнозов нет. Вернитесь на предыдущую страницу.'}
            </Empty>
          ) : (
            <ul className="divide-y divide-border">
              {result.items.map((row) => (
                <li key={row.animal_id}>
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-5 pt-4 text-sm">
                    <Link
                      className="font-medium text-accent hover:underline"
                      to={`/animals/${row.animal_id}`}
                    >
                      Инв. № {inv(row.inv)}
                      {row.name ? ` · ${row.name}` : ''}
                    </Link>
                    <span className="text-muted">{row.group ?? 'Без группы'}</span>
                  </div>
                  <PredictionView
                    p={row.prediction}
                    title="Риск выбраковки за 90 дней"
                    higherIsGood={false}
                  />
                </li>
              ))}
            </ul>
          )}
          {(offset > 0 || result.total > result.limit) && (
            <nav
              aria-label="Страницы группы риска"
              className="flex items-center justify-between gap-3 border-t border-border px-5 py-3"
            >
              <Button
                size="sm"
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - result.limit))}
              >
                Назад
              </Button>
              <span className="text-sm text-muted">
                {result.items.length > 0
                  ? `${num(offset + 1)}–${num(offset + result.items.length)} из ${num(result.total)}`
                  : `Всего ${num(result.total)}`}
              </span>
              <Button
                size="sm"
                disabled={offset + result.limit >= result.total}
                onClick={() => setOffset(offset + result.limit)}
              >
                Далее
              </Button>
            </nav>
          )}
        </>
      )}
    </Section>
  )
}
