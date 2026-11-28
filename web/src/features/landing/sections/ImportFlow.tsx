import type { CSSProperties } from 'react'
import { cn } from '@/lib/cn'
import { num } from '@/lib/format'
import { Container, Illustration, Mark, SectionHead, type Overview } from '../shared'

const SHEETS = [
  'Реестр',
  'Осеменения',
  'Отёлы',
  'Контрольные дойки',
  'Ветжурнал',
  'Ветмероприятия',
  'Перемещения',
  'Выбытие',
  'Быки',
]

const STEPS = [
  {
    t: 'Загрузить',
    d: 'Выберите Excel-выгрузку с девятью листами служб. Листы и колонки находятся по названию, а повторная загрузка того же файла дублей не создаёт.',
  },
  {
    t: 'Проверить',
    d: 'Отчёт показывает, что принято как есть и что исправлено автоматически. Неоднозначные строки — например, запись ветжурнала только с кличкой — ждут решения специалиста.',
  },
  {
    t: 'Продолжить работу',
    d: 'Новые события вносятся сразу в паспорт с планшета. Старые записи сохраняют связь с исходным журналом и строкой.',
  },
]

/** Import in three honest steps — disputed rows go to a human, never silently merged. */
export function ImportFlow({ data }: { data?: Overview }) {
  const parts = data
    ? [
        { v: data.accepted, l: 'принято как есть', c: 'bg-ed-mint' },
        { v: data.fixed, l: 'исправлено автоматически', c: 'bg-ed-milk' },
        { v: data.review, l: 'ждёт специалиста', c: 'bg-ed-peach' },
      ]
    : []
  return (
    <section
      id="how"
      aria-labelledby="how-title"
      className="scroll-mt-20 bg-ed-milk py-28 tablet:py-20 phone:py-16"
    >
      <Container>
        <div className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] items-start gap-16 tablet:grid-cols-1 tablet:gap-10">
          <div>
            <SectionHead
              id="how-title"
              eyebrow="Как работает"
              title={
                <>
                  Переносите таблицы <Mark tone="peach">по шагам</Mark>
                </>
              }
              lead="Не нужно бросать привычные журналы в один день. Сначала история переезжает в паспорт, потом спорное проверяют люди."
            />
            <ol className="mt-12 space-y-0 border-t border-[rgba(51,51,51,0.15)]">
              {STEPS.map((s, i) => (
                <li
                  key={s.t}
                  className="reveal grid grid-cols-[64px_minmax(0,1fr)] gap-4 border-b border-[rgba(51,51,51,0.15)] py-7 phone:grid-cols-[44px_minmax(0,1fr)] phone:py-6"
                  style={{ '--i': i } as CSSProperties}
                >
                  <span className="font-display text-[40px] font-semibold leading-none text-ed-graphite phone:text-[30px]">
                    {i + 1}
                  </span>
                  <div>
                    <h3 className="text-[20px] font-semibold text-ed-graphite">{s.t}</h3>
                    <p className="mt-2 max-w-[52ch] text-[15px] leading-[1.6] text-[#4d4d4d]">{s.d}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className="reveal" style={{ '--i': 1 } as CSSProperties}>
            <div className="overflow-hidden rounded-[28px] bg-ed-peach phone:rounded-[22px]">
              <Illustration
                name="import-to-timeline"
                widths={[640, 1200]}
                ratio="1 / 1"
                sizes="(max-width: 1023px) 100vw, 520px"
                alt="Иллюстрация: несколько листов журналов по пунктирным линиям сходятся в одну линию событий"
              />
            </div>

            {data && data.rows > 0 && (
              <figure className="mt-6 rounded-[20px] border border-[rgba(51,51,51,0.15)] bg-white p-5">
                <figcaption className="text-[13px] font-semibold uppercase tracking-[0.08em] text-ed-graphite">
                  Импорт файла комплекса · {num(data.rows)} строк
                </figcaption>
                <div
                  className="mt-4 flex h-3 overflow-hidden rounded-full border border-[rgba(51,51,51,0.2)]"
                  aria-hidden
                >
                  {parts.map((p) => (
                    <span
                      key={p.l}
                      className={cn('reveal-bar h-full origin-left', p.c)}
                      style={{ width: `${(p.v / data.rows) * 100}%`, minWidth: p.v ? 4 : 0 }}
                    />
                  ))}
                </div>
                <dl className="mt-4 grid grid-cols-3 gap-4 text-[13px] phone:grid-cols-1 phone:gap-0">
                  {parts.map((p) => (
                    <div
                      key={p.l}
                      className="flex flex-col gap-1 phone:flex-row phone:items-baseline phone:justify-between phone:border-b phone:border-[rgba(51,51,51,0.08)] phone:py-2 phone:last:border-0"
                    >
                      <dt className="flex items-start gap-1.5 leading-4 text-[#4d4d4d]">
                        <span
                          aria-hidden
                          className={cn(
                            'mt-[3px] h-2.5 w-2.5 shrink-0 rounded-[3px] border border-[rgba(51,51,51,0.3)]',
                            p.c,
                          )}
                        />
                        {p.l}
                      </dt>
                      <dd className="font-display text-[22px] font-semibold leading-none text-ed-graphite phone:text-[17px]">
                        {num(p.v)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </figure>
            )}

            <ul className="mt-6 flex flex-wrap gap-1.5" aria-label="Листы файла">
              {SHEETS.map((s) => (
                <li
                  key={s}
                  className="rounded-full border border-[rgba(51,51,51,0.2)] px-3 py-1 text-[13px] text-ed-graphite"
                >
                  {s}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Container>
    </section>
  )
}
