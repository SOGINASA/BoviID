import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowRight,
  BookOpen,
  CalendarCheck,
  ClipboardList,
  FileSpreadsheet,
  FileUp,
  HardDrive,
  Menu,
  MonitorSmartphone,
  Printer,
  QrCode,
  ShieldCheck,
  Stethoscope,
  Table2,
  Users,
  X,
} from 'lucide-react'
import { api } from '@/api/client'
import { useMe } from '@/api/queries'
import { ButtonLink } from '@/ui/Button'
import { CowIllustration, Horn, HornDivider, Logo, OrnamentBand, Rosette } from '@/ui/brand'
import { cn } from '@/lib/cn'
import { useCountUp, useReveal } from '@/lib/motion'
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

function Counter({ value, className }: { value: number | undefined; className?: string }) {
  const { n, ref } = useCountUp(value)
  return (
    <span ref={ref as React.RefObject<HTMLSpanElement>} className={className}>
      {value == null ? '—' : num(n)}
    </span>
  )
}

// ----------------------------------------------------------------- nav

const LINKS = [
  ['#problem', 'Проблема'],
  ['#features', 'Возможности'],
  ['#milk', 'Молоко не сдавать'],
  ['#pilot', 'Пилот'],
] as const

function Nav({ authed }: { authed: boolean }) {
  const [scrolled, setScrolled] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const h = () => setScrolled(window.scrollY > 8)
    h()
    window.addEventListener('scroll', h, { passive: true })
    return () => window.removeEventListener('scroll', h)
  }, [])
  return (
    <header
      className={cn(
        'sticky top-0 z-40 transition-[background-color,box-shadow,border-color] duration-300',
        scrolled
          ? 'border-b border-border bg-[rgba(247,244,236,0.85)] backdrop-blur-md'
          : 'border-b border-transparent',
      )}
    >
      <div className="mx-auto flex h-[72px] max-w-[1200px] items-center gap-8 px-6 phone:px-4">
        <Link to="/" aria-label="BoviID — главная">
          <Logo />
        </Link>
        <nav aria-label="Разделы" className="flex gap-1 tablet:hidden">
          {LINKS.map(([href, label]) => (
            <a
              key={href}
              href={href}
              className="rounded-full px-3.5 py-2 text-md text-muted transition-colors hover:bg-[rgba(28,36,32,0.05)] hover:text-ink"
            >
              {label}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {authed ? (
            <ButtonLink to="/today" variant="primary">
              Открыть BoviID <ArrowRight size={16} aria-hidden />
            </ButtonLink>
          ) : (
            <>
              <ButtonLink to="/login" variant="ghost" className="phone:hidden">
                Войти
              </ButtonLink>
              <ButtonLink to="/login" variant="primary">
                Демо для жюри
              </ButtonLink>
            </>
          )}
          <button
            className="hidden h-10 w-10 place-items-center rounded-full hover:bg-sunken tablet:grid"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-label="Разделы страницы"
          >
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>
      {open && (
        <nav
          aria-label="Разделы"
          className="mx-4 mb-3 hidden flex-col rounded-lg border border-border bg-surface p-2 shadow-pop animate-[pop_220ms_var(--ease-out)] tablet:flex"
        >
          {LINKS.map(([href, label]) => (
            <a
              key={href}
              href={href}
              onClick={() => setOpen(false)}
              className="rounded-sm px-3 py-3 text-md hover:bg-sunken"
            >
              {label}
            </a>
          ))}
        </nav>
      )}
    </header>
  )
}

// ----------------------------------------------------------------- hero

function FloatChip({
  children,
  className,
  delay = 0,
}: {
  children: ReactNode
  className?: string
  delay?: number
}) {
  return (
    <div
      className={cn(
        'absolute flex items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-2 text-sm shadow-lift enter float',
        className,
      )}
      style={{ '--i': delay, animationDelay: `${delay * 120}ms, ${delay * 700}ms` } as React.CSSProperties}
    >
      {children}
    </div>
  )
}

function Hero({ o, authed }: { o: Overview | undefined; authed: boolean }) {
  return (
    <section className="relative overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute -right-40 -top-40 h-[520px] w-[520px] rounded-full bg-[radial-gradient(circle,rgba(201,162,39,0.14),transparent_65%)]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -left-32 top-40 h-[420px] w-[420px] rounded-full bg-[radial-gradient(circle,rgba(11,110,117,0.10),transparent_65%)]"
      />
      <div className="relative mx-auto grid max-w-[1200px] grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] items-center gap-10 px-6 pb-16 pt-10 tablet:grid-cols-1 tablet:pb-10 tablet:pt-4 phone:px-4">
        <div>
          <div
            className="enter inline-flex items-center gap-2 rounded-full border border-border bg-surface py-1 pl-1 pr-3.5 text-sm text-muted shadow-card"
            style={{ '--i': 0 } as React.CSSProperties}
          >
            <span className="rounded-full bg-gold-soft px-2.5 py-0.5 font-medium text-gold-ink">
              Кейс № 1
            </span>
            Цифровой паспорт КРС · СКО
          </div>
          <h1
            className="enter mt-6 font-display text-5xl font-semibold leading-[1.05] tracking-[-0.02em] tablet:text-4xl phone:text-[34px] phone:leading-[40px]"
            style={{ '--i': 1 } as React.CSSProperties}
          >
            Вся история коровы —{' '}
            <span className="relative whitespace-nowrap text-accent">
              на одном экране
              <svg
                aria-hidden
                viewBox="0 0 300 14"
                className="draw absolute -bottom-2 left-0 h-3 w-full text-gold"
                preserveAspectRatio="none"
              >
                <path
                  d="M2 10C60 3 140 2 298 7"
                  stroke="currentColor"
                  strokeWidth="4"
                  strokeLinecap="round"
                  fill="none"
                />
              </svg>
            </span>
          </h1>
          <p
            className="enter mt-6 max-w-[54ch] text-lg text-muted phone:text-md"
            style={{ '--i': 2 } as React.CSSProperties}
          >
            Осеменения, отёлы, удои, лечение и перемещения из девяти журналов служб сведены в единый паспорт —
            от рождения до сегодняшнего дня. Зоотехник, ветврач, оператор и руководитель видят своё и вносят
            новое сразу в систему.
          </p>
          <div className="enter mt-8 flex flex-wrap gap-3" style={{ '--i': 3 } as React.CSSProperties}>
            <ButtonLink to={authed ? '/today' : '/login'} variant="primary" size="xl">
              {authed ? 'Открыть BoviID' : 'Открыть демо'} <ArrowRight size={18} aria-hidden />
            </ButtonLink>
            <a
              href="#features"
              className="inline-flex h-14 items-center gap-2 rounded-lg px-6 text-lg font-medium text-ink transition-colors hover:bg-[rgba(28,36,32,0.05)]"
            >
              Что внутри
            </a>
          </div>
          <dl
            className="enter mt-10 grid max-w-[560px] grid-cols-3 gap-6 border-t border-border pt-6 phone:gap-3"
            style={{ '--i': 4 } as React.CSSProperties}
          >
            {[
              [o?.animals, 'паспортов животных'],
              [o?.rows, `строк из ${o?.sheets ?? 9} журналов`],
              [o?.in_herd, 'голов сейчас в стаде'],
            ].map(([v, l]) => (
              <div key={l as string}>
                <dt className="sr-only">{l}</dt>
                <dd>
                  <Counter
                    value={v as number | undefined}
                    className="block font-display text-3xl font-semibold tracking-tight phone:text-2xl"
                  />
                  <span className="mt-1 block text-sm text-muted">{l}</span>
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="relative mx-auto w-full max-w-[520px] tablet:max-w-[440px]">
          <div
            className="enter relative aspect-[480/440] rounded-2xl border border-border bg-raised shadow-lift"
            style={{ '--i': 2 } as React.CSSProperties}
          >
            <OrnamentBand
              className="absolute left-6 right-6 top-4 !w-auto text-gold"
              opacity={0.5}
              height={12}
            />
            <CowIllustration className="absolute inset-0 h-full w-full p-4 pt-8" />
          </div>
          <FloatChip className="-left-6 top-16 tablet:left-0" delay={4}>
            <span className="h-2 w-2 rounded-full bg-ok" aria-hidden />
            Стельная, 142 дн.
          </FloatChip>
          <FloatChip className="-right-4 top-[46%] phone:right-0" delay={5}>
            <span className="font-mono text-xs text-muted">ИНЖ</span>
            <span className="font-mono font-medium">KZT·146·509·510</span>
          </FloatChip>
          <FloatChip
            className="-bottom-4 left-10 border-[#f1c9c4] bg-danger-soft text-danger phone:left-2"
            delay={6}
          >
            <span className="pulse-dot h-2 w-2 rounded-full bg-danger text-danger" aria-hidden />
            Молоко не сдавать до 04.11
          </FloatChip>
        </div>
      </div>
    </section>
  )
}

// ----------------------------------------------------------------- problem

function Problem() {
  const sources = [
    {
      icon: BookOpen,
      title: 'Бумажные журналы',
      text: 'Осеменения и лечение пишут от руки, потом переносят',
    },
    {
      icon: FileSpreadsheet,
      title: 'Таблицы Excel',
      text: 'Реестр, перемещения, выбытие — каждая служба по-своему',
    },
    { icon: HardDrive, title: 'Программы служб', text: 'Контрольные дойки и лаборатория живут отдельно' },
  ]
  const chain = ['Пропустили осеменение', 'Сдвинулся отёл', 'Упал удой', 'Выросла себестоимость']
  return (
    <section id="problem" className="scroll-mt-20 py-20 tablet:py-14">
      <div className="mx-auto max-w-[1200px] px-6 phone:px-4">
        <div className="reveal max-w-[720px]">
          <div className="eyebrow text-gold-ink">Проблема</div>
          <h2 className="mt-3 text-4xl leading-tight tablet:text-3xl">
            История коровы лежит в трёх местах и у двух людей в памяти
          </h2>
          <p className="mt-4 text-lg text-muted">
            Чтобы решить, осеменять ли корову или выбраковать, приходится опрашивать нескольких специалистов.
            К ветпроверке и продаже документы собирают вручную, а с уходом сотрудника часть истории уходит
            вместе с ним.
          </p>
        </div>
        <div className="mt-12 grid grid-cols-[1fr_1fr_1fr_auto_1.1fr] items-stretch gap-4 tablet:grid-cols-1">
          {sources.map((s, i) => (
            <div
              key={s.title}
              className="reveal card card-hover p-6"
              style={{ '--i': i } as React.CSSProperties}
            >
              <span className="grid h-11 w-11 place-items-center rounded-lg bg-sunken text-muted">
                <s.icon size={22} aria-hidden />
              </span>
              <h3 className="mt-4 text-lg">{s.title}</h3>
              <p className="mt-1.5 text-md text-muted">{s.text}</p>
            </div>
          ))}
          <div
            className="reveal grid place-items-center text-gold tablet:py-1"
            style={{ '--i': 3 } as React.CSSProperties}
            aria-hidden
          >
            <ArrowRight size={28} className="tablet:rotate-90" />
          </div>
          <div
            className="reveal relative overflow-hidden rounded-xl bg-accent p-6 text-white shadow-lift"
            style={{ '--i': 4 } as React.CSSProperties}
          >
            <Rosette className="absolute -right-8 -top-8 h-36 w-36 text-[rgba(255,255,255,0.12)]" />
            <span className="grid h-11 w-11 place-items-center rounded-lg bg-[rgba(255,255,255,0.14)]">
              <ShieldCheck size={22} aria-hidden />
            </span>
            <h3 className="mt-4 text-lg text-white">Единый паспорт</h3>
            <p className="mt-1.5 text-md text-[#cfe7e5]">
              Одна карточка животного: кто, когда и что внёс — с источником каждой записи.
            </p>
          </div>
        </div>
        <ol
          className="reveal mt-10 flex flex-wrap items-center gap-x-3 gap-y-3 rounded-xl border border-dashed border-border-strong bg-raised px-6 py-5"
          aria-label="Как ошибка тянется дальше"
        >
          {chain.map((c, i) => (
            <li key={c} className="flex items-center gap-3">
              <span
                className={cn(
                  'flex items-center gap-2 rounded-full px-3.5 py-1.5 text-md',
                  i === chain.length - 1
                    ? 'bg-danger-soft font-medium text-danger'
                    : 'bg-surface text-ink shadow-card',
                )}
              >
                <span className="font-mono text-xs text-muted">{i + 1}</span>
                {c}
              </span>
              {i < chain.length - 1 && <ArrowRight size={16} className="text-faint" aria-hidden />}
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

// ----------------------------------------------------------------- features

function MiniTimeline() {
  const rows = [
    ['14.10', 'Лечение', 'Мастит · Мастиет форте', 'Ветжурнал, стр. 1412', 'text-danger'],
    ['02.10', 'Контр. дойка', '31,2 кг · жир 3,71', 'Контрольные дойки', ''],
    ['17.09', 'Осеменение', 'Қыран · по охоте', 'Осеменения, стр. 6066', ''],
  ]
  return (
    <div className="mt-6 space-y-2">
      {rows.map(([d, t, s, src, tone], i) => (
        <div
          key={d}
          className="reveal flex items-start gap-4 rounded-lg border border-border bg-surface px-4 py-3"
          style={{ '--i': i + 1 } as React.CSSProperties}
        >
          <span className="pt-0.5 font-mono text-sm text-muted">{d}</span>
          <div className="min-w-0">
            <div className={cn('text-md font-medium', tone)}>{t}</div>
            <div className="truncate text-sm text-muted">{s}</div>
            <div className="text-xs text-faint">{src}</div>
          </div>
        </div>
      ))}
    </div>
  )
}

function Feature({
  icon: Icon,
  title,
  text,
  children,
  className,
  i = 0,
}: {
  icon: typeof Table2
  title: string
  text: string
  children?: ReactNode
  className?: string
  i?: number
}) {
  return (
    <article
      className={cn('reveal card card-hover flex flex-col p-6', className)}
      style={{ '--i': i } as React.CSSProperties}
    >
      <span className="grid h-11 w-11 place-items-center rounded-lg bg-accent-soft text-accent">
        <Icon size={22} aria-hidden />
      </span>
      <h3 className="mt-4 text-xl">{title}</h3>
      <p className="mt-2 text-md text-muted">{text}</p>
      {children}
    </article>
  )
}

function Features({ o }: { o: Overview | undefined }) {
  const parts = o
    ? [
        { v: o.accepted, label: 'принято как есть', c: 'bg-ok' },
        { v: o.fixed, label: 'исправлено автоматически', c: 'bg-accent' },
        { v: o.review, label: 'ждёт человека', c: 'bg-gold' },
      ]
    : []
  return (
    <section id="features" className="scroll-mt-20 bg-[#f2eee4] py-20 tablet:py-14">
      <div className="mx-auto max-w-[1200px] px-6 phone:px-4">
        <div className="reveal flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-[640px]">
            <div className="eyebrow text-gold-ink">Возможности</div>
            <h2 className="mt-3 text-4xl leading-tight tablet:text-3xl">Шесть модулей, одна модель данных</h2>
          </div>
          <p className="max-w-[420px] text-md text-muted">
            Решение не привязано к доильному оборудованию: работает на Excel и CSV, которые есть у большинства
            ферм, и на ручном вводе с планшета.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-6 gap-5 tablet:grid-cols-2 phone:grid-cols-1">
          <Feature
            icon={Table2}
            title="Паспорт животного"
            text="ИНЖ и инвентарный номер, родословная в два поколения, осеменения, отёлы, лактации, лечение, вакцинации, перемещения и выбытие. У каждой записи — лист и строка источника."
            className="col-span-3 row-span-2 tablet:col-span-2 phone:col-span-1"
          >
            <MiniTimeline />
          </Feature>
          <Feature
            icon={FileUp}
            title="Честный импорт"
            text="Девять листов разных служб: видно, что исправлено автоматически, а что ждёт решения человека."
            className="col-span-3 tablet:col-span-2 phone:col-span-1"
            i={1}
          >
            {o && (
              <div className="mt-5">
                <div className="flex h-2.5 overflow-hidden rounded-full bg-sunken">
                  {parts.map((p) => (
                    <div
                      key={p.label}
                      className={cn('h-full origin-left animate-[grow-x_1s_var(--ease-out)_both]', p.c)}
                      style={{ width: `${(p.v / o.rows) * 100}%`, minWidth: 4 }}
                    />
                  ))}
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-3 text-sm">
                  {parts.map((p) => (
                    <div key={p.label}>
                      <dt className="flex items-center gap-1.5 text-muted">
                        <span className={cn('h-2 w-2 rounded-full', p.c)} aria-hidden />
                        {p.label}
                      </dt>
                      <dd className="mt-0.5 font-display text-xl font-semibold">{num(p.v)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </Feature>
          <Feature
            icon={ClipboardList}
            title="Картина стада"
            text="Головы по группам и состояниям, неполная история с причинами, тревоги по лейкозу. Клик по числу — список животных."
            className="col-span-3 tablet:col-span-2 phone:col-span-1"
            i={2}
          >
            {o && (
              <div className="mt-5 space-y-2.5">
                {o.pregnant_by_group.map((g, k) => (
                  <div key={g.group} className="flex items-center gap-3 text-sm">
                    <span className="w-20 shrink-0 text-muted">{g.group}</span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-sunken">
                      <span
                        className="block h-full origin-left rounded-full bg-ok animate-[grow-x_1s_var(--ease-out)_both]"
                        style={{
                          width: `${(g.pregnant / Math.max(1, g.total)) * 100}%`,
                          animationDelay: `${k * 120}ms`,
                        }}
                      />
                    </span>
                    <span className="w-16 shrink-0 text-right font-medium">
                      {num(g.pregnant)} / {num(g.total)}
                    </span>
                  </div>
                ))}
                <p className="pt-1 text-xs text-faint">Стельные по группам на {date(o.period_to)}</p>
              </div>
            )}
          </Feature>
          <Feature
            icon={Printer}
            title="Выписка и QR"
            text="Паспорт на A4 для ветконтроля и продажи; QR ведёт покупателя на страницу проверки."
            className="col-span-2 tablet:col-span-1"
            i={3}
          >
            <QrCode size={40} className="mt-auto pt-5 text-ink" aria-hidden />
          </Feature>
          <Feature
            icon={Users}
            title="Роли"
            text="Зоотехник, ветврач, оператор и руководитель видят и вносят данные в пределах своей работы. Права проверяет сервер."
            className="col-span-2 tablet:col-span-1"
            i={4}
          >
            <div className="mt-5 flex flex-wrap gap-2">
              {['Зоотехник', 'Ветврач', 'Оператор', 'Руководитель'].map((r) => (
                <span key={r} className="rounded-full border border-border bg-raised px-3 py-1 text-sm">
                  {r}
                </span>
              ))}
            </div>
          </Feature>
          <Feature
            icon={MonitorSmartphone}
            title="Планшет в коровнике"
            text="Формы в 3–5 полей, крупные кнопки, поиск по инв. №, ИНЖ в любом написании или кличке."
            className="col-span-2 tablet:col-span-2 phone:col-span-1"
            i={5}
          />
        </div>
      </div>
    </section>
  )
}

// ----------------------------------------------------------------- milk withhold (доп. задание)

function Milk({ o }: { o: Overview | undefined }) {
  return (
    <section id="milk" className="scroll-mt-20 py-20 tablet:py-14">
      <div className="mx-auto max-w-[1200px] px-6 phone:px-4">
        <div className="reveal relative overflow-hidden rounded-2xl bg-ink px-10 py-12 text-white shadow-lift tablet:px-6 tablet:py-10">
          <OrnamentBand className="absolute inset-x-0 top-0 text-gold" opacity={0.35} height={18} />
          <Rosette
            className="absolute -bottom-16 -right-16 h-64 w-64 text-[rgba(201,162,39,0.14)]"
            strokeWidth={1.8}
          />
          <div className="relative grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-12 tablet:grid-cols-1 tablet:gap-8">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full bg-[rgba(201,162,39,0.18)] px-3 py-1 text-sm font-medium text-[#f0d98a]">
                Доп. задание · проблема, которой нет в кейсе
              </span>
              <h2 className="mt-5 text-4xl leading-tight text-white tablet:text-3xl">Молоко не сдавать</h2>
              <p className="mt-4 text-lg text-[#c9cfcb]">
                После лечения антибиотиками молоко коровы нельзя сливать в общий танк, пока не истечёт срок
                ожидания. Иначе остатки препарата попадут в партию — и переработчик её забракует.
              </p>
              <dl className="mt-8 space-y-5">
                {[
                  [
                    'Откуда узнали',
                    'В ветжурнале есть колонка «Ожидание по молоку, дн.», но ни одна другая таблица её не использует. Доят коров операторы, которые ветжурнал не видят.',
                  ],
                  [
                    'Как закрываем',
                    'Срок считается на сервере при сохранении лечения. У оператора — список на экране «Сегодня» и печатный лист для доильного зала, в паспорте — красная плашка.',
                  ],
                ].map(([t, d]) => (
                  <div key={t} className="flex gap-4">
                    <Horn className="mt-1 h-4 w-8 shrink-0 text-gold" strokeWidth={3.4} />
                    <div>
                      <dt className="font-medium text-white">{t}</dt>
                      <dd className="mt-1 text-md text-[#c9cfcb]">{d}</dd>
                    </div>
                  </div>
                ))}
              </dl>
            </div>
            <div className="flex flex-col justify-center gap-4">
              <div className="rounded-xl bg-[rgba(255,255,255,0.06)] p-6 ring-1 ring-[rgba(255,255,255,0.1)]">
                <div className="eyebrow text-[#9aa39d]">Формула</div>
                <div className="mt-4 flex flex-wrap items-center gap-2 text-md">
                  {['дата лечения', '+', 'курс', '+', 'ожидание по молоку', '='].map((x, i) =>
                    x === '+' || x === '=' ? (
                      <span key={i} className="text-[#9aa39d]">
                        {x}
                      </span>
                    ) : (
                      <span key={i} className="rounded-full bg-[rgba(255,255,255,0.1)] px-3 py-1">
                        {x}
                      </span>
                    ),
                  )}
                  <span className="rounded-full bg-gold px-3 py-1 font-medium text-ink">можно сдавать с</span>
                </div>
              </div>
              {o && o.milk_withhold_drugs.length > 0 && (
                <div className="rounded-xl bg-[rgba(255,255,255,0.06)] p-6 ring-1 ring-[rgba(255,255,255,0.1)]">
                  <div className="eyebrow text-[#9aa39d]">Сроки ожидания из ветжурнала комплекса</div>
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {o.milk_withhold_drugs.map((d) => (
                      <li key={d} className="rounded-full bg-[rgba(255,255,255,0.08)] px-3 py-1 text-sm">
                        {d}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-4 text-sm text-[#9aa39d]">
                    На {date(o.period_to)} под ограничением — {num(o.milk_withhold_now)}{' '}
                    {plural(o.milk_withhold_now, 'корова', 'коровы', 'коров')}.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

// ----------------------------------------------------------------- pilot

function Pilot() {
  const steps = [
    { icon: HardDrive, t: 'Установка', d: 'Сервер комплекса или облако, одна команда docker compose up.' },
    {
      icon: FileUp,
      t: 'Перенос истории',
      d: 'Загрузка девяти таблиц служб; повторная загрузка дублей не создаёт.',
    },
    {
      icon: Stethoscope,
      t: 'Разбор очереди',
      d: 'Зоотехник и ветврач подтверждают спорные записи: «это она» или «новое животное».',
    },
    {
      icon: CalendarCheck,
      t: 'Ввод с даты X',
      d: 'Новые события вносятся только в BoviID — с планшета прямо в коровнике.',
    },
    {
      icon: FileSpreadsheet,
      t: 'Каждый месяц',
      d: 'Контрольные дойки догружаются тем же импортом из выгрузки системы доения.',
    },
  ]
  return (
    <section id="pilot" className="scroll-mt-20 pb-20 tablet:pb-14">
      <div className="mx-auto max-w-[1200px] px-6 phone:px-4">
        <div className="reveal max-w-[640px]">
          <div className="eyebrow text-gold-ink">Пилот в Петропавловске</div>
          <h2 className="mt-3 text-4xl leading-tight tablet:text-3xl">Как запустить у заказчика</h2>
        </div>
        <ol className="relative mt-12 grid grid-cols-5 gap-5 tablet:grid-cols-1">
          <span
            aria-hidden
            className="absolute left-[10%] right-[10%] top-[22px] h-px bg-[repeating-linear-gradient(90deg,var(--border-strong)_0_6px,transparent_6px_12px)] tablet:hidden"
          />
          {steps.map((s, i) => (
            <li
              key={s.t}
              className="reveal relative tablet:flex tablet:gap-4"
              style={{ '--i': i } as React.CSSProperties}
            >
              <span className="relative z-10 grid h-11 w-11 shrink-0 place-items-center rounded-full border-2 border-bg bg-gold text-ink shadow-card">
                <s.icon size={20} aria-hidden />
              </span>
              <div className="mt-4 tablet:mt-0">
                <div className="font-mono text-xs text-muted">шаг {i + 1}</div>
                <h3 className="mt-1 text-lg">{s.t}</h3>
                <p className="mt-1.5 text-md text-muted">{s.d}</p>
              </div>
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
      <div className="mx-auto max-w-[1200px] px-6 phone:px-4">
        <div className="reveal relative overflow-hidden rounded-2xl border border-border bg-surface px-10 py-14 text-center shadow-card tablet:px-6">
          <Rosette className="absolute -left-14 -top-14 h-48 w-48 text-gold-soft" strokeWidth={3} />
          <Rosette className="absolute -bottom-14 -right-14 h-48 w-48 text-accent-soft" strokeWidth={3} />
          <div className="relative">
            <h2 className="mx-auto max-w-[620px] text-4xl leading-tight tablet:text-3xl">
              Посмотрите на реальных данных комплекса
            </h2>
            <p className="mx-auto mt-4 max-w-[520px] text-lg text-muted">
              Четыре демо-входа — по одному на роль. Логины и пароли на странице входа.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <ButtonLink to={authed ? '/today' : '/login'} variant="primary" size="xl">
                {authed ? 'Открыть BoviID' : 'Войти в демо'} <ArrowRight size={18} aria-hidden />
              </ButtonLink>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

export default function LandingPage() {
  const me = useMe()
  const o = useOverview()
  const ref = useReveal<HTMLDivElement>()
  const authed = !!me.data
  useEffect(() => {
    document.title = 'BoviID — цифровой паспорт КРС'
  }, [])
  return (
    <div ref={ref} className="min-h-screen bg-bg">
      <Nav authed={authed} />
      <main>
        <Hero o={o.data} authed={authed} />
        <OrnamentBand className="text-gold" opacity={0.4} height={18} />
        <Problem />
        <Features o={o.data} />
        <Milk o={o.data} />
        <Pilot />
        <FinalCta authed={authed} />
      </main>
      <footer className="border-t border-border bg-[#f2eee4]">
        <OrnamentBand className="text-gold" opacity={0.35} height={14} />
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-6 px-6 py-10 phone:px-4">
          <div>
            <Logo />
            <p className="mt-3 max-w-[420px] text-sm text-muted">
              Цифровой паспорт КРС для молочно-животноводческого комплекса ТОО «Якорь-СК»,
              Северо-Казахстанская область.
            </p>
          </div>
          <div className="text-sm text-muted">
            AI Industry Hackathon by SKO Hub · 2026
            {o.data && (
              <div className="mt-1 text-xs text-faint">
                Данные: {date(o.data.period_from)} — {date(o.data.period_to)}
              </div>
            )}
          </div>
        </div>
        <HornDivider className="mx-auto max-w-[1200px] px-6 pb-8" />
      </footer>
    </div>
  )
}
