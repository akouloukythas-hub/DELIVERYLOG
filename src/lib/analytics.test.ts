import { describe, expect, it } from 'vitest'
import { computeAnalytics, entryFuelCost, entryNet, entryRevenue, percentDelta } from '../hooks/useAnalytics'
import { MANUAL_SHIFT_ID, shiftPerformance, shiftPerformanceInsight } from './shiftPerformance'
import type { ShiftPreset, WorkEntryRow } from './types'
import { isOffEntry } from './workEntry'

function makeEntry(overrides: Partial<WorkEntryRow> = {}): WorkEntryRow {
  return {
    id: 'entry-1',
    workspace_id: 'ws-1',
    user_id: 'user-1',
    date: '2026-05-10',
    platform: 'Wolt',
    daily_wage: 50,
    tips: 10,
    hours: 6,
    km: 80,
    liters_per_100km: 3.5,
    orders: 18,
    fuel_liters: 4,
    fuel_price_per_liter: 2,
    service_cost: 2,
    fixed_cost: 0,
    preset_id: null,
    start_time: '07:15:00',
    end_time: '13:15:00',
    created_at: '2026-05-10T14:00:00Z',
    updated_at: '2026-05-10T14:00:00Z',
    ...overrides,
  }
}

function makeOffEntry(date: string): WorkEntryRow {
  return makeEntry({
    id: `off-${date}`,
    date,
    platform: null,
    daily_wage: 0,
    tips: 0,
    hours: 0,
    km: 0,
    liters_per_100km: 0,
    orders: 0,
    fuel_liters: 0,
    fuel_price_per_liter: 0,
    service_cost: 0,
    fixed_cost: 0,
    preset_id: null,
    start_time: null,
    end_time: null,
  })
}

describe('analytics and shift performance', () => {
  it('computes revenue, fuel cost, net, and excludes off entries', () => {
    const work = makeEntry()
    const off = makeOffEntry('2026-05-11')

    expect(isOffEntry(off)).toBe(true)
    expect(isOffEntry(work)).toBe(false)
    expect(entryRevenue(work)).toBe(60)
    expect(entryFuelCost(work)).toBe(8)
    expect(entryNet(work)).toBe(50)

    const stats = computeAnalytics([work, off])
    expect(stats.totalRevenue).toBe(60)
    expect(stats.totalExpenses).toBe(10)
    expect(stats.totalComp).toBe(50)
    expect(stats.avgHourly).toBeCloseTo(50 / 6)
    expect(stats.ordersPerHour).toBe(3)
    expect(stats.avgOrdersPerDay).toBe(18)
    expect(stats.avgConsumptionPer100).toBe(3.5)
    expect(stats.costPerKm).toBeCloseTo(10 / 80)
  })

  it('handles zero-division and percentDelta safely', () => {
    const empty = computeAnalytics([makeOffEntry('2026-05-11')])
    expect(empty.avgHourly).toBe(0)
    expect(empty.ordersPerHour).toBe(0)
    expect(empty.costPerKm).toBe(0)

    expect(percentDelta(120, 100)).toBe(20)
    expect(percentDelta(100, 0)).toBeNull()
    expect(percentDelta(-50, -100)).toBe(50)
  })

  it('groups shift performance by preset and computes insight only for eligible named presets', () => {
    const presets: ShiftPreset[] = [
      {
        id: 'p-morning',
        user_id: 'user-1',
        name: 'Πρωινή',
        start_time: '07:15:00',
        end_time: '14:15:00',
        duration_hours: 7,
        color: null,
        sort_order: 0,
        created_at: '2026-05-01T00:00:00Z',
      },
      {
        id: 'p-evening',
        user_id: 'user-1',
        name: 'Βραδινή',
        start_time: '13:15:00',
        end_time: '20:15:00',
        duration_hours: 7,
        color: null,
        sort_order: 1,
        created_at: '2026-05-01T00:00:00Z',
      },
    ]

    const entries: WorkEntryRow[] = [
      makeEntry({ id: '1', preset_id: 'p-morning', daily_wage: 50, tips: 10, fuel_liters: 0, hours: 5 }),
      makeEntry({ id: '2', preset_id: 'p-morning', daily_wage: 50, tips: 10, fuel_liters: 0, hours: 5 }),
      makeEntry({ id: '3', preset_id: 'p-evening', daily_wage: 60, tips: 20, fuel_liters: 0, hours: 5 }),
      makeEntry({ id: '4', preset_id: 'p-evening', daily_wage: 60, tips: 20, fuel_liters: 0, hours: 5 }),
      makeEntry({ id: '5', preset_id: null, daily_wage: 100, tips: 0, fuel_liters: 0, hours: 2 }),
      makeOffEntry('2026-05-12'),
    ]

    const groups = shiftPerformance(entries, presets)
    expect(groups.map((g) => g.id)).toEqual(['p-morning', 'p-evening', MANUAL_SHIFT_ID])

    const insight = shiftPerformanceInsight(groups)
    expect(insight).toEqual({
      highName: 'Βραδινή',
      lowName: 'Πρωινή',
      diffPerHour: 4,
    })
  })
})
