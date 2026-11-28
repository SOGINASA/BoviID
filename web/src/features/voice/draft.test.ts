import { describe, expect, it } from 'vitest'
import { localCalendarDate } from '@/lib/format'
import { parseVoiceDraft, type DraftContext } from './draft'
import { parseSpokenNumber } from './numbers'

const context: DraftContext = {
  eventType: 'treatment',
  animal: { id: 'synthetic-animal', inv: 101, inzh: 'KZT001' },
  referenceDate: '2026-11-28',
  maxDate: '2026-11-28',
  drugs: ['Тестовый препарат', 'Другой препарат'],
  diagnoses: ['Тестовый диагноз'],
  groups: ['Сухостой', 'Дойное 2'],
}
const parse = (text: string, updates: Partial<DraftContext> = {}) =>
  parseVoiceDraft(text, { ...context, ...updates })

describe('spoken numbers', () => {
  it.each([
    ['сорок', 40],
    ['двадцать пять', 25],
    ['двести сорок', 240],
    ['ноль', 0],
    ['0,5', 0.5],
    ['минус три', -3],
    ['полтора', 1.5],
    ['два с половиной', 2.5],
    ['ноль целых пять десятых', 0.5],
    ['две тысячи сорок', 2040],
    ['бір', 1],
    ['екі', 2],
    ['жиырма бес', 25],
    ['үш жүз', 300],
  ])('parses explicitly spoken %s', (text, value) => expect(parseSpokenNumber(text)).toBe(value))
  it.each(['три пять', 'двадцать десять', 'около сорока', 'несколько', 'тридцать или сорок'])(
    'rejects %s',
    (text) => {
      expect(parseSpokenNumber(text)).toBeNull()
    },
  )
})

describe('treatment draft', () => {
  it('extracts explicit fields with quotes and never produces a saved event', () => {
    const draft = parse(
      'Вчера. Диагноз: тестовый диагноз. Тестовый препарат, сорок мл. Курс три дня. Ожидание по молоку ноль дней.',
    )
    expect(draft.values).toEqual({
      date: '2026-11-27',
      diagnosis: 'Тестовый диагноз',
      drug: 'Тестовый препарат',
      dose: '40 мл',
      course_days: 3,
      milk_withdrawal_days: 0,
    })
    expect(draft.animalId).toBe('synthetic-animal')
    expect(draft.requiresHumanReview).toBe(true)
    expect(draft.canApply).toBe(true)
    expect(draft.matches.every((match) => match.quote.length > 0)).toBe(true)
  })
  it('does not borrow dose or durations from a drug name', () => {
    const draft = parse('Тестовый препарат')
    expect(draft.values).toEqual({ drug: 'Тестовый препарат' })
    expect(
      draft.issues.filter((issue) => issue.code === 'field_not_recognized').map((issue) => issue.field),
    ).toEqual(expect.arrayContaining(['dose', 'course_days', 'milk_withdrawal_days']))
  })
  it('does not guess an unknown or misspelled medicine', () => {
    expect(parse('Тестовий препарат').values.drug).toBeUndefined()
  })
  it('supports explicitly labeled free text diagnosis without clinical inference', () => {
    expect(parse('Диагноз: запись врача. Курс три дня.').values.diagnosis).toBe('запись врача')
  })
  it('rejects conflicting doses, drugs and durations instead of choosing the last', () => {
    for (const text of [
      'Доза 10 мл, доза 20 мл',
      'Тестовый препарат и другой препарат',
      'Курс три дня, курс пять дней',
    ]) {
      const draft = parse(text)
      expect(draft.canApply).toBe(false)
      expect(draft.issues.some((issue) => issue.code === 'conflicting_values')).toBe(true)
    }
  })
  it.each(['Курс -3 дня', 'Курс минус три дня', 'Курс 1,5 дня', 'Курс 70 дней', 'Ожидание -1 день'])(
    'rejects invalid duration: %s',
    (text) => {
      expect(parse(text).issues.some((issue) => issue.code === 'invalid_duration' && issue.blocking)).toBe(
        true,
      )
    },
  )
  it.each(['Доза -40 мл', 'Доза ноль мл', 'Доза минус сорок мл', 'Доза 40'])(
    'requires a positive explicit dose and unit: %s',
    (text) => {
      expect(parse(text).canApply).toBe(false)
    },
  )
  it('parses Kazakh number words in a bounded treatment template', () => {
    const draft = parse('Бүгін. Емдеу үш күн. Күту мерзімі бес күн. Доза қырық мл. Тестовый препарат.')
    expect(draft.values).toMatchObject({
      date: '2026-11-28',
      course_days: 3,
      milk_withdrawal_days: 5,
      dose: '40 мл',
    })
  })
  it.each([
    'Не вводить тестовый препарат',
    'Тестовый диагноз не подтвержден',
    'Возможно, тестовый препарат',
    'Курс три дня, точнее пять дней',
  ])('blocks negation/uncertainty/correction: %s', (text) => {
    expect(parse(text).canApply).toBe(false)
  })
  it('prefers the full dictionary label when one label contains another', () => {
    const draft = parse('Тестовый диагноз полный', {
      diagnoses: ['Тестовый диагноз', 'Тестовый диагноз полный'],
    })
    expect(draft.values.diagnosis).toBe('Тестовый диагноз полный')
    expect(draft.canApply).toBe(true)
  })
})

