import { ArrowDown, ArrowRight } from 'lucide-react'
import type { CSSProperties } from 'react'
import { ButtonLink } from '@/ui/Button'
import { date } from '@/lib/format'
import { Container, Counter, Eyebrow, Illustration, Mark, type Overview } from '../shared'

const i = (n: number) => ({ '--i': n }) as CSSProperties

function Metrics({ data, loading }: { data?: Overview; loading: boolean }) {
  // error → hide the block entirely (never show dashes that read like zeros)
  if (!data && !loading) return null
  const items: [number | undefined, string][] = [
    [data?.animals, 'паспортов животных'],
    [data?.rows, `строк в ${data?.sheets ?? 9} журналах служб`],
    [data?.in_herd, 'животных в стаде'],
  ]
  return (
    <div className="enter mt-12 phone:mt-9" style={i(5)}>
      <dl className="grid max-w-[560px] grid-cols-3 gap-6 border-t border-[rgba(51,51,51,0.18)] pt-6 phone:gap-3">
        {items.map(([v, label]) => (
          <div key={label}>
            <dt className="sr-only">{label}</dt>
            <dd>
              {v == null ? (
                <span className="skeleton block h-8 w-20 rounded-sm" aria-hidden />
              ) : (
                <span className="block font-display text-[32px] font-semibold leading-none tracking-tight text-ed-graphite phone:text-[24px]">
                  <Counter value={v} />
                </span>
              )}
              <span className="mt-2 block text-sm leading-5 text-[#5e5e5e] phone:text-[12px]">{label}</span>
            </dd>
          </div>
        ))}
      </dl>
      {data?.period_to && (
        <p className="mt-3 text-xs text-[#5e5e5e]">
          Данные файла комплекса{data.period_from ? ` за ${date(data.period_from)} — ` : ' по '}
          {date(data.period_to)}
        </p>
      )}
    </div>
  )
}

/** First screen: label, heading with a mint «плашка», lead, CTA, illustration in an asymmetric field. */
export function Hero({ authed, data, loading }: { authed: boolean; data?: Overview; loading: boolean }) {
  return (
    <section aria-labelledby="hero-title" className="relative overflow-hidden bg-ed-milk">
      {/* quiet geometry: grid lines and one arc, CSS only */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(51,51,51,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(51,51,51,0.05)_1px,transparent_1px)] bg-[size:96px_96px]"
      />
      <Container className="relative grid min-h-[min(760px,calc(100vh-72px))] grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] items-center gap-14 py-16 tablet:min-h-0 tablet:grid-cols-1 tablet:gap-10 tablet:py-12 phone:py-8">
        <div>
          <div className="enter" style={i(0)}>
            <Eyebrow>Цифровой паспорт КРС · Северный Казахстан</Eyebrow>
          </div>
          <h1
            id="hero-title"
            className="enter mt-7 font-display text-[clamp(40px,5vw,68px)] font-semibold leading-[1.04] tracking-[-0.04em] text-ed-graphite phone:mt-5"
            style={i(1)}
          >
            У каждого животного — <Mark tone="mint">своя история</Mark>
          </h1>
          <p
            className="enter mt-7 max-w-[34rem] text-lg leading-[1.65] text-[#4d4d4d] phone:mt-5 phone:text-[16px]"
            style={i(2)}
          >
            Осеменения, отёлы, удои, лечение и перемещения собраны в одном паспорте. У импортированных событий
            остаётся ссылка на исходный журнал.
          </p>
          <div className="enter mt-9 flex flex-wrap items-center gap-x-6 gap-y-3 phone:mt-7" style={i(3)}>
            <ButtonLink
              to={authed ? '/today' : '/login'}
              variant="primary"
              size="xl"
              className="phone:w-full"
            >
              {authed ? 'Открыть рабочий экран' : 'Открыть демо'} <ArrowRight size={18} aria-hidden />
            </ButtonLink>
            <a
              href="#how"
              className="group inline-flex items-center gap-2 py-2 text-[16px] font-medium text-ed-graphite underline-offset-4 hover:underline"
            >
              Как это работает
              <ArrowDown
                size={16}
                aria-hidden
                className="transition-transform duration-300 group-hover:translate-y-0.5"
              />
            </a>
          </div>
          <Metrics data={data} loading={loading} />
        </div>

        <div className="enter relative tablet:order-first phone:order-none" style={i(2)}>
          <span aria-hidden className="absolute -left-5 -top-5 h-24 w-24 bg-ed-peach tablet:hidden" />
          <span
            aria-hidden
            className="absolute -bottom-5 -right-5 h-32 w-32 rounded-full border-[1.5px] border-ed-graphite tablet:hidden"
          />
          <div className="relative overflow-hidden rounded-[28px] bg-ed-sage phone:rounded-[22px]">
            <Illustration
              name="hero-cow"
              widths={[768, 1536]}
              ratio="3 / 2"
              eager
              sizes="(max-width: 1023px) 100vw, 640px"
              alt="Иллюстрация: голштинская корова с ушной биркой рядом с линией событий её жизни"
              className="landing-float"
            />
          </div>
        </div>
      </Container>
    </section>
  )
}
