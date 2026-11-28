import type { NewEventType, Permission } from '@/api/types'

export interface EventKind {
  type: NewEventType | 'vet-bulk' | 'animal'
  title: string
  short: string
  permission: Permission
}

/** Order = how often the event happens on a dairy farm. */
export const EVENT_KINDS: EventKind[] = [
  { type: 'treatment', title: 'Лечение', short: 'Лечение', permission: 'vet:write' },
  { type: 'insemination', title: 'Осеменение', short: 'Осеменение', permission: 'repro:write' },
  { type: 'pregnancy-check', title: 'УЗИ на стельность', short: 'УЗИ', permission: 'repro:write' },
  { type: 'calving', title: 'Отёл', short: 'Отёл', permission: 'calvings:write' },
  { type: 'movement', title: 'Перевод в группу', short: 'Перевод', permission: 'movements:write' },
  { type: 'vet-bulk', title: 'Ветмероприятие на группу', short: 'Ветмероприятие', permission: 'vet:write' },
  { type: 'animal', title: 'Новое животное', short: 'Животное', permission: 'registry:write' },
  { type: 'disposal', title: 'Выбытие', short: 'Выбытие', permission: 'disposal:write' },
]

export const eventKind = (t: string) => EVENT_KINDS.find((k) => k.type === t)
