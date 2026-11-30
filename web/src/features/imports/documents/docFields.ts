import type { DocRow, DocRowType } from '@/api/types'
import { date as fmtDate } from '@/lib/format'

/** Event kinds a document row may become, in the order they come up on a farm. */
export const DOC_TYPES: { value: DocRowType; label: string }[] = [
  { value: 'treatment', label: 'Лечение' },
  { value: 'insemination', label: 'Осеменение' },
  { value: 'pregnancy_check', label: 'УЗИ на стельность' },
  { value: 'calving', label: 'Отёл' },
  { value: 'movement', label: 'Перевод в группу' },
  { value: 'vet_procedure', label: 'Ветмероприятие' },
  { value: 'disposal', label: 'Выбытие' },
]

export const docTypeLabel = (t: DocRowType | null) =>
  DOC_TYPES.find((x) => x.value === t)?.label ?? 'Вид не указан'

export const DISPOSAL_KINDS = [
  { value: 'sale', label: 'продажа' },
  { value: 'breeding_sale', label: 'продажа на племя' },
  { value: 'cull_sale', label: 'выбраковка' },
  { value: 'forced_cull', label: 'вынужденная выбраковка' },
  { value: 'death', label: 'гибель' },
  { value: 'other', label: 'другое' },
] as const

const RESULT = { pregnant: 'стельная', open: 'яловая' } as Record<string, string>
const EASE = { easy: 'лёгкий', assisted: 'с помощью', difficult: 'тяжёлый' } as Record<string, string>
const SEX = { female: 'тёлочка', male: 'бычок' } as Record<string, string>
const HEAT = { observation: 'по охоте', synchronization: 'синхронизация' } as Record<string, string>
const VET_KIND = { test: 'исследование', vaccination: 'вакцинация' } as Record<string, string>

const s = (v: unknown) => (v === undefined || v === null || v === '' ? '' : String(v))

/** One line «что записано»: the details of a draft row in farm words. */
export function rowSummary(r: Pick<DocRow, 'type' | 'fields'>): string {
  const f = r.fields
  const parts: string[] = []
  const add = (v: string) => v && parts.push(v)
  switch (r.type) {
    case 'insemination':
      add(s(f.bull) && `бык ${s(f.bull)}`)
      add(s(f.technician))
      add(HEAT[s(f.heat_detection)] ?? '')
      break
    case 'pregnancy_check':
      add(RESULT[s(f.result)] ?? '')
      break
    case 'calving':
      add(EASE[s(f.ease)] ? `отёл ${EASE[s(f.ease)]}` : '')
      if (f.calf_alive === false) add('телёнок мёртвый')
      else add(SEX[s(f.calf_sex)] ?? '')
      add(s(f.calf_inv) && `инв. № ${s(f.calf_inv)}`)
      add(s(f.calf_weight) && `${s(f.calf_weight)} кг`)
      break
    case 'treatment':
      add(s(f.diagnosis))
      add(s(f.drug))
      add(s(f.dose))
      add(s(f.course_days) && `курс ${s(f.course_days)} дн.`)
      add(s(f.milk_withdrawal_days) && `молоко ${s(f.milk_withdrawal_days)} дн.`)
      break
    case 'vet_procedure':
      add(s(f.procedure))
      add(VET_KIND[s(f.kind)] ?? '')
      add(s(f.result))
      break
    case 'movement':
      add(s(f.to_group) && `в ${s(f.to_group)}`)
      add(s(f.reason))
      break
    case 'disposal':
      add(DISPOSAL_KINDS.find((k) => k.value === f.kind)?.label ?? '')
      add(s(f.reason))
      break
  }
  return parts.join(' · ')
}

export function animalLabel(r: DocRow): string {
  if (r.animal?.inv != null) return `№ ${r.animal.inv}`
  if (r.animal?.inzh) return r.animal.inzh
  return r.animal_ref ? r.animal_ref : '—'
}

export const rowDate = (r: DocRow) => (r.date ? fmtDate(r.date) : '—')

/** What the picker accepts; the server reads the same list. */
export const ACCEPT =
  '.xlsx,.xlsm,.csv,.tsv,.docx,.txt,.jpg,.jpeg,.png,.heic,.heif,.webp,' +
  'image/*,text/plain,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,' +
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
