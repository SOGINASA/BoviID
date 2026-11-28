import type { CSSProperties } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, ShieldCheck } from 'lucide-react'
import { api } from '@/api/client'
import { cn } from '@/lib/cn'
import { count, date, num } from '@/lib/format'
import { Container, Mark, SectionHead } from '../shared'

/** GET /public/models — aggregate model cards (api/internal/http/handler/public_models.go). */
interface Metrics {
  n: number
  positive_rate: number | null
  roc_auc: number | null
  brier: number | null
}
interface Period {
  from: string
  to: string
}
interface ModelCard {
  model: string
  model_version: string
  trained_at: string
  algorithm: string
  target: string
  ready: boolean
  train: { n: number; animals: number; period: Period | null }
  check: { kind: 'holdout' | 'rolling'; period: Period | null; metrics: Metrics }
  baseline: Metrics | null
  factors: string[]
}

const usePublicModels = () =>
  useQuery({
    queryKey: ['public-models'],
    queryFn: () => api.get<{ models: ModelCard[] }>('/public/models'),
    staleTime: 10 * 60_000,
    retry: 1,
  })

// Wording per model; numbers always come from the card.
const COPY: Record<string, { title: string; pair: string; where: string[] }> = {
  cull_risk_90d: {
    title: 'Риск выбраковки за 90 дней',
    pair: 'Из пары коров, где одна выбыла в ближайшие 90 дней, а другая осталась, модель выше оценивает выбывшую',
    where: ['Стадо → «Группа риска выбраковки»'],
  },
  conception: {
    title: 'Шанс стельности после осеменения',
    pair: 'Из пары осеменений, где одно дало стельность, а другое нет, модель выше оценивает удачное',
    where: ['Паспорт → «Воспроизводство»', 'Внести → Осеменение → «Шанс с этим быком»'],
  },
}

/** What the ROC AUC means for a person: how well the model separates outcomes. */
function verdict(auc: number) {
  if (auc >= 0.8) return { text: 'Надёжно выделяет группу риска', tone: 'bg-ed-mint' }
  if (auc >= 0.65) return { text: 'Заметно лучше среднего по стаду', tone: 'bg-ed-mint' }
  return { text: 'Слабый сигнал — ориентир, а не решение', tone: 'bg-ed-peach' }
}

const span = (p: Period | null) => (p ? `${date(p.from)} – ${date(p.to)}` : null)

/** Ranking quality on a 0,5 (coin toss) … 1 (no mistakes) scale: model vs the herd average. */
function AucScale({ model, base }: { model: number; base: number | null }) {
  const x = (v: number) => `${Math.max(0, Math.min(1, (v - 0.5) / 0.5)) * 100}%`
  const rows = [
    { label: 'Модель', v: model, bar: 'bg-ed-graphite' },
    ...(base != null ? [{ label: 'Среднее по стаду', v: base, bar: 'bg-[rgba(51,51,51,0.28)]' }] : []),
  ]
  return (
    <div>
      <div className="space-y-3">
        {rows.map((r) => (
          <div
            key={r.label}
            className="grid grid-cols-[132px_minmax(0,1fr)_44px] items-center gap-3 phone:grid-cols-[minmax(0,1fr)_40px] phone:gap-x-3 phone:gap-y-1"
          >
            <span className="text-[14px] text-[#4d4d4d] phone:col-span-2">{r.label}</span>
            <span className="relative h-3 rounded-full bg-[rgba(51,51,51,0.08)]">
              <span
                className={cn('reveal-bar absolute inset-y-0 left-0 origin-left rounded-full', r.bar)}
                style={{ width: x(r.v) }}
              />
            </span>
            <span className="text-right font-display text-[18px] font-semibold tabular-nums text-ed-graphite">
              {num(r.v, 2)}
            </span>
          </div>
        ))}
      </div>
      <div
        aria-hidden
        className="mt-2 grid grid-cols-[132px_minmax(0,1fr)_44px] gap-3 text-[12px] text-[#5e5e5e] phone:hidden"
      >
        <span />
        <span className="flex justify-between">
          <span>0,5 — наугад</span>
          <span>1 — без ошибок</span>
        </span>
        <span />
      </div>
      <p className="mt-2 hidden text-[12px] text-[#5e5e5e] phone:block">
        Шкала: 0,5 — наугад, 1 — без ошибок
      </p>
    </div>
  )
}

