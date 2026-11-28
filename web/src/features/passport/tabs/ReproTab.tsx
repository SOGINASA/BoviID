import { Link } from 'react-router-dom'
import { usePredictions, useReproduction } from '@/api/queries'
import { PredictionPending, PredictionView } from '../PredictionCard'
import { isModelNotReady } from '@/api/predictions'
import type { AnimalDetail } from '@/api/types'
import { Empty, ErrorState, Section, Skeleton, SourceNote } from '@/ui/States'
import { Table, Td, Th, THead, Tr } from '@/ui/Table'
import { Tag } from '@/ui/Tag'
import { date, daysBetween, EASE_TITLE, inv, num, sourceRef } from '@/lib/format'

export function ReproTab({ a }: { a: AnimalDetail }) {
  const q = useReproduction(a.id)
  const eligible = a.sex === 'female' && a.status === 'in_herd'
  const pred = usePredictions(a.id, eligible)
  const r = a.state.repro
  if (q.isPending) return <Skeleton className="h-64 w-full" />
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const { inseminations, calvings } = q.data

  const conception = pred.data?.conception
  return (
    <div className="space-y-6">
      {eligible && (
        <section aria-label="Прогноз оплодотворения" className="card">
          {pred.isPending ? (
            <div role="status" className="p-5">
              <span className="sr-only">Загрузка прогноза</span>
              <Skeleton className="h-24" />
            </div>
          ) : pred.error && !isModelNotReady(pred.error) ? (
            <ErrorState error={pred.error} onRetry={() => pred.refetch()} className="m-4" />
          ) : conception ? (
            <PredictionView p={conception} title="Шанс оплодотворения" />
          ) : pred.data?.models_ready ? (
            <p className="px-5 py-4 text-sm text-muted">
              {r?.state === 'pregnant'
                ? 'Стельная — прогноз оплодотворения понадобится после отёла.'
                : 'Для этого животного прогноз оплодотворения пока не рассчитан.'}
            </p>
          ) : (
            <PredictionPending
              what="Прогноз шанса оплодотворения с объяснением причин"
              className="px-5 py-4"
            />
          )}
        </section>
      )}
      {pred.data?.cull_risk_90d && (
        <section aria-label="Риск выбраковки" className="card">
          <PredictionView
            p={pred.data.cull_risk_90d}
            title="Риск выбраковки за 90 дней"
            higherIsGood={false}
          />
        </section>
      )}
      {r && (
        <div className="grid grid-cols-4 divide-x divide-border border-y border-border tablet:grid-cols-2">
          <div className="py-3 pr-4">
            <div className="text-xl font-semibold">
              {r.state === 'pregnant' ? 'Стельная' : r.state === 'open' ? 'Яловая' : 'Осеменена'}
            </div>
            <div className="text-sm text-muted">
              {r.state === 'pregnant'
                ? `${num(r.days ?? 0)} дн. стельности`
                : r.state === 'inseminated'
                  ? `${num(r.days ?? 0)} дн. назад, ждёт УЗИ`
                  : `с ${date(r.since)}`}
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="text-xl font-semibold">{r.expected_calving ? date(r.expected_calving) : '—'}</div>
            <div className="text-sm text-muted">ожидаемый отёл</div>
          </div>
          <div className="px-4 py-3">
            <div className="text-xl font-semibold">{num(r.attempts)}</div>
            <div className="text-sm text-muted">осеменений после отёла</div>
          </div>
          <div className="px-4 py-3">
            <div
              className={
                r.consecutive_open >= 3 ? 'text-xl font-semibold text-warning' : 'text-xl font-semibold'
              }
            >
              {num(r.consecutive_open)}
            </div>
            <div className="text-sm text-muted">неудачных подряд</div>
          </div>
        </div>
      )}

      <Section
        title="Осеменения и УЗИ"
        aside={<span className="text-sm text-muted">{num(inseminations.length)}</span>}
      >
        {inseminations.length ? (
          <Table>
            <THead sticky={false}>
              <tr>
                <Th>Дата</Th>
                <Th>Бык</Th>
                <Th>Охота</Th>
                <Th>Техник</Th>
                <Th>УЗИ</Th>
                <Th>Результат</Th>
                <Th>Источник</Th>
              </tr>
            </THead>
            <tbody>
              {inseminations.map((e) => (
                <Tr key={e.id}>
                  <Td>{date(e.date)}</Td>
                  <Td>
                    {e.bull ?? '—'}{' '}
                    {e.bull_code && <span className="font-mono text-xs text-muted">{e.bull_code}</span>}
                    {e.sexed && <span className="ml-2 text-xs text-muted">сексир.</span>}
                  </Td>
                  <Td className="text-muted">
                    {e.heat_detection === 'synchronization' ? 'синхронизация' : 'наблюдение'}
                  </Td>
                  <Td className="text-muted">{e.technician ?? '—'}</Td>
                  <Td className="text-muted">
                    {e.check_date ? `${date(e.check_date)} · ${daysBetween(e.date, e.check_date)} дн.` : '—'}
                  </Td>
                  <Td>
                    {e.check_result === 'pregnant' ? (
                      <Tag tone="ok">стельная</Tag>
                    ) : e.check_result === 'open' ? (
                      <Tag>яловая</Tag>
                    ) : (
                      <span className="text-faint">нет УЗИ</span>
                    )}
                  </Td>
                  <Td>
                    <SourceNote>{sourceRef(e.source) ?? 'внесено в BoviID'}</SourceNote>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <Empty>Осеменений не было</Empty>
        )}
      </Section>

      <Section title="Отёлы" aside={<span className="text-sm text-muted">{num(calvings.length)}</span>}>
        {calvings.length ? (
          <Table>
            <THead sticky={false}>
              <tr>
                <Th>Дата</Th>
                <Th numeric>Лактация</Th>
                <Th>Ход отёла</Th>
                <Th>Телёнок</Th>
                <Th numeric>Вес</Th>
                <Th>Отметки</Th>
                <Th>Источник</Th>
              </tr>
            </THead>
            <tbody>
              {calvings.map((c) => {
                const calf = c.calves[0]
                return (
                  <Tr key={c.id}>
                    <Td>{date(c.date)}</Td>
                    <Td numeric>{c.lactation_no}</Td>
                    <Td className={c.ease === 'difficult' ? 'text-warning' : undefined}>
                      {EASE_TITLE[c.ease]}
                    </Td>
                    <Td>
                      {!calf?.alive ? (
                        <span className="text-muted">не выжил</span>
                      ) : calf.animal_id ? (
                        <Link to={`/animals/${calf.animal_id}`} className="hover:underline">
                          <span className="font-mono">{inv(calf.inv)}</span> ·{' '}
                          {calf.sex === 'female' ? 'тёлочка' : 'бычок'}
                        </Link>
                      ) : (
                        <span>
                          {calf.sex === 'female' ? 'тёлочка' : 'бычок'}{' '}
                          {calf.inv && <span className="font-mono">{calf.inv}</span>}
                        </span>
                      )}
                    </Td>
                    <Td numeric>{calf?.weight_kg ? `${num(calf.weight_kg)} кг` : '—'}</Td>
                    <Td className="text-sm">
                      {[
                        c.twins && 'двойня (второй телёнок не записан)',
                        c.retained_placenta && 'задержание последа',
                      ]
                        .filter(Boolean)
                        .join(' · ') || <span className="text-faint">—</span>}
                    </Td>
                    <Td>
                      <SourceNote>{sourceRef(c.source) ?? 'внесено в BoviID'}</SourceNote>
                    </Td>
                  </Tr>
                )
              })}
            </tbody>
          </Table>
        ) : (
          <Empty>Отёлов не было</Empty>
        )}
      </Section>
    </div>
  )
}
