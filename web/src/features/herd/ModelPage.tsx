import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipProps,
} from 'recharts'
import { useMlModels } from '@/api/queries'
import type { CalibrationBin, CullModelCard, ModelCard, ModelMetrics } from '@/api/types'
import { date, num, pct } from '@/lib/format'
import { Empty, ErrorState, PageHeader, Section, Skeleton } from '@/ui/States'
import { Table, Td, Th, THead, Tr } from '@/ui/Table'
import { Tag } from '@/ui/Tag'

// Farm wording for the model's feature names (the training dictionary is more technical).
const FEATURE_TEXT: Record<string, string> = {
  milk_tests_90d: 'Контрольные дойки за 90 дней',
  days_since_previous_insemination: 'Дни после прошлого осеменения',
  lactation_no: 'Номер лактации',
  days_since_treatment: 'Давность последнего лечения',
  bull: 'Бык',
  last_recorded_dim: 'Дни доения на последней дойке',
  estimated_dim: 'Дни доения на дату осеменения',
  scc_log_delta_60d: 'Динамика сом. клеток',
  technician: 'Техник',
  season: 'Месяц осеменения',
  known_open_cycle: 'Отрицательные УЗИ в цикле',
  days_since_milk_test: 'Давность контрольной дойки',
  age_days: 'Возраст',
  days_since_calving: 'Дни после отёла',
  previous_attempts_cycle: 'Попытка в текущем цикле',
  previous_attempts_365d: 'Осеменения за год',
  milk_kg: 'Удой на последней дойке',
  scc_log1p: 'Сом. клетки, тыс./мл',
  fat_pct: 'Жир',
  protein_pct: 'Белок',
  treatments_90d: 'Лечения за 90 дней',
  milk_delta_60d: 'Динамика удоя',
  historical_services_known: 'Осеменения в истории',
  breed: 'Порода',
  sexed: 'Сексированное семя',
  heat_detection: 'Способ выявления охоты',
  lactation_history: 'Есть ли записи об отёлах и дойках',
}

const REVIEW_TEXT: Record<string, string> = {
  new_prospective_records_required:
    'Нужна проверка на новых осеменениях, которые не использовались при разработке.',
  source_availability_dates_are_proxies:
    'Когда запись появилась в журнале, неизвестно — признаки строятся по дате события.',
  same_farm_only: 'Модель обучена на одной ферме; для другого хозяйства её нужно проверить заново.',
  negative_checks_after_repeat_need_audit:
    'Отрицательные УЗИ, записанные после повторного осеменения, стоит сверить с журналом.',
  catalogue_normalization_needs_confirmation: 'Сопоставление быков со справочником стоит подтвердить.',
  observational_bull_associations_not_causal:
    'Вклад быка или техника — связь в данных фермы, а не доказанная причина.',
}

function candidateName(id: string) {
  if (id === 'v1_reference') return 'Логистическая регрессия v1 (базовая)'
  const linear = /^v2_linear_(.+)$/.exec(id)
  if (linear) return `Логистическая регрессия v2, C = ${linear[1].replace('.', ',')}`
  const spline = /^v2_spline_(.+)$/.exec(id)
  if (spline) return `Логистическая со сплайнами, C = ${spline[1].replace('.', ',')}`
  const xgb = /^v2_xgb_d(\d+)$/.exec(id)
  if (xgb) return `XGBoost, глубина ${xgb[1]}`
  return id
}

const ALGORITHM: Record<string, string> = {
  linear: 'Логистическая регрессия',
  xgboost: 'XGBoost',
  spline: 'Логистическая регрессия',
}
const metric = (x: number | null | undefined, d = 3) => num(x ?? null, d)

function Tile({
  label,
  value,
  note,
  i,
  small,
}: {
  label: string
  value: string
  note: string
  i: number
  small?: boolean
}) {
  return (
    <div className="card enter p-5" style={{ '--i': i } as CSSProperties}>
      <div className="text-sm text-muted">{label}</div>
      <div
        className={
          small
            ? 'mt-2 font-display text-xl font-semibold leading-7'
            : 'mt-2 font-display text-3xl font-semibold tabular-nums'
        }
      >
        {value}
      </div>
      <div className="mt-1 text-xs text-faint">{note}</div>
    </div>
  )
}

