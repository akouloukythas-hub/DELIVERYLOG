import { describe, expect, it } from 'vitest'
import {
  buildHeuristicMapping,
  mergeMapping,
  needsAiFallback,
  normalizeHeader,
} from './importFields'

describe('importFields', () => {
  it('normalizes Greek accents, punctuation, and final sigma', () => {
    expect(normalizeHeader('Ημερομηνία')).toBe('ημερομηνια')
    expect(normalizeHeader('Ώρες')).toBe('ωρεσ')
    expect(normalizeHeader('Αρ. Παρ.')).toBe('αρπαρ')
  })

  it('maps Greek and English headers heuristically without duplicate assignments', () => {
    const headers = ['Ημερομηνία', 'Πλατφόρμα', 'Μεροκάματο', 'Tips', 'Ώρες', 'Χλμ', 'Αρ. Παρ.']
    const mapped = buildHeuristicMapping(headers)
    expect(mapped).toMatchObject({
      date: 'Ημερομηνία',
      platform: 'Πλατφόρμα',
      daily_wage: 'Μεροκάματο',
      tips: 'Tips',
      hours: 'Ώρες',
      km: 'Χλμ',
      orders: 'Αρ. Παρ.',
    })
    expect(needsAiFallback(mapped, headers.length)).toBe(false)
  })

  it('merges incoming AI mapping without overwriting existing or reusing headers', () => {
    const current = { date: 'Date', tips: 'Tip' }
    const merged = mergeMapping(
      current,
      { date: 'OtherDate', tips: 'OtherTip', hours: 'Date', km: 'Distance', orders: 'Unknown' },
      ['Date', 'Tip', 'Distance'],
    )
    expect(merged).toEqual({
      date: 'Date',
      tips: 'Tip',
      km: 'Distance',
    })
  })
})