describe('date and patient binding', () => {
  it.each(['28.11.2026', '2026-11-28', '28 ноября 2026', 'сегодня'])('accepts explicit date %s', (text) => {
    expect(parse(text).values.date).toBe('2026-11-28')
  })
  it.each(['31.02.2026', '29/10/2026', '28 ноября', 'Дата 28.11.26'])(
    'blocks an invalid or ambiguous date: %s',
    (text) => {
      expect(parse(text).canApply).toBe(false)
    },
  )
  it('does not reinterpret today as a historical data cutoff', () => {
    const draft = parse('Сегодня тестовый препарат', { maxDate: '2026-10-31' })
    expect(draft.values.date).toBeUndefined()
    expect(draft.canApply).toBe(false)
    expect(draft.issues.some((issue) => issue.code === 'date_after_limit')).toBe(true)
  })
  it('handles the local date boundary in Qyzylorda', () => {
    expect(localCalendarDate(new Date('2026-11-27T20:30:00Z'))).toBe('2026-11-28')
  })
  it('blocks a conflicting date', () => expect(parse('Сегодня, вчера').canApply).toBe(false))
  it('never switches the selected animal', () => {
    expect(parse('Корова 999. Тестовый препарат.').canApply).toBe(false)
    expect(parse('Корова 101. Тестовый препарат.').canApply).toBe(true)
    expect(parse('Бирка KZT999. Тестовый препарат.').canApply).toBe(false)
    expect(parse('Номер сто один. Тестовый препарат.').canApply).toBe(false)
    expect(parse('Всем коровам тестовый препарат.').canApply).toBe(false)
  })
  it('requires bounded input and a valid context', () => {
    expect(parse('').canApply).toBe(false)
    expect(() => parse('x'.repeat(4001))).toThrow()
    expect(() => parse('Тест', { referenceDate: '2026-02-31' })).toThrow()
  })
})

describe('pregnancy check and movement', () => {
  it.each([
    ['стельная', 'pregnant'],
    ['не стельная', 'open'],
    ['нестельная', 'open'],
    ['яловая', 'open'],
    ['буаз', 'pregnant'],
    ['буаз емес', 'open'],
    ['не буаз', 'open'],
  ])('recognizes explicitly stated %s', (text, result) => {
    expect(parse(text, { eventType: 'pregnancy-check' }).values.result).toBe(result)
  })
  it.each(['Стельная или не стельная', 'Не яловая', 'Стельная?', 'Буаз ба'])(
    'does not choose an uncertain result: %s',
    (text) => {
      expect(parse(text, { eventType: 'pregnancy-check' }).canApply).toBe(false)
    },
  )
  it('matches a known destination and explicit reason', () => {
    const draft = parse('Вчера перевести в сухостой. Основание: запуск.', { eventType: 'movement' })
    expect(draft.values).toEqual({ date: '2026-11-27', to_group: 'Сухостой', reason: 'запуск' })
  })
  it('blocks a negated move and does not invent an unknown group', () => {
    expect(parse('Не переводить в сухостой', { eventType: 'movement' }).canApply).toBe(false)
    expect(parse('Перевести в неизвестную группу', { eventType: 'movement' }).values.to_group).toBeUndefined()
  })
  it('blocks a mixture of event types', () => {
    expect(parse('УЗИ стельная. Тестовый препарат.').canApply).toBe(false)
    expect(parse('Курс три дня', { eventType: 'movement' }).canApply).toBe(false)
  })
})