function ComparisonTable({ m }: { m: ModelCard }) {
  const herd = m.development.herd_rate
  const rows = [...m.candidates].sort((a, b) => a.log_loss - b.log_loss)
  return (
    <Table aria-label="Сравнение моделей на проверке по времени">
      <THead>
        <tr>
          <Th>Модель</Th>
          <Th numeric>log-loss</Th>
          <Th numeric>ROC-AUC</Th>
          <Th numeric className="phone:hidden">
            Brier
          </Th>
          <Th numeric className="phone:hidden">
            Лучше базовой, периодов из 4
          </Th>
        </tr>
      </THead>
      <tbody>
        {rows.map((c) => (
          <Tr key={c.id}>
            <Td>
              <span className={c.id === m.candidate ? 'font-semibold' : undefined}>
                {candidateName(c.id)}
              </span>
              {c.id === m.candidate && (
                <Tag tone="accent" className="ml-2">
                  выбрана
                </Tag>
              )}
            </Td>
            <Td numeric>{metric(c.log_loss)}</Td>
            <Td numeric>{metric(c.roc_auc)}</Td>
            <Td numeric className="phone:hidden">
              {metric(c.brier)}
            </Td>
            <Td numeric className="phone:hidden">
              {c.id === 'v1_reference' ? '—' : num(c.selection_checks?.winning_folds ?? null)}
            </Td>
          </Tr>
        ))}
        <Tr>
          <Td className="text-muted">Доля стельных по стаду (без модели)</Td>
          <Td numeric className="text-muted">
            {metric(herd.log_loss)}
          </Td>
          <Td numeric className="text-muted">
            {metric(herd.roc_auc)}
          </Td>
          <Td numeric className="text-muted phone:hidden">
            {metric(herd.brier)}
          </Td>
          <Td numeric className="text-muted phone:hidden">
            —
          </Td>
        </Tr>
      </tbody>
    </Table>
  )
}

function HoldoutTable({ h }: { h: NonNullable<ModelCard['historical_2026']> }) {
  const rows: [string, ModelMetrics | null | undefined][] = [
    ['Выбранная модель', h.model],
    ['Логистическая регрессия v1', h.v1_reference],
    ['Доля стельных по стаду', h.herd_rate],
    ['Выбранная модель, только новые коровы', h.unseen_animals],
  ]
  return (
    <Table aria-label="Проверка на осеменениях 2026 года">
      <THead>
        <tr>
          <Th>2026 год</Th>
          <Th numeric className="phone:hidden">
            Осеменений
          </Th>
          <Th numeric>log-loss</Th>
          <Th numeric>ROC-AUC</Th>
          <Th numeric className="phone:hidden">
            Brier
          </Th>
        </tr>
      </THead>
      <tbody>
        {rows
          .filter((r): r is [string, ModelMetrics] => !!r[1])
          .map(([label, x]) => (
            <Tr key={label}>
              <Td>{label}</Td>
              <Td numeric className="phone:hidden">
                {num(x.n)}
              </Td>
              <Td numeric>{metric(x.log_loss)}</Td>
              <Td numeric>{metric(x.roc_auc)}</Td>
              <Td numeric className="phone:hidden">
                {metric(x.brier)}
              </Td>
            </Tr>
          ))}
      </tbody>
    </Table>
  )
}

const AXIS = { fontSize: 12, fill: 'var(--ink-muted)', fontFamily: 'var(--font-sans)' }
const MIN_BIN = 20

function CalibrationTip({ active, payload }: TooltipProps<number, string>) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload as { x: number; y: number; n: number }
  return (
    <div className="card px-3 py-2 text-sm shadow-pop">
      <div className="text-muted">Прогноз в среднем {pct(p.x * 100)}</div>
      <div className="mt-0.5 text-base font-medium">Фактически стельных {pct(p.y * 100)}</div>
      <div className="text-xs text-faint">{num(p.n)} осеменений</div>
    </div>
  )
}

