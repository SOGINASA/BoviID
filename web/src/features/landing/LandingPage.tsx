import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowRight, CalendarDays, FileText, Menu, ShieldCheck, X } from 'lucide-react'
import { api } from '@/api/client'
import { useMe } from '@/api/queries'
import { ButtonLink } from '@/ui/Button'
import { Logo, OrnamentBand } from '@/ui/brand'
import { useCountUp } from '@/lib/motion'
import { date, num, plural } from '@/lib/format'

interface Overview {
  animals: number
  in_herd: number
  lactating: number
  sheets: number
  rows: number
  fixed: number
  review: number
  accepted: number
  events: number
  milk_tests: number
  vet_procedures: number
  treatments: number
  period_from: string | null
  period_to: string
  from_calving_log: number
  milk_withhold_now: number
  milk_withhold_drugs: string[]
  pregnant_by_group: { group: string; total: number; pregnant: number }[]
}

const useOverview = () =>
  useQuery({
    queryKey: ['public-overview'],
    queryFn: () => api.get<Overview>('/public/overview'),
    staleTime: Infinity,
    retry: 1,
  })

function Counter({ value }: { value: number | undefined }) {
  const { n, ref } = useCountUp(value)
  return <span ref={ref as React.RefObject<HTMLSpanElement>}>{value == null ? '—' : num(n)}</span>
}

const links = [
  ['#passport', 'Паспорт'],
  ['#milk', 'Контроль молока'],
  ['#pilot', 'Пилот'],
] as const

