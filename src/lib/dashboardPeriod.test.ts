import { describe, expect, it } from 'vitest'
import {
  previousDashboardPeriod,
  resolveDashboardPeriod,
  shiftCustomRange,
} from './dashboardPeriod'

describe('dashboardPeriod', () => {
  it('resolves month and previous month boundaries accurately', () => {
    const now = new Date(2026, 2, 15) // 2026-03-15
    const current = resolveDashboardPeriod('month', undefined, now)
    expect(current?.startDate).toBe('2026-03-01')
    expect(current?.endDate).toBe('2026-03-31')

    const prev = previousDashboardPeriod('month', current!)
    expect(prev?.startDate).toBe('2026-02-01')
    expect(prev?.endDate).toBe('2026-02-28')
  })

  it('rejects reversed or invalid custom ranges and shifts valid ranges by span length', () => {
    expect(resolveDashboardPeriod('custom', { from: '2026-05-10', to: '2026-05-05' })).toBeNull()
    expect(resolveDashboardPeriod('custom', { from: '2026-02-30', to: '2026-03-01' })).toBeNull()

    const custom = resolveDashboardPeriod('custom', { from: '2026-05-10', to: '2026-05-12' })
    expect(custom?.startDate).toBe('2026-05-10')
    expect(custom?.endDate).toBe('2026-05-12')

    const prev = previousDashboardPeriod('custom', custom!)
    expect(prev?.startDate).toBe('2026-05-07')
    expect(prev?.endDate).toBe('2026-05-09')

    expect(shiftCustomRange({ from: '2026-05-10', to: '2026-05-12' }, 1)).toEqual({
      from: '2026-05-13',
      to: '2026-05-15',
    })
  })
})