/** Reliability diagram: points on the diagonal mean «predicted 40% → 40% pregnant». */
function CalibrationChart({ bins }: { bins: CalibrationBin[] }) {
  const points = bins
    .filter((b) => b.n >= MIN_BIN && b.mean_prediction != null && b.observed_rate != null)
    .map((b) => ({ x: b.mean_prediction!, y: b.observed_rate!, n: b.n }))
  if (!points.length) return <Empty>Недостаточно данных для калибровки.</Empty>
  const lo = Math.max(0, Math.floor(Math.min(...points.flatMap((p) => [p.x, p.y])) * 10 - 1) / 10)
  const hi = Math.min(1, Math.ceil(Math.max(...points.flatMap((p) => [p.x, p.y])) * 10 + 1) / 10)
  const ticks = Array.from(
    { length: Math.round((hi - lo) * 10) + 1 },
    (_, i) => Math.round((lo + i / 10) * 10) / 10,
  )
  return (
    <div
      className="h-[300px] w-full"
      role="img"
      aria-label="Калибровка: средний прогноз и фактическая доля стельных по группам осеменений"
    >
      <ResponsiveContainer>
        <ComposedChart data={points} margin={{ top: 16, right: 20, bottom: 20, left: 0 }}>
          <CartesianGrid stroke="var(--border)" />
          <XAxis
            type="number"
            dataKey="x"
            domain={[lo, hi]}
            ticks={ticks}
            tickFormatter={(v: number) => pct(v * 100)}
            tick={AXIS}
            tickLine={false}
            axisLine={{ stroke: 'var(--border-strong)' }}
            label={{ value: 'Прогноз модели', position: 'insideBottom', offset: -12, ...AXIS }}
          />
          <YAxis
            type="number"
            dataKey="y"
            domain={[lo, hi]}
            ticks={ticks}
            tickFormatter={(v: number) => pct(v * 100)}
            tick={AXIS}
            tickLine={false}
            axisLine={false}
            width={48}
          />
          <ReferenceLine
            segment={[
              { x: lo, y: lo },
              { x: hi, y: hi },
            ]}
            stroke="var(--ink-muted)"
            strokeDasharray="4 4"
            ifOverflow="hidden"
          />
          <Tooltip content={<CalibrationTip />} cursor={false} />
          <Line
            dataKey="y"
            stroke="var(--accent)"
            strokeWidth={2}
            dot={false}
            activeDot={false}
            isAnimationActive={false}
          />
          <Scatter
            dataKey="y"
            fill="var(--accent)"
            stroke="var(--surface)"
            strokeWidth={2}
            shape="circle"
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}

function CalibrationTable({ bins }: { bins: CalibrationBin[] }) {
  return (
    <details className="border-t border-border px-5 py-3 text-sm">
      <summary className="cursor-pointer text-muted">Таблица калибровки</summary>
      <Table className="mt-2">
        <THead sticky={false}>
          <tr>
            <Th>Диапазон прогноза</Th>
            <Th numeric>Осеменений</Th>
            <Th numeric>Средний прогноз</Th>
            <Th numeric>Фактически стельных</Th>
          </tr>
        </THead>
        <tbody>
          {bins
            .filter((b) => b.n > 0)
            .map((b) => (
              <Tr key={b.from}>
                <Td>
                  {pct(b.from * 100)}–{pct(b.to * 100)}
                </Td>
                <Td numeric>{num(b.n)}</Td>
                <Td numeric>{pct((b.mean_prediction ?? 0) * 100, 1)}</Td>
                <Td numeric>{pct((b.observed_rate ?? 0) * 100, 1)}</Td>
              </Tr>
            ))}
        </tbody>
      </Table>
    </details>
  )
}

function Importance({ items }: { items: ModelCard['global_importance'] }) {
  const top = items.slice(0, 12)
  const max = Math.max(...top.map((x) => x.mean_abs_pp), 0.1)
  return (
    <ul className="divide-y divide-border">
      {top.map((x, i) => (
        <li
          key={x.feature}
          className="enter grid grid-cols-[minmax(0,260px)_minmax(0,1fr)_72px] items-center gap-4 px-5 py-2.5 phone:grid-cols-[minmax(0,1fr)_72px]"
          style={{ '--i': i } as CSSProperties}
          title={`${x.label}: в среднем меняет прогноз на ${num(x.mean_abs_pp, 1)} п.п.`}
        >
          <span className="truncate text-md phone:whitespace-normal">{x.label}</span>
          <span className="relative h-2.5 phone:col-span-2 phone:row-start-2" aria-hidden>
            <span className="absolute inset-0 rounded-full bg-sunken" />
            <span
              className="absolute inset-y-0 left-0 origin-left rounded-full bg-accent animate-[grow-x_700ms_var(--ease-out)_both]"
              style={{ width: `${(x.mean_abs_pp / max) * 100}%`, animationDelay: `${i * 40}ms` }}
            />
          </span>
          <span className="text-right tabular-nums text-sm">{num(x.mean_abs_pp, 1)} п.п.</span>
        </li>
      ))}
    </ul>
  )
}

function ModelView({ m }: { m: ModelCard }) {
  const dev = m.development
  const xgb = m.candidates.filter((c) => c.algorithm === 'xgboost')
  const bestXgb = xgb.length ? Math.min(...xgb.map((c) => c.log_loss)) : null
  const xgbLoses = bestXgb != null && bestXgb >= dev.model.log_loss
  const h = m.historical_2026
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-4 gap-4 tablet:grid-cols-2 phone:grid-cols-1">
        <Tile
          i={0}
          small
          label="Выбранная модель"
          value={ALGORITHM[m.algorithm] ?? m.algorithm}
          note={candidateName(m.candidate)}
        />
        <Tile
          i={1}
          label="ROC-AUC на проверке по времени"
          value={num(dev.model.roc_auc, 2)}
          note={`без модели ${num(dev.herd_rate.roc_auc, 2)}; 0,5 — угадывание, 1 — идеально`}
        />
        <Tile
          i={2}
          label="Обучение"
          value={`${num(m.training.n)} осем.`}
          note={`${num(m.training.animals)} коров · ${date(m.training.dates[0])} – ${date(m.training.dates[1])}`}
        />
        <Tile
          i={3}
          label="Доля стельных по стаду"
          value={pct(m.herd_rate.value * 100)}
          note={`осеменения ${date(m.herd_rate.from)} – ${date(m.herd_rate.to)}, ${num(m.herd_rate.n)} шт.`}
        />
      </div>

      <section className="card enter p-5" aria-label="Вывод">
        <h2 className="text-lg">Что это значит</h2>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-md">
          <li>
            Модель предсказывает, будет ли УЗИ «стельная» после осеменения. Это подсказка зоотехнику, решение
            принимает специалист.
          </li>
          {xgbLoses && (
            <li>
              XGBoost не оказался точнее логистической регрессии, поэтому используется более простая и
              прозрачная модель.
            </li>
          )}
          <li>
            Модель точнее, чем средняя доля по стаду, но ненамного: в данных мало того, что определяет
            оплодотворение (оценка охоты, упитанность, время осеменения). Она хорошо показывает, выше или ниже
            обычного шанс у коровы и почему.
          </li>
          {h?.unseen_animals?.roc_auc != null && h.unseen_animals.roc_auc < 0.55 && (
            <li>
              Для коров, которых модель не видела при обучении, различать попытки она пока не умеет (ROC-AUC{' '}
              {num(h.unseen_animals.roc_auc, 2)}).
            </li>
          )}
        </ul>
      </section>

      <Section
        title="Сравнение моделей"
        aside={
          <span className="text-sm text-muted">ниже log-loss и Brier — лучше; выше ROC-AUC — лучше</span>
        }
      >
        <ComparisonTable m={m} />
        <p className="border-t border-border px-5 py-3 text-sm text-muted">
          Проверка только по времени: четыре полугодия 2024–2025, каждый раз модель учится на осеменениях и
          результатах УЗИ, известных до начала периода. Случайного разбиения нет. Правило выбора зафиксировано
          до обучения: модель должна быть лучше базовой хотя бы в 3 периодах из 4.
        </p>
      </Section>

      <div className="grid grid-cols-2 items-start gap-6 tablet:grid-cols-1">
        <Section
          title="Калибровка"
          aside={<span className="text-sm text-muted">пунктир — прогноз совпадает с фактом</span>}
        >
          <div className="px-3 pt-2">
            <CalibrationChart bins={m.calibration} />
          </div>
          <p className="px-5 pb-3 text-sm text-muted">
            Каждая точка — группа осеменений с похожим прогнозом (группы меньше {MIN_BIN} осеменений скрыты).
            Близко к пунктиру — значит, «40%» действительно означает около 40% стельных.
          </p>
          <CalibrationTable bins={m.calibration} />
        </Section>

        <Section
          title="Что сильнее всего влияет на прогноз"
          aside={<span className="text-sm text-muted">средний вклад, п.п.</span>}
        >
          <Importance
            items={m.global_importance.map((x) => ({ ...x, label: FEATURE_TEXT[x.feature] ?? x.label }))}
          />
          <p className="border-t border-border px-5 py-3 text-sm text-muted">
            Средний модуль SHAP-вклада по обучающим осеменениям. Это связи в данных фермы, а не доказанные
            причины.
          </p>
        </Section>
      </div>

      {h && (
        <Section title="Проверка на 2026 годе" aside={<Tag tone="warning">не независимый тест</Tag>}>
          <HoldoutTable h={h} />
          <p className="border-t border-border px-5 py-3 text-sm text-muted">
            Эти осеменения уже просматривались при разработке первой версии, поэтому результат —
            дополнительная проверка, а не независимое подтверждение.
          </p>
        </Section>
      )}

      <Section title="Ограничения">
        <ul className="list-disc space-y-1.5 py-4 pl-10 pr-5 text-md">
          {m.requires_review.map((r) => (
            <li key={r}>{REVIEW_TEXT[r] ?? r}</li>
          ))}
        </ul>
      </Section>

      <p className="text-xs text-faint">
        Версия <span className="font-mono">{m.model_version}</span> · обучена{' '}
        {date(m.trained_at.slice(0, 10))} · объяснения:{' '}
        {m.explanation_method === 'linear_shap' ? 'точный SHAP линейной модели' : 'TreeSHAP'} · данные — Excel
        заказчика.
      </p>
    </div>
  )
}

