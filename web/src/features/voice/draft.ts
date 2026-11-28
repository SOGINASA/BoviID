import { NUMBER_PATTERN, parseSpokenNumber } from './numbers'

export type VoiceEventType = 'treatment' | 'pregnancy-check' | 'movement'
export interface VoiceAnimal {
  id: string
  inv: number | null
  inzh: string | null
}
export interface DraftValues {
  date?: string
  diagnosis?: string
  drug?: string
  dose?: string
  course_days?: number
  milk_withdrawal_days?: number
  result?: 'pregnant' | 'open'
  to_group?: string
  reason?: string
}
export type DraftField = keyof DraftValues
export interface DraftIssue {
  code: string
  message: string
  blocking: boolean
  field?: DraftField
}
export interface DraftMatch {
  field: DraftField
  value: string | number
  quote: string
}
export interface VoiceDraft {
  animalId: string
  eventType: VoiceEventType
  transcript: string
  values: DraftValues
  matches: DraftMatch[]
  issues: DraftIssue[]
  canApply: boolean
  requiresHumanReview: true
}
export interface DraftContext {
  eventType: VoiceEventType
  animal: VoiceAnimal
  referenceDate: string
  maxDate: string
  drugs?: string[]
  diagnoses?: string[]
  groups?: string[]
}
export const FIELD_LABELS: Record<DraftField, string> = {
  date: 'Дата',
  diagnosis: 'Диагноз со слов сотрудника',
  drug: 'Препарат',
  dose: 'Доза со слов сотрудника',
  course_days: 'Курс, дн.',
  milk_withdrawal_days: 'Ожидание по молоку, дн.',
  result: 'Результат УЗИ',
  to_group: 'Куда',
  reason: 'Основание',
}
const EDGE = '(?<![\\p{L}\\p{N}])'
const END = '(?![\\p{L}\\p{N}])'
const norm = (text: string) => text.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim()
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const MONTHS: Record<string, number> = {
  января: 1,
  февраля: 2,
  марта: 3,
  апреля: 4,
  мая: 5,
  июня: 6,
  июля: 7,
  августа: 8,
  сентября: 9,
  октября: 10,
  ноября: 11,
  декабря: 12,
}

export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}
function isoDay(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}
function offsetDay(value: string, days: number): string {
  const result = new Date(`${value}T00:00:00Z`)
  result.setUTCDate(result.getUTCDate() + days)
  return result.toISOString().slice(0, 10)
}

