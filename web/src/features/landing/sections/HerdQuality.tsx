import type { CSSProperties } from 'react'
import { date, num, pct } from '@/lib/format'
import { Container, Counter, Mark, type Overview } from '../shared'

/** Schematic of an honest comparison: two bars with 95% whiskers crossing the herd mean — no numbers invented. */
function IntervalSketch() {
  const rows = [
    { w: 62, lo: 48, hi: 76, label: 'бык А' },
    { w: 55, lo: 40, hi: 70, label: 'бык Б' },
  ]
  return (
    <figure className="mt-6">
      <div className="relative space-y-4 rounded-[16px] bg-ed-milk p-5" aria-hidden>
        {rows.map((r) => (
          <div key={r.label} className="flex items-center gap-3">
            <span className="w-14 shrink-0 text-[12px] text-ed-graphite">{r.label}</span>
            <span className="relative h-6 flex-1">
              <span className="absolute inset-y-[9px] left-0 right-0 rounded-full bg-[rgba(51,51,51,0.1)]" />
              <span
                className="reveal-bar absolute inset-y-[9px] left-0 origin-left rounded-full bg-ed-sage"
                style={{ width: `${r.w}%` }}
              />
              <span
                className="absolute top-1/2 h-px bg-ed-graphite"
                style={{ left: `${r.lo}%`, width: `${r.hi - r.lo}%` }}
              />
              <span className="absolute top-[6px] h-3 w-px bg-ed-graphite" style={{ left: `${r.lo}%` }} />
              <span className="absolute top-[6px] h-3 w-px bg-ed-graphite" style={{ left: `${r.hi}%` }} />
              <span
                className="absolute -bottom-1 -top-1 border-l-2 border-dashed border-ed-graphite"
                style={{ left: '58%' }}
              />
            </span>
          </div>
        ))}
      </div>
      <figcaption className="mt-2 text-[13px] leading-5 text-[#4d4d4d]">
        Схема без цифр: если 95-процентный интервал пересекает среднее по стаду (пунктир), разница не
        объявляется надёжной.
      </figcaption>
    </figure>
  )
}

/** What the manager sees: real public numbers + what the internal screens add (described, not faked). */
export function HerdQuality({ data }: { data?: Overview }) {
  return (
    <section
      aria-labelledby="herd-title"
      className="bg-ed-graphite py-28 text-ed-milk tablet:py-20 phone:py-16"
    >
      <Container>
        <div className="reveal max-w-[760px]">
          <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.14em] text-ed-mint">
            <span aria-hidden className="h-px w-8 bg-ed-mint" />
            Картина стада
          </div>
          <h2
            id="herd-title"
            className="mt-5 font-display text-[44px] font-semibold leading-[1.08] tracking-[-0.03em] text-ed-milk tablet:text-[36px] phone:text-[30px]"
          >
            Видно не только число голов, но и <span className="text-ed-mint">состояние данных</span>
          </h2>
          <p className="mt-5 max-w-[60ch] text-lg leading-[1.6] text-[#d9d6cf] phone:text-[16px]">
            Руководитель видит поголовье по группам и состояниям, средний удой контрольной дойки и животных с
            неполной историей — с причиной каждого пробела. Из любой цифры можно перейти к конкретному списку.
          </p>
        </div>

        <div className="mt-14 grid grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] gap-10 tablet:grid-cols-1 phone:mt-10">
          {data ? (
            <div className="reveal">
              <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-[20px] bg-[rgba(245,241,232,0.15)]">
                {(
                  [
                    [data.in_herd, 'голов в стаде'],
                    [data.lactating, 'коров на доении'],
                    [data.milk_tests, 'контрольных доек в истории'],
                    [data.vet_procedures + data.treatments, 'ветеринарных записей'],
                  ] as const
                ).map(([v, l], i) => (
                  <div key={l} className="bg-ed-graphite p-6 phone:p-4" style={{ '--i': i } as CSSProperties}>
                    <dt className="sr-only">{l}</dt>
                    <dd>
                      <span className="block font-display text-[40px] font-semibold leading-none text-ed-milk phone:text-[28px]">
                        <Counter value={v} />
                      </span>
                      <span className="mt-2 block text-[14px] text-[#c9c5bc]">{l}</span>
                    </dd>
                  </div>
                ))}
              </dl>

              {data.pregnant_by_group.length > 0 && (
                <figure className="mt-8">
                  <figcaption className="text-[13px] font-semibold uppercase tracking-[0.08em] text-ed-mint">
                    Стельные по группам
                  </figcaption>
                  <ul className="mt-4 space-y-3">
                    {data.pregnant_by_group.map((g, i) => {
                      const share = g.total ? g.pregnant / g.total : 0
                      return (
                        <li
                          key={g.group}
                          className="grid grid-cols-[120px_minmax(0,1fr)_88px] items-center gap-3 text-[14px] phone:grid-cols-[92px_minmax(0,1fr)_64px]"
                        >
                          <span className="truncate text-[#d9d6cf]">{g.group}</span>
                          <span
                            className="h-2.5 overflow-hidden rounded-full bg-[rgba(245,241,232,0.12)]"
                            aria-hidden
                          >
                            <span
                              className="reveal-bar block h-full origin-left rounded-full bg-ed-mint"
                              style={{ width: `${share * 100}%`, transitionDelay: `${i * 90}ms` }}
                            />
                          </span>
                          <span className="text-right text-ed-milk">
                            {pct(share * 100)}{' '}
                            <span className="text-[12px] text-[#a9a59c]">· {num(g.total)}</span>
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                  <p className="mt-3 text-[12px] text-[#a9a59c]">По данным на {date(data.period_to)}</p>
                </figure>
              )}
            </div>
          ) : (
            <div className="reveal grid grid-cols-2 gap-3" aria-hidden>
              {[0, 1, 2, 3].map((k) => (
                <span key={k} className="h-28 rounded-[16px] bg-[rgba(245,241,232,0.08)]" />
              ))}
            </div>
          )}

          <div
            className="reveal rounded-[24px] bg-ed-sage p-8 text-ed-graphite phone:p-6"
            style={{ '--i': 1 } as CSSProperties}
          >
            <h3 className="font-display text-[24px] font-semibold">Осеменения без самообмана</h3>
            <p className="mt-3 text-[15px] leading-[1.6]">
              Доля стельных по результатам УЗИ сравнивается со средним по стаду — по быкам, техникам и номеру
              попытки. При малом количестве данных вывод <Mark tone="milk">не объявляется</Mark> надёжным.
            </p>
            <IntervalSketch />
          </div>
        </div>
      </Container>
    </section>
  )
}