const CULL_FEATURE_TEXT: Record<string, string> = {
  dim: 'Дни доения',
  treatments_12m: 'Лечения за 12 месяцев',
  days_not_pregnant: 'Дни без стельности',
  pregnant: 'Стельность',
  group_kind: 'Группа (дойная, сухостой, госпиталь)',
  mastitis_12m: 'Маститы за 12 месяцев',
  services_cycle: 'Осеменения в цикле',
  lactation_no: 'Номер лактации',
  failed_services_cycle: 'Неудачные осеменения подряд',
  scc_max3_log: 'Максимум сом. клеток за 3 дойки',
  hoof_12m: 'Болезни конечностей за 12 месяцев',
  milk_last: 'Удой на последней дойке',
  age_days: 'Возраст',
  hospital_days_12m: 'Дни в госпитале за 12 месяцев',
  metabolic_12m: 'Кетоз и парезы за 12 месяцев',
  gyn_12m: 'Гинекологические болезни за 12 месяцев',
  milk_trend_3: 'Изменение удоя за 3 дойки',
  scc_last_log: 'Сом. клетки на последней дойке',
  days_since_milk_test: 'Давность контрольной дойки',
}

function cullName(id: string) {
  const lin = /^logistic_(.+)$/.exec(id)
  if (lin) return `Логистическая регрессия, C = ${lin[1].replace('.', ',')}`
  const xgb = /^xgb_d(\d+)$/.exec(id)
  if (xgb) return `XGBoost, глубина ${xgb[1]}`
  return id
}

