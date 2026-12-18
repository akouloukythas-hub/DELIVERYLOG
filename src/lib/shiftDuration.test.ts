import { describe, expect, it } from 'vitest'
import { clockRangeLabel, durationHours, formatClock, toDbTime } from './shiftDuration'

describe('shiftDuration', () => {
  it('formats valid clock strings and rejects invalid ones', () => {
    expect(formatClock('7:15')).toBe('07:15')
    expect(formatClock('23:59:00')).toBe('23:59')
    expect(formatClock('24:00')).toBe('')
    expect(formatClock('12:60')).toBe('')
    expect(formatClock(null)).toBe('')
  })

  it('builds clock range labels only when both ends are valid', () => {
    expect(clockRangeLabel('07:15:00', '14:15:00')).toBe('07:15–14:15')
    expect(clockRangeLabel('07:15', '')).toBe('')
  })

  it('calculates daytime and overnight durations and rejects equal times', () => {
    expect(durationHours('07:15', '14:15')).toBe(7)
    expect(durationHours('22:00', '02:30')).toBe(4.5)
    expect(durationHours('09:00', '09:00')).toBeNull()
    expect(durationHours('', '14:00')).toBeNull()
  })

  it('converts clock strings to database TIME format', () => {
    expect(toDbTime('9:05')).toBe('09:05:00')
    expect(toDbTime('')).toBeNull()
  })
})
