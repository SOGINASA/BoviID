import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRightLeft,
  Baby,
  ClipboardCheck,
  Heart,
  LogOut,
  Pill,
  Plus,
  Printer,
  Syringe,
  type LucideIcon,
} from 'lucide-react'
import type { AnimalDetail } from '@/api/types'
import { useAuth } from '@/app/auth'
import { EditAnimalButton } from './EditAnimalDialog'
import { age, date, inv, num, ORIGIN_TITLE, sexTitle, STATUS_TITLE } from '@/lib/format'
import { cn } from '@/lib/cn'
import { ActionSheet } from '@/mobile/ActionSheet'
import { LargeTitle } from '@/mobile/LargeTitle'
import { haptic } from '@/mobile/haptics'
import { OrnamentBand } from '@/ui/brand'
import { Tag } from '@/ui/Tag'
import { EVENT_KINDS } from '@/features/events/catalog'
import { PhysTag } from '@/features/animals/bits'
import { Alarms, Completeness } from './HeaderParts'
import { QrBlock } from './QrBlock'

const ICON: Record<string, LucideIcon> = {
  treatment: Pill,
  insemination: Heart,
  'pregnancy-check': ClipboardCheck,
  calving: Baby,
  movement: ArrowRightLeft,
  'vet-bulk': Syringe,
  disposal: LogOut,
}

/**
 * Phone passport header: the inventory number is the large title (collapses into the
 * nav bar as «1034 · Liesl»), a fact list like an iOS Contacts card, and two thumb-sized
 * actions — «Событие» opens an action sheet with only the events this role may record.
 */
export function PassportMobileHeader({
  a,
  asOf,
  onLog,
}: {
  a: AnimalDetail
  asOf: string
  onLog: () => void
}) {
  const { can } = useAuth()
  const nav = useNavigate()
  const [events, setEvents] = useState(false)
  const kinds = EVENT_KINDS.filter((k) => k.type !== 'vet-bulk' && k.type !== 'animal' && can(k.permission))
  const r = a.state.repro
  const origin =
    a.origin === 'own'
      ? ORIGIN_TITLE.own
      : [a.origin === 'import' ? 'импорт' : 'покупка', a.origin_country].filter(Boolean).join(', ')

  const facts: [string, React.ReactNode][] = [
    ['ИНЖ', <span className={cn('font-mono', !a.inzh && 'text-warning')}>{a.inzh ?? 'нет ИНЖ'}</span>],
    ['Пол и порода', [sexTitle(a.sex, a.state.lactation_no > 0), a.breed].filter(Boolean).join(' · ')],
    [
      'Возраст',
      `${age(a.birth_date, a.disposal?.date ?? asOf)}${a.birth_date ? ` · ${date(a.birth_date)}` : ''}`,
    ],
    ['Происхождение', origin],
  ]

  return (
    <header className="enter">
      <div className="flex items-start gap-3">
        <LargeTitle
          text={[inv(a.inv), a.name].filter(Boolean).join(' · ')}
          titleClassName="font-mono font-semibold tracking-tight"
          className="min-w-0 flex-1"
        >
          {inv(a.inv)}{' '}
          <span className="font-display text-[22px] font-semibold tracking-normal text-muted">
            {a.name ?? ''}
          </span>
        </LargeTitle>
        <div className="pt-1">
          <QrBlock animalId={a.id} inv={inv(a.inv)} />
        </div>
      </div>

      <div className="-mx-4 mt-2 flex gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        <Tag tone={a.status === 'in_herd' ? 'accent' : 'neutral'}>{STATUS_TITLE[a.status]}</Tag>
        {a.state.group && <Tag>{a.state.group}</Tag>}
        {a.status === 'in_herd' && a.state.phys !== 'young' && (
          <PhysTag phys={a.state.phys} days={r?.state === 'pregnant' ? r.days : null} />
        )}
        {a.state.lactation_no > 0 && (
          <Tag>
            Лактация {a.state.lactation_no}
            {a.state.dim != null && a.state.phys !== 'dry' ? ` · ${num(a.state.dim)} дн.` : ''}
          </Tag>
        )}
      </div>

      <Alarms a={a} />

      {/* fact card, iOS Contacts style */}
      <div className="mt-4 overflow-hidden rounded-[12px] bg-surface ring-1 ring-[rgba(28,36,32,0.06)]">
        <div className="px-4 pt-2">
          <OrnamentBand className="text-gold" opacity={0.4} height={9} />
        </div>
        <dl>
          {facts.map(([k, v], i) => (
            <div
              key={k}
              className={cn(
                'flex items-baseline justify-between gap-4 px-4 py-2.5',
                i > 0 && 'border-t border-[rgba(60,60,67,0.12)]',
              )}
            >
              <dt className="shrink-0 text-[15px] text-muted">{k}</dt>
              <dd className="min-w-0 text-right text-[15px] text-ink">{v}</dd>
            </div>
          ))}
        </dl>
        {a.previous_holders.map((p) => (
          <Link
            key={p.id}
            to={`/animals/${p.id}`}
            className="block border-t border-[rgba(60,60,67,0.12)] px-4 py-2.5 text-[13px] text-muted active:bg-sunken"
          >
            Номер {inv(a.inv)} раньше носила другая корова —{' '}
            <span className="text-accent">{p.name ?? 'без клички'} ›</span>
          </Link>
        ))}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2.5">
        {kinds.length > 0 && a.status === 'in_herd' ? (
          <button
            onClick={() => {
              haptic.tick()
              setEvents(true)
            }}
            className="flex h-[50px] items-center justify-center gap-2 rounded-[12px] bg-accent text-[17px] font-semibold text-white shadow-[0_6px_16px_-8px_rgba(11,110,117,0.8)] transition-transform active:scale-[0.97]"
          >
            <Plus size={20} strokeWidth={2.4} /> Событие
          </button>
        ) : (
          <span />
        )}
        <Link
          to={`/animals/${a.id}/print`}
          target="_blank"
          className="flex h-[50px] items-center justify-center gap-2 rounded-[12px] bg-[rgba(11,110,117,0.1)] text-[17px] font-semibold text-accent transition-transform active:scale-[0.97]"
        >
          <Printer size={19} /> Выписка
        </Link>
        {can('registry:write') && (
          <EditAnimalButton
            a={a}
            className="col-span-2 h-[50px] rounded-[12px] text-[17px] font-semibold"
          />
        )}
      </div>

      <div className="px-1">
        <Completeness a={a} onShow={onLog} />
      </div>

      <ActionSheet
        open={events}
        onOpenChange={setEvents}
        title={`Событие для ${inv(a.inv)}${a.name ? ` · ${a.name}` : ''}`}
        actions={kinds.map((k) => ({
          label: k.title,
          icon: ICON[k.type],
          destructive: k.type === 'disposal',
          onSelect: () => nav(`/events/new/${k.type}?animal=${a.id}`),
        }))}
      />
    </header>
  )
}
