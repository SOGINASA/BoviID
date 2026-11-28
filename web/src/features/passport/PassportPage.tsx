import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import * as DM from '@radix-ui/react-dropdown-menu'
import { ChevronDown, Printer } from 'lucide-react'
import { useAnimal } from '@/api/queries'
import type { AnimalDetail } from '@/api/types'
import { useAuth } from '@/app/auth'
import { useUrlState } from '@/lib/hooks'
import { ButtonLink, buttonStyles } from '@/ui/Button'
import { ErrorState, Skeleton } from '@/ui/States'
import { TabList, TabPanel, Tabs } from '@/ui/Tabs'
import { Tag } from '@/ui/Tag'
import { cn } from '@/lib/cn'
import { age, date, inv, num, ORIGIN_TITLE, plural, sexTitle, STATUS_TITLE } from '@/lib/format'
import { EVENT_KINDS } from '@/features/events/catalog'
import { PhysTag } from '@/features/animals/bits'
import { QrBlock } from './QrBlock'
import { OrnamentBand } from '@/ui/brand'
import { TimelineTab } from './tabs/TimelineTab'
import { ReproTab } from './tabs/ReproTab'
import { LactationsTab } from './tabs/LactationsTab'
import { HealthTab } from './tabs/HealthTab'
import { MovementsTab } from './tabs/MovementsTab'
import { OriginTab } from './tabs/OriginTab'
import { ChangeLogTab } from './tabs/ChangeLogTab'

function AddEventMenu({ a }: { a: AnimalDetail }) {
  const { can } = useAuth()
  const nav = useNavigate()
  const kinds = EVENT_KINDS.filter((k) => k.type !== 'vet-bulk' && can(k.permission))
  if (!kinds.length || a.status !== 'in_herd') return null
  return (
    <DM.Root>
      <DM.Trigger className={buttonStyles({ variant: 'primary' })}>
        + Событие <ChevronDown size={14} aria-hidden />
      </DM.Trigger>
      <DM.Portal>
        <DM.Content align="end" sideOffset={6} className="z-50 min-w-[220px] card py-1 shadow-pop">
          {kinds.map((k) => (
            <DM.Item
              key={k.type}
              onSelect={() => nav(`/events/new/${k.type}?animal=${a.id}`)}
              className="flex h-10 cursor-pointer items-center px-3 text-base outline-none data-[highlighted]:bg-sunken tablet:h-12"
            >
              {k.title}
            </DM.Item>
          ))}
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  )
}

function Alarms({ a }: { a: AnimalDetail }) {
  const w = a.state.milk_withhold
  const leuk = a.alarms.find((x) => x.code === 'leukosis_positive')
  if (!w && !leuk) return null
  return (
    <div className="mt-5 space-y-2">
      {w && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-x-1 rounded-lg border border-[#f1c9c4] bg-danger-soft px-4 py-3 text-base"
        >
          <span className="font-semibold text-danger">Молоко не сдавать до {date(w.until)}</span>
          <span className="text-ink">
            {' '}
            · {w.drug}, {w.diagnosis.charAt(0).toLowerCase() + w.diagnosis.slice(1)}
          </span>
        </div>
      )}
      {leuk && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-x-1 rounded-lg border border-[#f1c9c4] bg-danger-soft px-4 py-3 text-base"
        >
          <span className="font-semibold text-danger">Лейкоз: положительный результат</span>
          <span className="text-ink"> · исследование {date(leuk.date)}</span>
        </div>
      )}
    </div>
  )
}

function Completeness({ a, onShow }: { a: AnimalDetail; onShow: () => void }) {
  const [open, setOpen] = useState(false)
  if (!a.gaps.length)
    return (
      <p className="mt-4 text-base text-muted">
        История: <span className="text-ok">нет пробелов</span>
      </p>
    )
  return (
    <div className="mt-4 text-base">
      <span className="text-warning">
        История неполная — {a.gaps.length} {plural(a.gaps.length, 'пробел', 'пробела', 'пробелов')}
      </span>{' '}
      <button
        className="text-accent underline-offset-2 hover:underline"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        {open ? 'скрыть' : 'показать'}
      </button>
      {open && (
        <ul className="mt-2 space-y-1 rounded-lg border border-[#ecd7a8] bg-warning-soft px-4 py-3">
          {a.gaps.map((g, i) => (
            <li key={i} className="text-sm">
              {g.text}
            </li>
          ))}
          <li className="pt-1">
            <button className="text-sm text-accent hover:underline" onClick={onShow}>
              Открыть журнал изменений →
            </button>
          </li>
        </ul>
      )}
    </div>
  )
}

