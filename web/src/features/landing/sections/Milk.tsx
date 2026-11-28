import type { CSSProperties } from 'react'
import { Printer } from 'lucide-react'
import { date, plural } from '@/lib/format'
import { Container, Counter, Illustration, Mark, SectionHead, type Overview } from '../shared'

/** The extra task: milk withholding after antibiotics, visible to the operator who milks the cow. */
export function Milk({ data, loading }: { data?: Overview; loading: boolean }) {
  const n = data?.milk_withhold_now ?? 0
  return (
    <section
      id="milk"
      aria-labelledby="milk-title"
      className="scroll-mt-20 bg-ed-milk py-28 tablet:py-20 phone:py-16"
    >
      <Container>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)] items-center gap-16 tablet:grid-cols-1 tablet:gap-10">
          <div>
            <SectionHead
              id="milk-title"
              eyebrow="Контроль молока"
              title={
                <>
                  Ограничение <Mark tone="peach">видно всей команде</Mark>
                </>
              }
              lead="После регистрации лечения оператор видит животных под ограничением и дату окончания срока ожидания. Рабочий список можно распечатать для доильного зала."
            />

            <div
              className="reveal mt-10 space-y-6 border-t border-[rgba(51,51,51,0.15)] pt-8"
              style={{ '--i': 1 } as CSSProperties}
            >
              {loading && !data ? (
                <span className="skeleton h-16 w-24 rounded-sm" aria-hidden />
              ) : data ? (
                n > 0 ? (
                  <div>
                    <div className="font-display text-[72px] font-semibold leading-none tracking-[-0.04em] text-ed-graphite phone:text-[56px]">
                      <Counter value={n} />
                    </div>
                    <div className="mt-2 text-[15px] text-[#4d4d4d]">
                      {plural(n, 'животное', 'животных', 'животных')} под ограничением на{' '}
                      {date(data.period_to)}
                    </div>
                  </div>
                ) : (
                  <div className="text-[22px] font-semibold text-ed-graphite">Сейчас ограничений нет</div>
                )
              ) : null}
              <div className="space-y-3 text-[15px] leading-[1.55] text-ed-graphite">
                <p className="flex flex-wrap items-center gap-1.5">
                  {['дата лечения', 'курс', 'ожидание по молоку'].map((x, k) => (
                    <span key={x} className="inline-flex items-center gap-1.5">
                      {k > 0 && <span className="text-[#5e5e5e]">+</span>}
                      <span className="rounded-sm border border-[rgba(51,51,51,0.2)] bg-white px-2 py-0.5 text-[14px]">
                        {x}
                      </span>
                    </span>
                  ))}
                  <span className="text-[#5e5e5e]">=</span>
                  <span className="rounded-sm bg-ed-peach px-2 py-0.5 text-[14px] font-semibold">
                    можно сдавать с
                  </span>
                </p>
                <p className="flex items-center gap-2 text-[#4d4d4d]">
                  <Printer size={16} aria-hidden /> Печатный список для доильного зала — рабочая памятка, не
                  юридический документ.
                </p>
              </div>
            </div>

            {data && data.milk_withhold_drugs.length > 0 && (
              <div className="reveal mt-8" style={{ '--i': 2 } as CSSProperties}>
                <div className="text-[13px] font-semibold uppercase tracking-[0.08em] text-ed-graphite">
                  Сроки ожидания из ветжурнала комплекса
                </div>
                <ul className="mt-3 flex flex-wrap gap-1.5">
                  {data.milk_withhold_drugs.map((d) => (
                    <li
                      key={d}
                      className="rounded-full border border-[rgba(51,51,51,0.2)] bg-white px-3 py-1 text-[13px] text-ed-graphite"
                    >
                      {d}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="reveal" style={{ '--i': 1 } as CSSProperties}>
            <div className="overflow-hidden rounded-[28px] bg-ed-mint phone:rounded-[22px]">
              <Illustration
                name="milk-withholding-timeline"
                widths={[640, 1200]}
                ratio="1 / 1"
                sizes="(max-width: 1023px) 100vw, 540px"
                alt="Иллюстрация: капля молока и шкала времени с выделенным интервалом, когда молоко сдавать нельзя"
              />
            </div>
          </div>
        </div>
      </Container>
    </section>
  )
}
