/** Numbers explicitly present in a transcript. No dosage or duration defaults. */
const UNITS: Record<string, number> = {
  ноль: 0,
  нуль: 0,
  один: 1,
  одна: 1,
  одно: 1,
  одну: 1,
  два: 2,
  две: 2,
  три: 3,
  четыре: 4,
  пять: 5,
  шесть: 6,
  семь: 7,
  восемь: 8,
  девять: 9,
  десять: 10,
  одиннадцать: 11,
  двенадцать: 12,
  тринадцать: 13,
  четырнадцать: 14,
  пятнадцать: 15,
  шестнадцать: 16,
  семнадцать: 17,
  восемнадцать: 18,
  девятнадцать: 19,
  нөл: 0,
  бір: 1,
  екі: 2,
  үш: 3,
  төрт: 4,
  бес: 5,
  алты: 6,
  жеті: 7,
  сегіз: 8,
  тоғыз: 9,
}
const TENS: Record<string, number> = {
  двадцать: 20,
  тридцать: 30,
  сорок: 40,
  пятьдесят: 50,
  шестьдесят: 60,
  семьдесят: 70,
  восемьдесят: 80,
  девяносто: 90,
  он: 10,
  жиырма: 20,
  отыз: 30,
  қырық: 40,
  елу: 50,
  алпыс: 60,
  жетпіс: 70,
  сексен: 80,
  тоқсан: 90,
}
const HUNDREDS: Record<string, number> = {
  сто: 100,
  двести: 200,
  триста: 300,
  четыреста: 400,
  пятьсот: 500,
  шестьсот: 600,
  семьсот: 700,
  восемьсот: 800,
  девятьсот: 900,
}
export const NUMBER_WORDS = [
  ...Object.keys(UNITS),
  ...Object.keys(TENS),
  ...Object.keys(HUNDREDS),
  'минус',
  'тысяча',
  'тысячи',
  'тысяч',
  'мың',
  'жүз',
  'полтора',
  'полторы',
  'с',
  'половиной',
  'запятая',
  'целая',
  'целых',
  'десятая',
  'десятых',
  'сотая',
  'сотых',
  'нүкте',
]
export const NUMBER_PATTERN = `(?:[-+]?\\d+(?:[.,]\\d+)?|(?:${NUMBER_WORDS.join('|')})(?:\\s+(?:${NUMBER_WORDS.join('|')})){0,7})`

function smallInteger(tokens: string[]): number | null {
  if (!tokens.length) return null
  let total = 0
  let at = 0
  if (HUNDREDS[tokens[at]] !== undefined) total += HUNDREDS[tokens[at++]]
  else if (tokens[at + 1] === 'жүз' && UNITS[tokens[at]] > 0 && UNITS[tokens[at]] < 10) {
    total += UNITS[tokens[at]] * 100
    at += 2
  } else if (tokens[at] === 'жүз') {
    total += 100
    at++
  }
  if (TENS[tokens[at]] !== undefined) total += TENS[tokens[at++]]
  if (UNITS[tokens[at]] !== undefined) {
    const value = UNITS[tokens[at++]]
    if (total % 100 && value >= 10) return null
    total += value
  }
  return at === tokens.length ? total : null
}

export function parseSpokenNumber(input: string): number | null {
  const raw = input.toLowerCase().replace(/ё/g, 'е').trim().replace(/\s+/g, ' ')
  if (/^[-+]?\d+(?:[.,]\d+)?$/.test(raw)) {
    const value = Number(raw.replace(',', '.'))
    return Number.isFinite(value) ? value : null
  }
  if (raw === 'полтора' || raw === 'полторы') return 1.5
  if (raw.endsWith(' с половиной')) {
    const whole = parseSpokenNumber(raw.slice(0, -' с половиной'.length))
    return whole !== null && Number.isInteger(whole) && whole >= 0 ? whole + 0.5 : null
  }
  const decimal = raw.match(/^(.+?)\s+(?:запятая|нүкте)\s+(.+)$/)
  if (decimal) {
    const whole = parseSpokenNumber(decimal[1])
    const fraction = parseSpokenNumber(decimal[2])
    return whole !== null &&
      Number.isInteger(whole) &&
      whole >= 0 &&
      fraction !== null &&
      Number.isInteger(fraction) &&
      fraction >= 0
      ? Number(`${whole}.${fraction}`)
      : null
  }
  const fraction = raw.match(/^(.+?)\s+цел(?:ая|ых)\s+(.+?)\s+(десят(?:ая|ых)|сот(?:ая|ых))$/)
  if (fraction) {
    const whole = parseSpokenNumber(fraction[1])
    const part = parseSpokenNumber(fraction[2])
    const denominator = fraction[3].startsWith('десят') ? 10 : 100
    return whole !== null &&
      Number.isInteger(whole) &&
      whole >= 0 &&
      part !== null &&
      Number.isInteger(part) &&
      part >= 0 &&
      part < denominator
      ? whole + part / denominator
      : null
  }
  const negative = raw.startsWith('минус ')
  const tokens = (negative ? raw.slice(6) : raw).split(' ')
  const thousand = tokens.findIndex((token) => ['тысяча', 'тысячи', 'тысяч', 'мың'].includes(token))
  let value: number | null
  if (thousand >= 0) {
    const prefix = thousand === 0 ? 1 : smallInteger(tokens.slice(0, thousand))
    const suffix = thousand === tokens.length - 1 ? 0 : smallInteger(tokens.slice(thousand + 1))
    value = prefix !== null && prefix > 0 && suffix !== null ? prefix * 1000 + suffix : null
  } else value = smallInteger(tokens)
  return value === null ? null : negative ? -value : value
}
