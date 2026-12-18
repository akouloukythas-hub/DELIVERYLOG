import { useMemo } from 'react'
import { isOffEntry } from '../lib/workEntry'
import { asNumber } from '../lib/number'
import { useWorkEntries } from './useWorkEntries'
import type { WorkEntryRow } from '../lib/types'

function sumBy<T>(items: T[], get: (t: T) => unknown) {
  return items.reduce((acc, it) => acc + asNumber(get(it)), 0)
}

function safeRatio(numerator: number, denominator: number) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) return 0
  const value = numerator / denominator
  return Number.isFinite(value) ? value : 0
}

export function entryRevenue(e: WorkEntryRow) {
  return asNumber(e.daily_wage) + asNumber(e.tips)
}

export function entryFuelCost(e: WorkEntryRow) {
  return asNumber(e.fuel_liters) * asNumber(e.fuel_price_per_liter)
}

export function entryNet(e: WorkEntryRow) {
  const expenses = entryFuelCost(e) + asNumber(e.service_cost) + asNumber(e.fixed_cost)
  return entryRevenue(e) - expenses
}

export function percentDelta(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous === 0) return null
  const value = ((current - previous) / Math.abs(previous)) * 100
  return Number.isFinite(value) ? value : null
}

export function computeAnalytics(entries: WorkEntryRow[]) {
  const working = entries.filter((entry) => !isOffEntry(entry))
  const totalRevenue = sumBy(working, entryRevenue)
  const totalTips = sumBy(working, (e) => e.tips)
  const totalExpenses = sumBy(working, (e) => entryRevenue(e) - entryNet(e))
  const totalComp = totalRevenue - totalExpenses

  const totalHours = sumBy(working, (e) => e.hours)
  const avgHourly = safeRatio(totalComp, totalHours)

  const totalKm = sumBy(working, (e) => e.km)
  let consumption = 0
  let consumptionWeight = 0
  for (const entry of working) {
    const reading = asNumber(entry.liters_per_100km)
    if (!(reading > 0)) continue
    const km = asNumber(entry.km)
    const weight = km > 0 ? km : 1
    consumption += reading * weight
    consumptionWeight += weight
  }
  const avgConsumptionPer100 = consumptionWeight > 0 ? consumption / consumptionWeight : 0
  const costPerKm = safeRatio(totalExpenses, totalKm)

  const totalOrders = sumBy(working, (e) => e.orders)
  const distinctDays = new Set(working.map((entry) => entry.date)).size
  const avgOrdersPerDay = safeRatio(totalOrders, distinctDays)
  const ordersPerHour = safeRatio(totalOrders, totalHours)
  const avgTipPerOrder = safeRatio(totalTips, totalOrders)

  return {
    totalRevenue,
    totalTips,
    totalExpenses,
    totalComp,
    avgHourly,
    avgConsumptionPer100,
    costPerKm,
    totalOrders,
    avgOrdersPerDay,
    ordersPerHour,
    avgTipPerOrder,
  }
}

export function useAnalytics(range: { startDate: string; endDate: string }) {
  const { listQuery } = useWorkEntries({
    startDate: range.startDate,
    endDate: range.endDate,
  })

  const entries = useMemo(() => listQuery.data ?? [], [listQuery.data])
  const computed = useMemo(() => computeAnalytics(entries), [entries])

  return {
    query: listQuery,
    entries,
    ...computed,
  }
}
