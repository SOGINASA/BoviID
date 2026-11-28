import { Link, useNavigate, useParams } from 'react-router-dom'
import * as DM from '@radix-ui/react-dropdown-menu'
import { ChevronDown, Printer } from 'lucide-react'
import { useAnimal } from '@/api/queries'
import type { AnimalDetail } from '@/api/types'
import { useAuth } from '@/app/auth'
import { EditAnimalButton } from './EditAnimalDialog'
import { useUrlState } from '@/lib/hooks'
import { ButtonLink, buttonStyles } from '@/ui/Button'
import { ErrorState, Skeleton } from '@/ui/States'
import { TabList, TabPanel, Tabs } from '@/ui/Tabs'
import { Tag } from '@/ui/Tag'
import { cn } from '@/lib/cn'
import { age, date, inv, num, ORIGIN_TITLE, sexTitle, STATUS_TITLE } from '@/lib/format'
import { EVENT_KINDS } from '@/features/events/catalog'
import { PhysTag } from '@/features/animals/bits'
import { QrBlock } from './QrBlock'
import { Alarms, Completeness } from './HeaderParts'
import { PassportMobileHeader } from './PassportMobileHeader'
import { SegmentedControl } from '@/mobile/SegmentedControl'
import { usePhone } from '@/mobile/useMedia'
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
  const kinds = EVENT_KINDS.filter((k) => k.type !== 'vet-bulk' && k.type !== 'animal' && can(k.permission))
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

function Header({ a, asOf, onLog }: { a: AnimalDetail; asOf: string; onLog: () => void }) {
  const { can } = useAuth()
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
            <h1 className="font-mono text-[34px] font-medium leading-10 tracking-tight text-ed-graphite phone:text-[28px]">
              <span className="ed-mark ed-mark-mint">{inv(a.inv)}</span>
            </h1>
            <span className="font-display text-[22px] font-semibold tracking-[-0.01em] text-ed-graphite">
              {a.name ?? <span className="text-faint">без клички</span>}
            </span>
          </div>
          <p className="mt-2 text-base text-[#4d4d4d]">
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
            {can('registry:write') && <EditAnimalButton a={a} />}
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
  const phone = usePhone()

  return (
    <div>
      <nav className="ed-eyebrow mb-5 phone:hidden">
        <Link to="/animals" className="hover:underline">
          ← Животные
        </Link>
        <span aria-hidden className="text-[#8a8a8a]">
          /
        </span>
        <span>Паспорт</span>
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
          {phone ? (
            <PassportMobileHeader a={a} asOf={me.as_of_date} onLog={() => set({ tab: 'log' })} />
          ) : (
            <Header a={a} asOf={me.as_of_date} onLog={() => set({ tab: 'log' })} />
          )}
          <Tabs
            value={tab}
            onValueChange={(v) => set({ tab: v === 'timeline' ? null : v })}
            className="mt-6 phone:mt-4"
          >
            {phone ? (
              <div className="sticky top-[calc(env(safe-area-inset-top)+52px)] z-10 -mx-4 bg-[rgba(245,241,232,0.9)] px-4 py-2 backdrop-blur-xl">
                <SegmentedControl
                  scroll
                  label="Разделы паспорта"
                  value={tab}
                  onChange={(v) => set({ tab: v === 'timeline' ? null : v })}
                  options={tabs.map((t) => ({ value: t.value, label: t.label, count: t.count ?? null }))}
                />
              </div>
            ) : (
              <TabList tabs={tabs} value={tab} />
            )}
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
