import { useState } from 'react'
import {
  ArrowRightLeft,
  Baby,
  ClipboardCheck,
  Droplets,
  Heart,
  LogOut,
  MoveRight,
  Pill,
  Syringe,
  Truck,
  type LucideIcon,
} from 'lucide-react'
import { useTimeline } from '@/api/queries'
import type { EventType, TimelineEvent } from '@/api/types'
import { useAuth } from '@/app/auth'
import { Checkbox } from '@/ui/Field'
import { Empty, ErrorState, Skeleton, SourceNote } from '@/ui/States'
import { cn } from '@/lib/cn'
import { dayMonth, sourceRef } from '@/lib/format'

const TYPES: { type: EventType; label: string; icon: LucideIcon; perm?: 'repro:read' | 'vet:read' }[] = [
  { type: 'insemination', label: 'Осеменения', icon: Heart, perm: 'repro:read' },
  { type: 'pregnancy_check', label: 'УЗИ', icon: ClipboardCheck, perm: 'repro:read' },
  { type: 'calving', label: 'Отёлы', icon: Baby },
  { type: 'treatment', label: 'Лечение', icon: Pill, perm: 'vet:read' },
  { type: 'vet_procedure', label: 'Исследования и вакцинации', icon: Syringe, perm: 'vet:read' },
  { type: 'movement', label: 'Перемещения', icon: ArrowRightLeft },
  { type: 'milk_test', label: 'Контрольные дойки', icon: Droplets },
  { type: 'disposal', label: 'Выбытие', icon: LogOut },
]
const ICON: Partial<Record<EventType, LucideIcon>> = {
  birth: Baby,
  arrival: Truck,
  ...Object.fromEntries(TYPES.map((t) => [t.type, t.icon])),
}

function Row({ e }: { e: TimelineEvent }) {
  const Icon = ICON[e.type] ?? MoveRight
  const src = sourceRef(e.source)
  return (
    <li className="grid grid-cols-[56px_232px_minmax(0,1fr)_minmax(0,160px)] gap-x-4 border-b border-border px-4 py-2.5 last:border-b-0 tablet:grid-cols-[52px_minmax(0,1fr)] tablet:gap-y-0.5">
      <span className="pt-px font-mono text-sm text-muted">{dayMonth(e.date)}</span>
      <span className={cn('flex items-start gap-2 font-medium', e.tone === 'danger' && 'text-danger')}>
        <Icon size={16} className="mt-0.5 shrink-0 text-muted" aria-hidden />
        {e.title}
      </span>
      <span className="min-w-0 tablet:col-start-2">
        <span
          className={cn(
            e.tone === 'danger' && 'text-danger',
            e.tone === 'warning' && 'text-warning',
            e.tone === 'ok' && 'text-ok',
          )}
        >
          {e.summary}
        </span>
        {(src || e.match === 'inferred' || e.match === 'manual') && (
          <span className="mt-0.5 flex flex-wrap gap-x-3">
            {e.match === 'manual' ? (
              <SourceNote>внесено в BoviID</SourceNote>
            ) : (
              src && <SourceNote>{src}</SourceNote>
            )}
            {e.match === 'inferred' && (
              <SourceNote className="text-warning">
                {e.type === 'treatment' ? 'привязано по кличке' : 'восстановлено при импорте'}
              </SourceNote>
            )}
          </span>
        )}
      </span>
      <span className="text-right text-sm text-muted tablet:col-start-2 tablet:text-left">{e.actor}</span>
    </li>
  )
}

export function TimelineTab({ id }: { id: string }) {
  const { can } = useAuth()
  const available = TYPES.filter((t) => !t.perm || can(t.perm))
  const [on, setOn] = useState<Set<EventType>>(
    () => new Set(available.filter((t) => t.type !== 'milk_test').map((t) => t.type)),
  )
  const q = useTimeline(id)
  const shown = (q.data ?? []).filter((e) => e.type === 'birth' || e.type === 'arrival' || on.has(e.type))

  const years = new Map<string, TimelineEvent[]>()
  for (const e of shown) years.set(e.date.slice(0, 4), [...(years.get(e.date.slice(0, 4)) ?? []), e])

  return (
    <div>
      <fieldset className="mb-4 flex flex-wrap gap-x-5 gap-y-2">
        <legend className="sr-only">Типы событий</legend>
        {available.map((t) => (
          <Checkbox
            key={t.type}
            label={t.label}
            checked={on.has(t.type)}
            onChange={(v) =>
              setOn((s) => {
                const n = new Set(s)
                if (v) n.add(t.type)
                else n.delete(t.type)
                return n
              })
            }
          />
        ))}
      </fieldset>
      {q.isPending && (
        <div className="space-y-3 card p-4">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-3" />
          ))}
        </div>
      )}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && !shown.length && <Empty className="card">Нет событий выбранных типов</Empty>}
      <div className="space-y-5">
        {[...years.entries()].map(([y, list]) => (
          <section key={y} aria-label={`${y} год`}>
            <h3 className="mb-2 flex items-baseline gap-2 text-lg">
              {y} <span className="text-sm font-normal text-faint">{list.length}</span>
            </h3>
            <ol className="card">
              {list.map((e) => (
                <Row key={e.id} e={e} />
              ))}
            </ol>
          </section>
        ))}
      </div>
    </div>
  )
}
