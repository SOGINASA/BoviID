import type { CSSProperties } from 'react'
import { ArrowRight } from 'lucide-react'
import { ButtonLink } from '@/ui/Button'
import { Logo } from '@/ui/brand'
import { date } from '@/lib/format'
import { Container, Mark, type Overview } from '../shared'

const PILOT = [
  ['Подготовить', 'Собрать выгрузки служб и сохранить исходные журналы.'],
  ['Проверить', 'Разобрать спорные записи вместе с зоотехником и ветврачом.'],
  ['Вести дальше', 'Новые события — сразу в паспорт, с планшета в коровнике.'],
]

/** Pilot context, final call to action and footer. */
export function Closing({ authed, data }: { authed: boolean; data?: Overview }) {
  return (
    <>
      <section
        aria-labelledby="pilot-title"
        className="bg-ed-milk pb-24 pt-28 tablet:pt-20 phone:pb-16 phone:pt-16"
      >
        <Container>
          <div className="reveal flex flex-wrap items-end justify-between gap-6">
            <div>
              <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.14em] text-ed-graphite">
                <span aria-hidden className="h-px w-8 bg-ed-graphite" />
                Пилот · Северо-Казахстанская область
              </div>
              <h2
                id="pilot-title"
                className="mt-5 font-display text-[40px] font-semibold leading-[1.1] tracking-[-0.03em] text-ed-graphite tablet:text-[32px] phone:text-[28px]"
              >
                Начать можно постепенно
              </h2>
            </div>
            <p className="max-w-[28rem] text-[16px] leading-[1.6] text-[#4d4d4d]">
              Пилот — молочно-животноводческий комплекс ТОО «Якорь-СК». Сначала переносится история, потом
              спорное проверяют специалисты.
            </p>
          </div>
          <ol className="mt-12 grid grid-cols-3 border-y border-[rgba(51,51,51,0.18)] tablet:grid-cols-1">
            {PILOT.map(([t, d], i) => (
              <li
                key={t}
                className="reveal border-r border-[rgba(51,51,51,0.18)] p-7 first:pl-0 last:border-r-0 tablet:border-b tablet:border-r-0 tablet:px-0 tablet:last:border-b-0"
                style={{ '--i': i } as CSSProperties}
              >
                <span className="grid h-9 w-9 place-items-center rounded-full bg-ed-mint font-mono text-[13px] font-semibold text-ed-graphite">
                  0{i + 1}
                </span>
                <h3 className="mt-5 text-[19px] font-semibold text-ed-graphite">{t}</h3>
                <p className="mt-2 max-w-[30ch] text-[15px] leading-[1.55] text-[#4d4d4d]">{d}</p>
              </li>
            ))}
          </ol>
        </Container>
      </section>

      <section aria-labelledby="cta-title" className="bg-ed-milk pb-24 phone:pb-16">
        <Container>
          <div className="reveal relative overflow-hidden rounded-[32px] bg-ed-sage px-12 py-16 tablet:px-8 tablet:py-12 phone:rounded-[24px] phone:px-6 phone:py-10">
            <span
              aria-hidden
              className="absolute -right-16 -top-16 h-64 w-64 rounded-full bg-ed-mint phone:h-40 phone:w-40"
            />
            <span aria-hidden className="absolute -bottom-10 right-40 h-24 w-24 bg-ed-peach tablet:hidden" />
            <div className="relative max-w-[640px]">
              <h2
                id="cta-title"
                className="font-display text-[44px] font-semibold leading-[1.08] tracking-[-0.03em] text-ed-graphite tablet:text-[34px] phone:text-[28px]"
              >
                Посмотрите, как это работает <Mark tone="milk">на данных фермы</Mark>
              </h2>
              <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-3">
                <ButtonLink
                  to={authed ? '/today' : '/login'}
                  variant="primary"
                  size="xl"
                  className="phone:w-full"
                >
                  {authed ? 'Открыть рабочий экран' : 'Открыть демо'} <ArrowRight size={18} aria-hidden />
                </ButtonLink>
                <span className="text-[15px] text-ed-graphite">Демо доступно для четырёх рабочих ролей</span>
              </div>
            </div>
          </div>
        </Container>
      </section>

      <footer className="border-t border-[rgba(51,51,51,0.12)] bg-ed-milk pb-[env(safe-area-inset-bottom)]">
        <Container className="flex flex-wrap items-start justify-between gap-6 py-10">
          <div>
            <Logo />
            <p className="mt-3 max-w-[460px] text-[13px] leading-5 text-[#5e5e5e]">
              Цифровой паспорт КРС для молочно-животноводческого комплекса ТОО «Якорь-СК»,
              Северо-Казахстанская область.
            </p>
          </div>
          <div className="text-[13px] text-[#5e5e5e]">
            AI Industry Hackathon by SKO Hub · 2026
            {data?.period_to && (
              <div className="mt-1 text-[12px]">
                Данные: {data.period_from ? `${date(data.period_from)} — ` : 'по '}
                {date(data.period_to)}
              </div>
            )}
          </div>
        </Container>
      </footer>
    </>
  )
}
