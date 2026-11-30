/**
 * The only place where values become text (spec: «никакого форматирования в компонентах»).
 * Dates 12.05.2024, decimal comma 26,1, thousands via narrow no-break space 19 039.
 */
import type { AnimalStatus, PhysState, Role, Sex } from '@/api/types'
import { getLang, translate } from '@/i18n'

const NNBSP = ' '

/** Actual local date for dictation, independent of a historical data cutoff. */
export function localCalendarDate(now = new Date(), timeZone = 'Asia/Qyzylorda'): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

export function num(n: number | null | undefined, digits = 0): string {
  if (n == null || Number.isNaN(n)) return '—'
  const s = n.toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits })
  return s.replace(/\s/g, NNBSP)
}

export const kg = (n: number | null | undefined, digits = 1) => (n == null ? '—' : `${num(n, digits)} кг`)
export const pct = (n: number | null | undefined, digits = 0) => (n == null ? '—' : `${num(n, digits)}%`)

/** ISO yyyy-mm-dd → 12.05.2024 */
export function date(iso: string | null | undefined): string {
  if (!iso) return '—'
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
}

/** ISO → 12.05 (current-year contexts: timeline, toasts) */
export function dayMonth(iso: string | null | undefined): string {
  if (!iso) return '—'
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}`
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  const p = (x: number) => String(x).padStart(2, '0')
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`
}

const MONTHS = [
  'январь',
  'февраль',
  'март',
  'апрель',
  'май',
  'июнь',
  'июль',
  'август',
  'сентябрь',
  'октябрь',
  'ноябрь',
  'декабрь',
]
const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']

/** 2026-08 → «август 2026» */
export const monthLong = (ym: string) =>
  getLang() === 'kk'
    ? `${ym.slice(0, 4)} ж. ${translate(MONTHS[Number(ym.slice(5, 7)) - 1])}`
    : `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`
/** 2026-08 → «авг 26» */
export const monthShort = (ym: string) =>
  `${translate(MONTHS_SHORT[Number(ym.slice(5, 7)) - 1])} ${ym.slice(2, 4)}`

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 86_400_000)
}

export function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Age on a given date: «3 г. 4 мес.», «8 мес.», «12 дн.» */
export function age(birth: string | null | undefined, onIso: string): string {
  if (!birth) return '—'
  const b = new Date(birth)
  const o = new Date(onIso)
  let months = (o.getFullYear() - b.getFullYear()) * 12 + (o.getMonth() - b.getMonth())
  if (o.getDate() < b.getDate()) months--
  const [d_, m_, y_] = [translate('дн.'), translate('мес.'), translate('г.')]
  if (months < 1) return `${Math.max(0, daysBetween(birth, onIso))} ${d_}`
  const y = Math.floor(months / 12)
  const m = months % 12
  if (!y) return `${m} ${m_}`
  return m ? `${y} ${y_} ${m} ${m_}` : `${y} ${y_}`
}

/**
 * Russian plural: plural(5, 'голова', 'головы', 'голов'). In Kazakh a noun after a numeral
 * does not change, so the translated singular is used.
 */
export function plural(n: number, one: string, few: string, many: string): string {
  if (getLang() === 'kk') return translate(one)
  const a = Math.abs(n) % 100
  const b = a % 10
  if (a > 10 && a < 20) return many
  if (b > 1 && b < 5) return few
  if (b === 1) return one
  return many
}

export const count = (n: number, one: string, few: string, many: string) =>
  `${num(n)} ${plural(n, one, few, many)}`

export const ROLE_TITLE: Record<Role, string> = {
  zootech: 'Зоотехник',
  vet: 'Ветврач',
  operator: 'Оператор',
  manager: 'Руководитель',
  admin: 'Администратор',
}

export const STATUS_TITLE: Record<AnimalStatus, string> = {
  in_herd: 'В стаде',
  sold: 'Продано',
  culled: 'Выбраковано',
  died: 'Пало',
  disposed: 'Выбыло',
}

export function sexTitle(sex: Sex, adult: boolean): string {
  if (sex === 'male') return adult ? 'бык' : 'бычок'
  return adult ? 'корова' : 'тёлка'
}

export const PHYS_TITLE: Record<PhysState, string> = {
  pregnant: 'Стельная',
  open: 'Яловая',
  inseminated: 'Осеменена, без УЗИ',
  dry: 'Сухостой',
  calf: 'Телёнок',
  young: 'Молодняк',
  bull_calf: 'Бычок',
  disposed: 'Выбыло',
}

export const ORIGIN_TITLE = {
  own: 'собственного воспроизводства',
  import: 'импорт',
  purchase: 'покупка',
} as const

export const DISPOSAL_TITLE: Record<string, string> = {
  sale: 'Продажа',
  breeding_sale: 'Продажа на племя',
  cull_sale: 'Выбраковка (продажа)',
  forced_cull: 'Вынужденная выбраковка',
  death: 'Гибель',
  other: 'Другое',
}

export const EASE_TITLE = { easy: 'лёгкий', assisted: 'с помощью', difficult: 'тяжёлый' } as const

/** «Ветжурнал, стр. 412» */
export const sourceRef = (s: { sheet: string; row: number } | null | undefined) =>
  s ? `${s.sheet}, стр. ${s.row}` : null

/** Inventory number for display (no thousands separator — it is an identifier). */
/** File size for upload lists: «820 КБ», «4,2 МБ». */
export const fileSize = (bytes: number) =>
  bytes >= 1 << 20 ? `${num(bytes / (1 << 20), 1)} МБ` : `${num(Math.max(1, Math.round(bytes / 1024)))} КБ`

export const inv = (n: number | null | undefined) => (n == null ? 'без номера' : String(n))
