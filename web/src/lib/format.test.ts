import { describe, expect, it } from 'vitest'
import { date, dayMonth, num } from './format'

describe('display formatters', () => {
  it('formats ISO dates for Russian UI', () => {
    expect(date('2026-11-28')).toBe('28.11.2026')
    expect(dayMonth('2026-11-28')).toBe('28.11')
  })

  it('renders empty dates and numbers without inventing values', () => {
    expect(date(null)).toBe('—')
    expect(num(null)).toBe('—')
  })

  it('uses a decimal comma for Russian number formatting', () => {
    expect(num(26.1, 1)).toBe('26,1')
  })
})
