import type { AnimalListItem, PhysState } from '@/api/types'
import { Flag, Tag } from '@/ui/Tag'
import { dayMonth, PHYS_TITLE } from '@/lib/format'

const PHYS_TONE: Record<PhysState, 'ok' | 'neutral' | 'warning' | 'accent' | 'info'> = {
  pregnant: 'ok',
  open: 'neutral',
  inseminated: 'neutral',
  dry: 'neutral',
  calf: 'neutral',
  young: 'neutral',
  bull_calf: 'neutral',
  disposed: 'neutral',
}

/** Physiological state: colour + word; days for pregnancy. */
export function PhysTag({ phys, days }: { phys: PhysState; days?: number | null }) {
  return (
    <Tag tone={PHYS_TONE[phys]}>
      {PHYS_TITLE[phys]}
      {phys === 'pregnant' && days != null ? `, ${days} дн.` : ''}
    </Tag>
  )
}

/** Row flags: milk withhold (red), leukosis (red), gaps (ochre). */
export function RowFlags({
  a,
}: {
  a: Pick<AnimalListItem, 'milk_withhold_until' | 'has_alarm' | 'gaps_count'>
}) {
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
      {a.milk_withhold_until && (
        <Flag tone="danger" title={`Молоко не сдавать до ${dayMonth(a.milk_withhold_until)}`}>
          молоко до {dayMonth(a.milk_withhold_until)}
        </Flag>
      )}
      {a.has_alarm && <Flag tone="danger">лейкоз</Flag>}
      {a.gaps_count > 0 && <Flag tone="warning">пробелы {a.gaps_count}</Flag>}
    </span>
  )
}
