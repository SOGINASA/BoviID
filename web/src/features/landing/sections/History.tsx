import type { CSSProperties } from 'react'
import { ArrowRightLeft, Baby, Droplets, Heart, Stethoscope, Truck, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/cn'
import { Container, Mark, SectionHead } from '../shared'

interface Stage {
  icon: LucideIcon
  title: string
  text: string
  source: string
  tone: 'mint' | 'peach' | 'milk'
}

// Source names are the real sheet names of the customer file; rows are not shown — only where data comes from.
const STAGES: Stage[] = [
  {
    icon: Truck,
    title: 'Происхождение',
    text: 'Рождение или поступление, мать и отец, ИНЖ и инвентарный номер',
    source: 'Реестр',
    tone: 'milk',
  },
  {
    icon: Heart,
    title: 'Осеменения и УЗИ',
    text: 'Бык, техник, способ выявления охоты, результат УЗИ',
    source: 'Осеменения',
    tone: 'mint',
  },
  { icon: Baby, title: 'Отёлы', text: 'Ход отёла, телёнок, его вес и номер', source: 'Отёлы', tone: 'peach' },
  {
    icon: Droplets,
    title: 'Лактации и дойки',
    text: 'Контрольные дойки по лактациям: удой, жир, белок, сом. клетки',
    source: 'Контрольные дойки',
    tone: 'mint',
  },
  {
    icon: Stethoscope,
    title: 'Лечение и процедуры',
    text: 'Диагнозы, препараты, сроки ожидания, исследования и вакцинации',
    source: 'Ветжурнал · Ветмероприятия',
    tone: 'peach',
  },
  {
    icon: ArrowRightLeft,
    title: 'Перемещения и выбытие',
    text: 'Переводы между группами, продажа или выбраковка по акту',
    source: 'Перемещения · Выбытие',
    tone: 'milk',
  },
]

const toneBg = { mint: 'bg-ed-mint', peach: 'bg-ed-peach', milk: 'bg-ed-milk' } as const

/** One animal, one line: six groups of events gathered from nine journals (real markup, not a screenshot). */
export function History() {
  return (
    <section
      id="history"
      aria-labelledby="history-title"
      className="scroll-mt-20 bg-ed-sage py-28 tablet:py-20 phone:py-16"
    >
      <Container>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] items-end gap-12 tablet:grid-cols-1 tablet:gap-6">
          <SectionHead
            id="history-title"
            eyebrow="Паспорт животного"
            title={
              <>
                Не девять разрозненных журналов, а <Mark tone="milk">последовательная история</Mark>
              </>
            }
          />
          <p
            className="reveal max-w-[30rem] text-[17px] leading-[1.6] text-ed-graphite phone:text-[16px]"
            style={{ '--i': 1 } as CSSProperties}
          >
            Каждая служба продолжает вести своё, а паспорт собирает записи в одну линию — от рождения до
            сегодняшнего дня. У импортированной записи видно, из какого журнала она пришла.
          </p>
        </div>

        <ol className="history-line reveal relative mt-16 grid grid-cols-6 gap-5 tablet:grid-cols-3 tablet:gap-y-10 phone:mt-10 phone:grid-cols-1 phone:gap-0 phone:pl-[60px]">
          {/* axis: horizontal on wide screens, vertical on phones */}
          <span
            aria-hidden
            className="history-axis absolute left-0 right-0 top-[22px] h-0 border-t-[1.5px] border-dashed border-ed-graphite tablet:hidden"
          />
          <span
            aria-hidden
            className="history-axis-v absolute bottom-6 left-[21px] top-6 hidden w-0 border-l-[1.5px] border-dashed border-ed-graphite phone:block"
          />
          {STAGES.map((s, i) => {
            const Icon = s.icon
            return (
              <li
                key={s.title}
                className="history-stage relative phone:pb-8 phone:last:pb-0"
                style={{ '--i': i } as CSSProperties}
              >
                <span
                  className={cn(
                    'history-node relative z-10 grid h-11 w-11 place-items-center rounded-full border-[1.5px] border-ed-graphite text-ed-graphite',
                    toneBg[s.tone],
                    'phone:absolute phone:-left-[60px] phone:top-0',
                  )}
                >
                  <Icon size={19} aria-hidden />
                </span>
                <h3 className="mt-5 text-[17px] font-semibold leading-snug text-ed-graphite phone:mt-0 phone:pt-2">
                  {s.title}
                </h3>
                <p className="mt-1.5 text-[14px] leading-[1.55] text-ed-graphite">{s.text}</p>
                <p className="mt-3 inline-flex items-start gap-1.5 rounded-sm bg-[rgba(245,241,232,0.65)] px-2 py-1 font-mono text-[11px] leading-4 text-ed-graphite">
                  <span aria-hidden className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-ed-graphite" />
                  {s.source}
                </p>
              </li>
            )
          })}
        </ol>

        <div className="reveal mt-14 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-[rgba(51,51,51,0.25)] pt-6 text-[15px] text-ed-graphite phone:mt-10">
          <span className="font-semibold">Так выглядит запись в паспорте:</span>
          <span className="inline-flex flex-wrap items-baseline gap-x-2 rounded-[10px] bg-ed-milk px-3 py-2">
            <span className="font-mono text-[13px]">14.10</span>
            <span className="font-medium">Лечение · мастит</span>
            <span className="text-[12px] text-[#5e5e5e]">источник: Ветжурнал, стр. 412</span>
          </span>
          <span className="text-[13px] text-ed-graphite">пример формата из ТЗ, не реальная запись</span>
        </div>
      </Container>
    </section>
  )
}