function Nav({ authed }: { authed: boolean }) {
  const [open, setOpen] = useState(false)

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-[rgba(247,244,236,0.86)] backdrop-blur-md">
      <div className="mx-auto flex h-[72px] max-w-[1240px] items-center gap-10 px-8 phone:px-5">
        <Link to="/" aria-label="BoviID — главная">
          <Logo />
        </Link>
        <nav aria-label="Разделы" className="flex items-center gap-1 tablet:hidden">
          {links.map(([href, label]) => (
            <a
              key={href}
              href={href}
              className="rounded-full px-3 py-1.5 text-sm text-muted transition-colors hover:bg-[rgba(28,36,32,0.05)] hover:text-ink"
            >
              {label}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-4">
          <ButtonLink to={authed ? '/today' : '/login'} variant="primary" size="md" className="phone:hidden">
            {authed ? 'Рабочий экран' : 'Открыть демо'} <ArrowRight size={15} aria-hidden />
          </ButtonLink>
          <button
            type="button"
            aria-expanded={open}
            aria-label={open ? 'Закрыть разделы' : 'Открыть разделы'}
            onClick={() => setOpen((value) => !value)}
            className="hidden h-11 w-11 items-center justify-center rounded-full border border-border text-ink tablet:flex"
          >
            {open ? <X size={20} aria-hidden /> : <Menu size={20} aria-hidden />}
          </button>
        </div>
      </div>
      {open && (
        <nav aria-label="Разделы" className="hidden border-t border-border bg-bg px-5 py-3 tablet:block">
          {links.map(([href, label]) => (
            <a
              key={href}
              href={href}
              onClick={() => setOpen(false)}
              className="block rounded-lg px-3 py-3 text-md text-ink hover:bg-sunken"
            >
              {label}
            </a>
          ))}
          <Link
            to={authed ? '/today' : '/login'}
            className="block rounded-lg px-3 py-3 font-medium text-accent"
          >
            {authed ? 'Рабочий экран' : 'Открыть демо'}
          </Link>
        </nav>
      )}
    </header>
  )
}

function Hero({ overview, authed }: { overview?: Overview; authed: boolean }) {
  return (
    <section className="relative overflow-hidden">
      <div className="mx-auto grid min-h-[650px] max-w-[1240px] grid-cols-[0.94fr_1.06fr] items-center gap-14 px-8 py-14 tablet:min-h-0 tablet:grid-cols-1 tablet:gap-10 tablet:px-7 tablet:py-10 phone:px-5">
        <div className="relative z-10 py-8 tablet:py-0">
          <div className="enter mb-7 flex items-center gap-3 text-xs font-medium uppercase tracking-[0.14em] text-gold-ink">
            <span className="h-px w-8 bg-gold" />
            Цифровой паспорт КРС · СКО
          </div>
          <h1
            style={{ '--i': 1 } as React.CSSProperties}
            className="enter max-w-[620px] font-display text-[clamp(44px,5.1vw,72px)] font-medium leading-[1.02] tracking-[-0.055em]"
          >
            У каждого животного — <span className="text-accent">своя история.</span>
          </h1>
          <p
            style={{ '--i': 2 } as React.CSSProperties}
            className="enter mt-7 max-w-[490px] text-lg leading-[1.65] text-muted"
          >
            Осеменения, отёлы, удои и лечение собраны в одном паспорте. История остаётся последовательной, а
            исходные записи сохраняют ссылку на журнал.
          </p>
          <div
            style={{ '--i': 3 } as React.CSSProperties}
            className="enter mt-9 flex flex-wrap items-center gap-5"
          >
            <ButtonLink to={authed ? '/today' : '/login'} variant="primary" size="xl">
              {authed ? 'Открыть BoviID' : 'Посмотреть демо'} <ArrowRight size={17} aria-hidden />
            </ButtonLink>
            <a href="#passport" className="inline-flex items-center gap-2 py-3 text-md font-medium text-ink">
              Как это устроено <ArrowDown size={15} className="text-accent" aria-hidden />
            </a>
          </div>
          <div
            style={{ '--i': 4 } as React.CSSProperties}
            className="enter mt-14 grid max-w-[520px] grid-cols-3 border-t border-border pt-6 phone:mt-10 phone:gap-3"
          >
            {[
              [overview?.animals, 'паспортов'],
              [overview?.rows, `строк в ${overview?.sheets ?? 9} журналах`],
              [overview?.in_herd, 'животных в стаде'],
            ].map(([value, label]) => (
              <div key={label as string} className="pr-3">
                <div className="font-display text-[28px] font-medium leading-none tracking-tight phone:text-2xl">
                  <Counter value={value as number | undefined} />
                </div>
                <div className="mt-2 text-sm leading-5 text-muted phone:text-xs">{label}</div>
              </div>
            ))}
          </div>
          {overview?.period_to && (
            <p className="mt-3 text-xs text-faint">Данные по {date(overview.period_to)}</p>
          )}
        </div>

        <div
          className="enter relative rounded-2xl border border-border bg-surface p-2.5 shadow-lift"
          style={{ '--i': 2 } as React.CSSProperties}
        >
          <OrnamentBand className="mb-2 px-3 text-gold" opacity={0.55} height={12} />
          <div className="relative h-[540px] overflow-hidden rounded-xl bg-sunken tablet:h-[420px] phone:h-[340px]">
            <img
              src="/steppe-cow.jpg"
              alt="Корова на пастбище в степи Северного Казахстана"
              className="h-full w-full scale-[1.02] object-cover object-[58%_center] transition-transform duration-[1200ms] ease-out hover:scale-[1.06]"
              fetchPriority="high"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#17231e]/60 via-transparent to-[#17231e]/5" />
            <div className="absolute bottom-0 left-0 right-0 flex items-end justify-between gap-4 p-7 text-white phone:p-5">
              <div>
                <div className="text-[11px] uppercase tracking-[0.16em] text-white/80">
                  Северный Казахстан
                </div>
                <div className="mt-1 font-display text-xl font-medium">История, которой можно доверять</div>
              </div>
              <div className="hidden border-l border-white/35 pl-4 text-right text-xs leading-5 text-white/80 phone:hidden tablet:block">
                Источник каждой
                <br />
                записи сохранён
              </div>
            </div>
          </div>
        </div>
      </div>
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-36 -left-36 h-72 w-72 rounded-full bg-[rgba(201,162,39,0.16)] blur-3xl"
      />
    </section>
  )
}

const capabilities = [
  {
    number: '01',
    icon: FileText,
    title: 'Паспорт животного',
    text: 'Родословная, осеменения, отёлы, лактации, здоровье и перемещения — в одной последовательной истории.',
  },
  {
    number: '02',
    icon: CalendarDays,
    title: 'Рабочий день фермы',
    text: 'Списки на сегодня помогают не пропустить проверку стельности, ожидаемый отёл и другие важные сроки.',
  },
  {
    number: '03',
    icon: ShieldCheck,
    title: 'Проверяемый источник',
    text: 'У импортированной записи остаются название журнала и строка, откуда она пришла.',
  },
]

function Passport() {
  return (
    <section id="passport" className="scroll-mt-24 border-y border-border bg-raised">
      <div className="mx-auto max-w-[1240px] px-8 py-24 tablet:px-7 tablet:py-16 phone:px-5">
        <div className="grid grid-cols-[0.8fr_1.2fr] gap-16 tablet:grid-cols-1 tablet:gap-10">
          <div className="max-w-[420px]">
            <div className="eyebrow text-gold-ink">Один паспорт · все службы</div>
            <h2 className="mt-4 font-display text-4xl font-medium leading-[1.1] tracking-[-0.04em] tablet:text-3xl">
              Меньше поиска.
              <br />
              Больше ясности.
            </h2>
            <p className="mt-5 text-md leading-7 text-muted">
              Важные сведения больше не приходится собирать по разным таблицам и бумажным журналам.
            </p>
          </div>
          <div className="divide-y divide-border border-y border-border">
            {capabilities.map(({ number, icon: Icon, title, text }) => (
              <article
                key={number}
                className="grid grid-cols-[52px_1fr] items-start gap-4 py-6 phone:grid-cols-[38px_1fr] phone:gap-3"
              >
                <span className="font-mono text-xs text-gold-ink">{number}</span>
                <div>
                  <div className="flex items-center gap-2.5">
                    <Icon size={17} className="text-accent" aria-hidden />
                    <h3 className="text-lg font-medium">{title}</h3>
                  </div>
                  <p className="mt-2 max-w-[600px] text-sm leading-6 text-muted">{text}</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

function Milk({ overview }: { overview?: Overview }) {
  return (
    <section id="milk" className="scroll-mt-24 bg-ink text-white">
      <div className="mx-auto grid max-w-[1240px] grid-cols-[1.05fr_0.95fr] items-center gap-16 px-8 py-24 tablet:grid-cols-1 tablet:gap-10 tablet:px-7 tablet:py-16 phone:px-5">
        <div>
          <div className="eyebrow text-[#d6c078]">Контроль молока</div>
          <h2 className="mt-4 max-w-[570px] font-display text-4xl font-medium leading-[1.08] tracking-[-0.04em] tablet:text-3xl">
            Ограничение видно всей команде.
          </h2>
          <p className="mt-5 max-w-[590px] text-md leading-7 text-[#c5ccc7]">
            После лечения оператор видит, каким животным нельзя сдавать молоко и до какой даты действует
            ограничение. Запись сохраняется в паспорте и попадает в рабочий список.
          </p>
          <div className="mt-8 flex items-center gap-3 text-sm text-[#d6c078]">
            <span className="h-px w-8 bg-gold" />
            Срок определяется при сохранении лечения
          </div>
        </div>
        <div className="border-l border-white/15 pl-10 tablet:border-l-0 tablet:border-t tablet:pl-0 tablet:pt-8">
          <div className="text-[11px] uppercase tracking-[0.16em] text-white/60">Период данных</div>
          <div className="mt-3 font-mono text-sm text-white/75">
            {overview?.period_to ? date(overview.period_to) : '—'}
          </div>
          <div className="mt-8 font-display text-[64px] font-medium leading-none tracking-[-0.05em] text-[#f0d98a] phone:text-[52px]">
            <Counter value={overview?.milk_withhold_now} />
          </div>
          <div className="mt-2 text-sm text-white/65">
            {plural(overview?.milk_withhold_now ?? 0, 'животное', 'животных', 'животных')} под ограничением по
            данным журнала
          </div>
          {overview?.milk_withhold_drugs && overview.milk_withhold_drugs.length > 0 && (
            <p className="mt-5 max-w-[420px] text-sm leading-6 text-white/60">
              В журнале указаны: {overview.milk_withhold_drugs.slice(0, 3).join(', ')}
              {overview.milk_withhold_drugs.length > 3 ? ' и другие препараты' : ''}.
            </p>
          )}
        </div>
      </div>
    </section>
  )
}

function Pilot() {
  const steps = [
    ['Подготовить', 'Собрать выгрузки и сохранить исходные журналы.'],
    ['Проверить', 'Разобрать неоднозначные записи с профильными специалистами.'],
    ['Продолжить', 'Вносить новые события в единую историю с планшета.'],
  ]
  return (
    <section id="pilot" className="scroll-mt-24">
      <div className="mx-auto max-w-[1240px] px-8 py-24 tablet:px-7 tablet:py-16 phone:px-5">
        <div className="flex items-end justify-between gap-8 tablet:flex-col tablet:items-start">
          <div>
            <div className="eyebrow text-gold-ink">Пилот · Петропавловск</div>
            <h2 className="mt-4 font-display text-4xl font-medium tracking-[-0.04em] tablet:text-3xl">
              Начать можно постепенно.
            </h2>
          </div>
          <p className="max-w-[430px] text-md leading-7 text-muted">
            Сначала — аккуратно перенести историю, затем подтвердить спорные записи и перейти к новым
            событиям.
          </p>
        </div>
        <ol className="mt-12 grid grid-cols-3 border-y border-border tablet:grid-cols-1">
          {steps.map(([title, text], i) => (
            <li
              key={title}
              className="border-r border-border px-7 py-7 first:pl-0 last:border-0 tablet:border-b tablet:border-r-0 tablet:px-0 tablet:last:border-b-0"
            >
              <div className="font-mono text-xs text-gold-ink">0{i + 1}</div>
              <h3 className="mt-4 text-lg font-medium">{title}</h3>
              <p className="mt-2 max-w-[300px] text-sm leading-6 text-muted">{text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

function FinalCta({ authed }: { authed: boolean }) {
  return (
    <section className="pb-20 tablet:pb-14">
      <div className="mx-auto max-w-[1240px] px-8 tablet:px-7 phone:px-5">
        <div className="relative overflow-hidden rounded-2xl bg-accent px-10 py-12 text-white shadow-lift tablet:px-7 phone:px-5">
          <OrnamentBand className="absolute inset-x-0 top-3 text-white" opacity={0.2} height={14} />
          <div className="relative flex items-center justify-between gap-8 tablet:flex-col tablet:items-start">
            <div>
              <h2 className="font-display text-3xl font-medium tracking-[-0.03em]">
                Посмотрите, как это работает.
              </h2>
              <p className="mt-2 text-sm text-white/75">Демо доступно для четырёх рабочих ролей.</p>
            </div>
            <ButtonLink to={authed ? '/today' : '/login'} variant="gold" size="xl">
              {authed ? 'Открыть BoviID' : 'Войти в демо'} <ArrowRight size={17} aria-hidden />
            </ButtonLink>
          </div>
        </div>
      </div>
    </section>
  )
}

export default function LandingPage() {
  const me = useMe()
  const overview = useOverview()
  const authed = !!me.data

  useEffect(() => {
    document.title = 'BoviID — цифровой паспорт КРС'
  }, [])

  return (
    <div className="min-h-screen bg-bg">
      <Nav authed={authed} />
      <main>
        <Hero overview={overview.data} authed={authed} />
        <OrnamentBand className="text-gold" opacity={0.45} height={14} />
        <Passport />
        <Milk overview={overview.data} />
        <Pilot />
        <FinalCta authed={authed} />
      </main>
      <footer className="border-t border-border bg-[#f2eee4]">
        <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-6 px-8 py-9 tablet:px-7 phone:px-5">
          <div>
            <Logo />
            <p className="mt-3 max-w-[450px] text-xs leading-5 text-muted">
              Цифровой паспорт КРС для молочно-животноводческого комплекса ТОО «Якорь-СК»,
              Северо-Казахстанская область.
            </p>
          </div>
          <div className="text-xs text-muted">
            AI Industry Hackathon by SKO Hub · 2026
            {overview.data && (
              <div className="mt-1 text-[11px] text-faint">
                Данные: {date(overview.data.period_from)} — {date(overview.data.period_to)}
              </div>
            )}
          </div>
        </div>
        <OrnamentBand className="text-gold" opacity={0.35} height={12} />
      </footer>
    </div>
  )
}