function CullView({ m }: { m: CullModelCard }) {
  const t = m.test
  const rows: [string, ModelMetrics | null][] = [
    [`Выбранная: ${cullName(m.candidate)}`, t.model],
    ['Логистическая регрессия', t.logistic],
    ['Доля выбывших по стаду (без модели)', t.herd_rate],
    ['Выбранная, только новые коровы', t.unseen_animals],
  ]
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-4 gap-4 tablet:grid-cols-2 phone:grid-cols-1">
        <Tile
          i={0}
          small
          label="Выбранная модель"
          value={ALGORITHM[m.algorithm] ?? m.algorithm}
          note={cullName(m.candidate)}
        />
        <Tile
          i={1}
          label="ROC-AUC на тесте"
          value={num(t.model.roc_auc, 2)}
          note={`без модели ${num(t.herd_rate.roc_auc, 2)}; срезы с ${date(m.test_period.snapshots[0])}`}
        />
        <Tile
          i={2}
          label="Точность группы риска"
          value={pct((t.at_threshold.precision ?? 0) * 100)}
          note={`выбывают из попавших в группу; по стаду ${pct(t.model.positive_rate * 100, 1)}`}
        />
        <Tile
          i={3}
          label="Находит заранее"
          value={pct((t.at_threshold.recall ?? 0) * 100)}
          note="выбывших за 90 дней были в группе риска"
        />
      </div>

      <section className="card enter p-5" aria-label="Вывод по выбраковке">
        <h2 className="text-lg">Что это значит</h2>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-md">
          <li>
            Модель оценивает риск, что корову выбракуют или она падёт в ближайшие 90 дней. Продажи бычков и
            племенного молодняка не считаются выбраковкой.
          </li>
          <li>
            В группу риска попадают коровы выше порога {pct(m.threshold.value * 100)} — это 10% самых
            рискованных на проверочном периоде. Из них выбывает каждая{' '}
            {Math.round(1 / (t.at_threshold.precision || 1))}-я, в {num(t.at_threshold.lift, 1)} раза чаще,
            чем в среднем по стаду.
          </li>
          <li>
            Сильнее всего на риск влияют дни доения, лечения за год и дни без стельности. Высокое качество
            может отражать регулярность учебных данных; на реальной ферме модель нужно перепроверить.
          </li>
          <li>Риск — подсказка для осмотра коровы, а не решение о выбраковке.</li>
        </ul>
      </section>

      <Section
        title="Проверка на периоде после 01.07.2025"
        aside={<Tag tone="ok">тест не использовался при выборе</Tag>}
      >
        <Table aria-label="Метрики модели выбраковки на тесте">
          <THead>
            <tr>
              <Th>Модель</Th>
              <Th numeric className="phone:hidden">
                Срезов
              </Th>
              <Th numeric>log-loss</Th>
              <Th numeric>ROC-AUC</Th>
              <Th numeric className="phone:hidden">
                Brier
              </Th>
            </tr>
          </THead>
          <tbody>
            {rows
              .filter((r): r is [string, ModelMetrics] => !!r[1])
              .map(([label, x]) => (
                <Tr key={label}>
                  <Td>{label}</Td>
                  <Td numeric className="phone:hidden">
                    {num(x.n)}
                  </Td>
                  <Td numeric>{metric(x.log_loss)}</Td>
                  <Td numeric>{metric(x.roc_auc)}</Td>
                  <Td numeric className="phone:hidden">
                    {metric(x.brier)}
                  </Td>
                </Tr>
              ))}
          </tbody>
        </Table>
        <p className="border-t border-border px-5 py-3 text-sm text-muted">
          Ежемесячные срезы каждой коровы. Обучение — срезы, у которых 90 дней наблюдения закончились до
          30.06.2025 ({num(m.training.n)} срезов, {num(m.training.animals)} коров); тест — срезы с 01.07.2025
          ({num(m.test_period.n)} срезов). Модель выбрана на внутреннем периоде внутри обучения, тест посчитан
          один раз.
        </p>
      </Section>

      <div className="grid grid-cols-2 items-start gap-6 tablet:grid-cols-1">
        <Section
          title="Калибровка на тесте"
          aside={<span className="text-sm text-muted">пунктир — прогноз совпадает с фактом</span>}
        >
          <div className="px-3 pt-2">
            <CalibrationChart bins={m.calibration} />
          </div>
          <CalibrationTable bins={m.calibration} />
        </Section>
        <Section
          title="Что сильнее всего влияет на риск"
          aside={<span className="text-sm text-muted">средний вклад, п.п.</span>}
        >
          <Importance
            items={m.global_importance.map((x) => ({ ...x, label: CULL_FEATURE_TEXT[x.feature] ?? x.label }))}
          />
        </Section>
      </div>

      <p className="text-xs text-faint">
        Версия <span className="font-mono">{m.model_version}</span> · обучена{' '}
        {date(m.trained_at.slice(0, 10))} · объяснения:{' '}
        {m.explanation_method === 'tree_shap' ? 'TreeSHAP' : 'точный SHAP линейной модели'}.
      </p>
    </div>
  )
}

export default function ModelPage() {
  const q = useMlModels()
  const m = q.data?.models.find((x): x is ModelCard => x.model === 'conception')
  const cull = q.data?.models.find((x): x is CullModelCard => x.model === 'cull_risk_90d')
  return (
    <>
      <PageHeader
        eyebrow={
          <Link to="/herd" className="hover:underline">
            ← Стадо
          </Link>
        }
        title="Модели прогноза"
        sub="Как обучена модель, с чем сравнивали и насколько ей можно доверять. Все цифры — по данным фермы из Excel."
      />
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.isPending && <Skeleton className="h-[520px] w-full" />}
      {q.data && !m && !cull && (
        <div className="card">
          <Empty>
            Модель ещё не подключена: обучите её командой make train и перезапустите сервис прогнозов.
          </Empty>
        </div>
      )}
      {m && (
        <>
          <h2 id="conception" className="mb-4 font-display text-2xl">
            Оплодотворение после осеменения
          </h2>
          <ModelView m={m} />
        </>
      )}
      {cull && (
        <>
          <h2 id="cull" className="mb-4 mt-12 font-display text-2xl">
            Выбраковка в ближайшие 90 дней
          </h2>
          <CullView m={cull} />
        </>
      )}
    </>
  )
}