function Header({ a, asOf, onLog }: { a: AnimalDetail; asOf: string; onLog: () => void }) {
  const adult = a.state.lactation_no > 0
  const origin =
    a.origin === 'own'
      ? ORIGIN_TITLE.own
      : [a.origin === 'import' ? 'импорт' : 'покупка', a.origin_country].filter(Boolean).join(', ') +
        (a.foreign_id ? ` (${a.foreign_id})` : '')
  const facts = [
    a.inzh ?? 'нет ИНЖ',
    sexTitle(a.sex, adult),
    a.breed,
    age(a.birth_date, a.disposal?.date ?? asOf),
    origin,
  ].filter(Boolean)
  const r = a.state.repro
  return (
    <header className="card enter relative px-6 pb-5 pt-7 phone:px-4">
      <div aria-hidden className="absolute left-5 right-5 top-2.5">
        <OrnamentBand className="text-gold" opacity={0.45} height={11} />
      </div>
      <div className="flex items-start gap-5 tablet:flex-col tablet:gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h1 className="font-mono text-[34px] font-medium leading-10 tracking-tight phone:text-[28px]">
              {inv(a.inv)}
            </h1>
            <span className="text-xl text-ink">
              {a.name ?? <span className="text-faint">без клички</span>}
            </span>
          </div>
          <p className="mt-1.5 text-base text-muted">
            {facts.map((f, i) => (
              <span key={i}>
                {i > 0 && <span className="mx-1.5 text-faint">·</span>}
                <span className={cn(i === 0 && 'font-mono', i === 0 && !a.inzh && 'text-warning')}>{f}</span>
              </span>
            ))}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Tag tone={a.status === 'in_herd' ? 'accent' : 'neutral'}>{STATUS_TITLE[a.status]}</Tag>
            {a.state.group && <Tag>{a.state.group}</Tag>}
            {a.status === 'in_herd' && a.state.phys !== 'young' && (
              <PhysTag phys={a.state.phys} days={r?.state === 'pregnant' ? r.days : null} />
            )}
            {a.state.lactation_no > 0 && (
              <Tag>
                Лактация {a.state.lactation_no}
                {a.state.dim != null && a.state.phys !== 'dry' ? `, ${num(a.state.dim)} дн. доения` : ''}
              </Tag>
            )}
            {a.created_from === 'calving_log' && <Tag tone="info">собран из журнала отёлов</Tag>}
            {a.disposal && (
              <Tag>
                Выбытие {date(a.disposal.date)}
                {a.disposal.reason ? ` · ${a.disposal.reason}` : ''}
              </Tag>
            )}
          </div>
          {a.previous_holders.map((p) => (
            <p key={p.id} className="mt-2 text-sm text-muted">
              Номер {inv(a.inv)}
              {p.until ? ` до ${date(p.until).slice(3)}` : ''} носила другая корова{' '}
              <Link to={`/animals/${p.id}`} className="text-accent hover:underline">
                {p.name ?? 'без клички'} →
              </Link>
            </p>
          ))}
        </div>
        <div className="flex shrink-0 items-start gap-3 tablet:w-full tablet:items-center tablet:justify-between">
          <div className="flex flex-wrap justify-end gap-2 tablet:justify-start">
            <ButtonLink to={`/animals/${a.id}/print`} target="_blank" variant="secondary">
              <Printer size={16} aria-hidden /> Печать паспорта
            </ButtonLink>
            <AddEventMenu a={a} />
          </div>
          <QrBlock animalId={a.id} inv={inv(a.inv)} />
        </div>
      </div>
      <Alarms a={a} />
      <Completeness a={a} onShow={onLog} />
    </header>
  )
}

export default function PassportPage() {
  const { id = '' } = useParams()
  const { me, can } = useAuth()
  const { get, set } = useUrlState()
  const q = useAnimal(id)
  const a = q.data

  const tabs = [
    { value: 'timeline', label: 'Хронология' },
    ...(can('repro:read') ? [{ value: 'repro', label: 'Воспроизводство' }] : []),
    { value: 'lactations', label: 'Лактации' },
    ...(can('vet:read') ? [{ value: 'health', label: 'Здоровье' }] : []),
    { value: 'moves', label: 'Перемещения' },
    { value: 'origin', label: 'Происхождение', count: a?.offspring_count || null },
    { value: 'log', label: 'Журнал изменений' },
  ]
  const tab = tabs.some((t) => t.value === get('tab')) ? get('tab') : 'timeline'

  return (
    <div>
      <nav className="mb-4 text-sm">
        <Link to="/animals" className="text-muted hover:text-ink">
          ← Животные
        </Link>
      </nav>
      {q.isPending && (
        <div className="space-y-3">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="w-[420px]" />
          <Skeleton className="w-72" />
          <Skeleton className="mt-8 h-72 w-full" />
        </div>
      )}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {a && (
        <>
          <Header a={a} asOf={me.as_of_date} onLog={() => set({ tab: 'log' })} />
          <Tabs value={tab} onValueChange={(v) => set({ tab: v === 'timeline' ? null : v })} className="mt-6">
            <TabList tabs={tabs} value={tab} />
            <TabPanel value="timeline">
              <TimelineTab id={a.id} />
            </TabPanel>
            {can('repro:read') && (
              <TabPanel value="repro">
                <ReproTab a={a} />
              </TabPanel>
            )}
            <TabPanel value="lactations">
              <LactationsTab id={a.id} />
            </TabPanel>
            {can('vet:read') && (
              <TabPanel value="health">
                <HealthTab id={a.id} />
              </TabPanel>
            )}
            <TabPanel value="moves">
              <MovementsTab id={a.id} />
            </TabPanel>
            <TabPanel value="origin">
              <OriginTab a={a} />
            </TabPanel>
            <TabPanel value="log">
              <ChangeLogTab a={a} />
            </TabPanel>
          </Tabs>
        </>
      )}
    </div>
  )
}