function Card({ m, i }: { m: ModelCard; i: number }) {
  const copy = COPY[m.model]
  const auc = m.check.metrics.roc_auc
  const base = m.baseline?.roc_auc ?? null
  if (auc == null) return null
  const v = verdict(auc)
  const checkSpan = span(m.check.period)
  const trainSpan = span(m.train.period)
  return (
    <article
      className="reveal flex flex-col rounded-[28px] bg-surface p-8 shadow-[0_1px_0_rgba(51,51,51,0.06)] ring-1 ring-[rgba(51,51,51,0.1)] tablet:p-7 phone:rounded-[22px] phone:p-5"
      style={{ '--i': i } as CSSProperties}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn('rounded-full px-3 py-1 text-[13px] font-semibold text-ed-graphite', v.tone)}>
          {v.text}
        </span>
      </div>
      <h3 className="mt-4 font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ed-graphite phone:text-[22px]">
        {copy?.title ?? m.target}
      </h3>
      <p className="mt-1 text-[15px] leading-[1.5] text-[#4d4d4d]">Что предсказывает: {m.target}</p>

      <div className="mt-7 border-t border-[rgba(51,51,51,0.12)] pt-6">
        <div className="text-[12px] font-semibold uppercase tracking-[0.12em] text-ed-graphite">
          Точность ранжирования (ROC AUC)
        </div>
        <div className="mt-4">
          <AucScale model={auc} base={base} />
        </div>
        {copy && (
          <p className="mt-5 text-[15px] leading-[1.55] text-ed-graphite">
            {copy.pair} — в{' '}
            <span className="ed-mark ed-mark-mint font-semibold">{Math.round(auc * 100)} случаях из 100</span>
            .{base != null && <> Без модели — {Math.round(base * 100)} из 100, как подбросить монету.</>}
          </p>
        )}
      </div>

      <dl className="mt-6 grid gap-4 text-[14px] leading-[1.5] sm:grid-cols-2">
        <div>
          <dt className="text-[#5e5e5e]">Обучение</dt>
          <dd className="text-ed-graphite">
            {count(m.train.n, 'запись', 'записи', 'записей')},{' '}
            {count(m.train.animals, 'животное', 'животных', 'животных')}
            {trainSpan && <>, {trainSpan}</>}
          </dd>
        </div>
        <div>
          <dt className="text-[#5e5e5e]">Проверка</dt>
          <dd className="text-ed-graphite">
            {m.check.kind === 'holdout'
              ? 'на периоде, которого модель не видела'
              : 'скользящая по времени: учится на прошлом, проверяется на следующем полугодии'}
            {checkSpan && <>, {checkSpan}</>};{' '}
            {count(m.check.metrics.n, 'наблюдение', 'наблюдения', 'наблюдений')}
          </dd>
        </div>
      </dl>

      {m.factors.length > 0 && (
        <div className="mt-6">
          <div className="text-[14px] text-[#5e5e5e]">Сильнее всего влияет</div>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {m.factors.map((f) => (
              <li
                key={f}
                className="rounded-full border border-[rgba(51,51,51,0.18)] bg-ed-milk px-3 py-1 text-[13px] text-ed-graphite"
              >
                {f}
              </li>
            ))}
          </ul>
        </div>
      )}

      {copy && (
        <div className="mt-auto pt-7">
          <div className="text-[14px] text-[#5e5e5e]">Где увидеть в системе</div>
          <ul className="mt-2 space-y-1.5">
            {copy.where.map((w) => (
              <li key={w} className="flex items-center gap-2 text-[15px] font-medium text-ed-graphite">
                <ArrowRight size={15} aria-hidden className="shrink-0" />
                {w}
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  )
}

/** Forecast models: what they predict and how they were checked. Hidden while no model is served. */
export function Forecast() {
  const q = usePublicModels()
  const models = (q.data?.models ?? [])
    .filter((m) => m.check.metrics.roc_auc != null)
    // strongest first, so the reader meets the reliable model before the weak one
    .sort((a, b) => (b.check.metrics.roc_auc ?? 0) - (a.check.metrics.roc_auc ?? 0))
  if (!models.length) return null
  return (
    <section
      id="forecast"
      aria-labelledby="forecast-title"
      className="scroll-mt-20 bg-ed-milk pt-28 tablet:pt-20 phone:pt-16"
    >
      <Container>
        <SectionHead
          id="forecast-title"
          eyebrow="Прогнозы"
          title={
            <>
              Модели проверены <Mark tone="mint">на годах, которых не видели</Mark>
            </>
          }
          lead="Прогноз обучен на истории этой фермы и проверен на более позднем периоде. Рядом всегда среднее по стаду и причины — специалист видит, на чём основана оценка, и решает сам."
        />
        <div className="mt-12 grid grid-cols-2 gap-6 tablet:grid-cols-1 phone:mt-9">
          {models.map((m, i) => (
            <Card key={m.model} m={m} i={i} />
          ))}
        </div>
        <p className="reveal mt-6 flex items-start gap-2 text-[14px] leading-[1.5] text-ed-graphite">
          <ShieldCheck size={17} aria-hidden className="mt-0.5 shrink-0" />
          Модели работают только на данных одной фермы. Связь с быком или лечением — наблюдение, а не причина;
          решение о выбраковке и осеменении остаётся за зоотехником и ветврачом.
        </p>
      </Container>
    </section>
  )
}