/** Local-only, explicit field extraction. This never creates an event or prescribes a treatment. */
export function parseVoiceDraft(transcript: string, context: DraftContext): VoiceDraft {
  if (!context.animal.id || !isCalendarDate(context.referenceDate) || !isCalendarDate(context.maxDate)) {
    throw new Error('Для черновика нужны выбранное животное и корректные даты контекста')
  }
  if (transcript.length > 4000) throw new Error('Для одного черновика используйте не более 4000 символов')
  const text = norm(transcript)
  const values: DraftValues = {}
  const matches: DraftMatch[] = []
  const issues: DraftIssue[] = []
  const conflicts = new Set<DraftField>()
  const issue = (code: string, message: string, blocking = false, field?: DraftField) =>
    issues.push({ code, message, blocking, field })
  const put = (field: DraftField, value: string | number, quote: string) => {
    if (conflicts.has(field)) return
    if (values[field] !== undefined && values[field] !== value) {
      delete values[field]
      conflicts.add(field)
      issue(
        'conflicting_values',
        `Для поля «${FIELD_LABELS[field]}» названы разные значения. Уточните текст.`,
        true,
        field,
      )
      return
    }
    Object.assign(values, { [field]: value })
    if (!matches.some((m) => m.field === field && m.value === value)) matches.push({ field, value, quote })
  }
  if (!text) issue('empty_transcript', 'Продиктуйте или введите текст записи.')
  if (text.includes('?'))
    issue(
      'question_not_statement',
      'В тексте есть вопрос. Для записи нужен проверенный результат или выполненное действие.',
      true,
    )
  if (
    /(?:не уверен|не уверена|возможно|кажется|наверное|мүмкін|білмеймін|точнее|поправка|исправление|нет,)/u.test(
      text,
    )
  ) {
    issue(
      'uncertain_or_corrected',
      'В тексте есть сомнение или исправление. Уточните запись перед переносом.',
      true,
    )
  }
  if (/(?:всем коровам|всей группе|коровам|животным|сиырларға)/u.test(text)) {
    issue('multiple_animals', 'Черновик предназначен для одного выбранного животного.', true)
  }
  const identifiers = [
    ...text.matchAll(
      /(?:инвентарный номер|инв\.?\s*номер|номер|№|корова|животное|сиыр)\s*[:№]?\s*(\d+(?:\s+\d{3})?)/gu,
    ),
  ]
  for (const match of identifiers) {
    const spoken = match[1].replace(/\s/g, '')
    if (context.animal.inv === null || spoken !== String(context.animal.inv)) {
      issue(
        'animal_mismatch',
        'Названный номер не совпадает с выбранным животным. Переключение голосом не выполняется.',
        true,
      )
    }
  }
  if (new RegExp(`(?:номер|№|корова|животное|сиыр)\\s+(?=\\p{L})${NUMBER_PATTERN}${END}`, 'u').test(text)) {
    issue('spoken_identifier', 'Номер животного словами требует ручной сверки с выбранным паспортом.', true)
  }
  for (const match of text.matchAll(/kz\s*t\s*\d(?:\s?\d)*/giu)) {
    if (match[0].replace(/\s/g, '').toUpperCase() !== context.animal.inzh?.replace(/\s/g, '').toUpperCase()) {
      issue('animal_mismatch', 'Названная бирка не совпадает с выбранным животным.', true)
    }
  }
  if (identifiers.length && /\d+\s*(?:и|және|,)\s*\d+/u.test(text)) {
    issue('multiple_identifiers', 'В тексте несколько номеров. Оставьте запись об одном животном.', true)
  }
  const hasCheck = /(?:узи|стельн|ялов|буаз)/u.test(text)
  const hasTreatment = /(?:препарат|диагноз|доза|курс|лечение|емдеу|дәрі|күту)/u.test(text)
  const hasMovement = /(?:переве|перевод|ауыстыр|топқа)/u.test(text)
  if (
    (context.eventType === 'treatment' &&
      /(?:не вводить|не давать|не лечить|не назначать|не колоть|препарат отменен)/u.test(text)) ||
    (context.eventType === 'movement' && /(?:не переводить|не переводи|перевод отменен)/u.test(text))
  ) {
    issue(
      'negated_action',
      'В тексте есть отмена или запрет действия. Такой текст требует ручной проверки.',
      true,
    )
  }
  if (
    (context.eventType !== 'pregnancy-check' && hasCheck) ||
    (context.eventType !== 'treatment' && hasTreatment) ||
    (context.eventType !== 'movement' && hasMovement)
  ) {
    issue('event_type_mismatch', 'Текст содержит сведения другого вида события. Разделите записи.', true)
  }

  const addDate = (value: string, quote: string) => {
    if (!isCalendarDate(value))
      issue('invalid_date', 'Названа невозможная дата. Исправьте текст.', true, 'date')
    else if (value > context.maxDate)
      issue(
        'date_after_limit',
        'Названная дата позже доступной даты учёта. Укажите допустимую дату явно.',
        true,
        'date',
      )
    else put('date', value, quote)
  }
  for (const match of text.matchAll(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/gu)) {
    addDate(match[0], match[0])
  }
  for (const match of text.matchAll(/(?<!\d)(\d{1,2})[.](\d{1,2})[.](\d{4})(?!\d)/gu)) {
    addDate(isoDay(Number(match[3]), Number(match[2]), Number(match[1])), match[0])
  }
  for (const match of text.matchAll(
    new RegExp(`${EDGE}(\\d{1,2})\\s+(${Object.keys(MONTHS).join('|')})(?:\\s+(\\d{4}))?${END}`, 'gu'),
  )) {
    if (!match[3])
      issue('date_year_missing', 'У даты не указан год. Допишите год, чтобы не угадывать его.', true, 'date')
    else addDate(isoDay(Number(match[3]), MONTHS[match[2]], Number(match[1])), match[0])
  }
  for (const match of text.matchAll(new RegExp(`${EDGE}(сегодня|вчера|позавчера|бүгін|кеше)${END}`, 'gu'))) {
    const delta = ['вчера', 'кеше'].includes(match[1]) ? -1 : match[1] === 'позавчера' ? -2 : 0
    addDate(offsetDay(context.referenceDate, delta), match[0])
  }
  if (/\d{1,2}\/\d{1,2}\/\d{2,4}/u.test(text))
    issue('ambiguous_date_format', 'Дату со слешами запишите как ДД.ММ.ГГГГ.', true, 'date')
  if (
    /(?:дата|число)\s*[:—-]?\s*\d{1,2}\.\d{1,2}(?:\.\d{2})?(?![\d.])/u.test(text) &&
    !/(?:дата|число)\s*[:—-]?\s*\d{1,2}\.\d{1,2}\.\d{4}/u.test(text)
  ) {
    issue('date_year_missing', 'Укажите дату с четырёхзначным годом.', true, 'date')
  }

  const dictionaryMatches = (field: DraftField, dictionary: string[]) => {
    const found: Array<{ value: string; start: number; end: number; quote: string }> = []
    for (const name of new Set(dictionary)) {
      if (!name.trim()) continue
      const pattern = escape(norm(name)).replace(/\s+/g, '\\s+')
      for (const match of text.matchAll(new RegExp(`${EDGE}${pattern}${END}`, 'gu'))) {
        found.push({ value: name, start: match.index!, end: match.index! + match[0].length, quote: match[0] })
      }
    }
    for (const hit of found) {
      // Prefer the complete dictionary term over its contained shorter term.
      if (
        found.some(
          (other) =>
            other.start <= hit.start && other.end >= hit.end && other.end - other.start > hit.end - hit.start,
        )
      )
        continue
      const prefix = text.slice(Math.max(0, hit.start - 20), hit.start)
      const suffix = text.slice(hit.end, hit.end + 30)
      if (
        /(?:не|без|емес)\s*$/u.test(prefix) ||
        (field === 'diagnosis' && /^\s+(?:не подтвержден|исключен|отрицается)/u.test(suffix))
      )
        issue(
          'negated_term',
          `Упоминание «${hit.quote}» содержит отрицание. Проверьте поле вручную.`,
          true,
          field,
        )
      else put(field, hit.value, hit.quote)
    }
  }

  if (context.eventType === 'treatment') {
    dictionaryMatches('drug', context.drugs ?? [])
    dictionaryMatches('diagnosis', context.diagnoses ?? [])
    const diagnosis = text.match(
      /(?:диагноз|диагнозы)\s*[:—-]?\s*([^.;!?]+?)(?=\s+(?:препарат|доза|курс|ожидание|срок ожидания)|[.;!?]|$)/u,
    )
    if (diagnosis) {
      if (/(?:^не\s|без\s|\sемес)/u.test(diagnosis[1]))
        issue('negated_diagnosis', 'Отрицание диагноза требует ручной проверки.', true, 'diagnosis')
      else if (values.diagnosis === undefined) put('diagnosis', diagnosis[1].trim(), diagnosis[0])
    }
    const durationPatterns: Array<[DraftField, RegExp]> = [
      [
        'course_days',
        new RegExp(
          `(?:курс(?:ом)?|лечение|емдеу(?:\\s+курсы)?)\\s*[:—]?\\s*(${NUMBER_PATTERN})\\s*(?:день|дня|дней|суток|күн)${END}`,
          'gu',
        ),
      ],
      [
        'milk_withdrawal_days',
        new RegExp(
          `(?:ожидание(?:\\s+по молоку)?|срок ожидания(?:\\s+по молоку)?|молоко не сдавать|күту(?:\\s+мерзімі)?)\\s*[:—]?\\s*(${NUMBER_PATTERN})\\s*(?:день|дня|дней|суток|күн)${END}`,
          'gu',
        ),
      ],
    ]
    for (const [field, pattern] of durationPatterns) {
      for (const match of text.matchAll(pattern)) {
        const value = parseSpokenNumber(match[1])
        if (
          value === null ||
          !Number.isInteger(value) ||
          value < (field === 'course_days' ? 1 : 0) ||
          value > 60
        ) {
          issue(
            'invalid_duration',
            `Проверьте поле «${FIELD_LABELS[field]}»: требуется явно названное целое число в пределах формы.`,
            true,
            field,
          )
        } else put(field, value, match[0])
      }
    }
    const units: Record<string, string> = {
      миллилитр: 'мл',
      миллилитра: 'мл',
      миллилитров: 'мл',
      мл: 'мл',
      ml: 'мл',
      миллиграмм: 'мг',
      миллиграмма: 'мг',
      миллиграммов: 'мг',
      мг: 'мг',
      mg: 'мг',
      ед: 'ЕД',
      единица: 'ЕД',
      единицы: 'ЕД',
      единиц: 'ЕД',
      шприц: 'шприц',
      шприца: 'шприц',
      шприцев: 'шприц',
      таблетка: 'табл.',
      таблетки: 'табл.',
      таблеток: 'табл.',
    }
    const dosePattern = new RegExp(
      `${EDGE}(${NUMBER_PATTERN})\\s*(${Object.keys(units)
        .sort((a, b) => b.length - a.length)
        .join('|')})${END}`,
      'gu',
    )
    for (const match of text.matchAll(dosePattern)) {
      const value = parseSpokenNumber(match[1])
      if (value === null || value <= 0)
        issue(
          'invalid_dose',
          'Не удалось однозначно разобрать положительную дозу с единицей измерения.',
          true,
          'dose',
        )
      else put('dose', `${String(value).replace('.', ',')} ${units[match[2]]}`, match[0])
    }
    if (/(?:доза|дозировка)\s*[:—-]?\s*\d+(?:[.,]\d+)?\s*(?:[.;!?]|$)/u.test(text)) {
      issue(
        'dose_unit_missing',
        'У дозы не названа единица измерения. Единицу нужно указать явно.',
        true,
        'dose',
      )
    }
    if (/(?:в\/м|внутримышечно|подкожно|внутривенно|интрацистернально)/u.test(text)) {
      issue(
        'route_not_in_form',
        'Способ введения пока не переносится этой формой. Сохраните его отдельно при проверке записи.',
      )
    }
  } else if (context.eventType === 'pregnancy-check') {
    if (/(?:не\s+яловая|яловая\s+емес|не\s+не\s+стельная|стельная\s+ли|буаз\s+ба)/u.test(text)) {
      issue(
        'ambiguous_result',
        'Результат УЗИ сформулирован неоднозначно. Укажите «стельная» или «не стельная».',
        true,
        'result',
      )
    }
    const negative = [
      ...text.matchAll(
        new RegExp(
          `${EDGE}(?:не\\s+стельная|не\\s+буаз|яловая|нестельная|буаз\\s+емес|стельности\\s+нет)${END}`,
          'gu',
        ),
      ),
    ]
    for (const match of negative) put('result', 'open', match[0])
    const withoutNegative = text.replace(
      new RegExp(
        `${EDGE}(?:не\\s+стельная|не\\s+буаз|яловая|нестельная|буаз\\s+емес|стельности\\s+нет)${END}`,
        'gu',
      ),
      ' ',
    )
    for (const match of withoutNegative.matchAll(new RegExp(`${EDGE}(?:стельная|буаз)${END}`, 'gu')))
      put('result', 'pregnant', match[0])
  } else {
    dictionaryMatches('to_group', context.groups ?? [])
    const reason = text.match(/(?:основание|причина|себебі)\s*[:—-]?\s*([^.;!?]+)/u)
    if (reason) put('reason', reason[1].trim(), reason[0])
  }
  const required: DraftField[] =
    context.eventType === 'treatment'
      ? ['diagnosis', 'drug', 'dose', 'course_days', 'milk_withdrawal_days']
      : context.eventType === 'pregnancy-check'
        ? ['result']
        : ['to_group']
  for (const field of required) {
    if (values[field] === undefined && !conflicts.has(field))
      issue(
        'field_not_recognized',
        `Не распознано: ${FIELD_LABELS[field]}. Заполните или проверьте в форме.`,
        false,
        field,
      )
  }
  if (values.date === undefined && !issues.some((i) => i.field === 'date' && i.blocking)) {
    issue('date_not_spoken', 'Дата не распознана. Проверьте дату в основной форме.', false, 'date')
  }
  return {
    animalId: context.animal.id,
    eventType: context.eventType,
    transcript,
    values,
    matches: matches.filter((match) => !conflicts.has(match.field)),
    issues,
    canApply: Object.keys(values).length > 0 && !issues.some((i) => i.blocking),
    requiresHumanReview: true,
  }
}
