import { useMemo } from 'react'
import { useWorkEntries } from './useWorkEntries'
import type { WorkEntryRow } from '../lib/types'

function sumBy<T>(items: T[], get: (t: T) => number) {
  return items.reduce((acc, it) => {
    const value = get(it)
    return acc + (Number.isFinite(value) ? value : 0)
  }, 0)
}

function safeRatio(numerator: number, denominator: number) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) return 0
  const value = numerator / denominator
  return Number.isFinite(value) ? value : 0
}

export function entryRevenue(e: WorkEntryRow) {
  return (e.daily_wage ?? 0) + (e.tips ?? 0)
}

export function entryFuelCost(e: WorkEntryRow) {
  return (e.fuel_liters ?? 0) * (e.fuel_price_per_liter ?? 0)
}

export function entryNet(e: WorkEntryRow) {
  const expenses = entryFuelCost(e) + (e.service_cost ?? 0) + (e.fixed_cost ?? 0)
  return entryRevenue(e) - expenses
}

export function percentDelta(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous === 0) return null
  const value = ((current - previous) / Math.abs(previous)) * 100
  return Number.isFinite(value) ? value : null
}

export function computeAnalytics(entries: WorkEntryRow[]) {
  const totalRevenue = sumBy(entries, entryRevenue)
  const totalTips = sumBy(entries, (e) => e.tips ?? 0)
  const totalExpenses = sumBy(entries, (e) => entryRevenue(e) - entryNet(e))
  const totalComp = totalRevenue - totalExpenses

  const totalHours = sumBy(entries, (e) => e.hours ?? 0)
  const avgHourly = safeRatio(totalComp, totalHours)

  const totalKm = sumBy(entries, (e) => e.km ?? 0)
  const fuelLiters = sumBy(entries, (e) => e.fuel_liters ?? 0)
  const avgConsumptionPer100 = safeRatio(fuelLiters * 100, totalKm)
  const costPerKm = safeRatio(totalExpenses, totalKm)

  const totalOrders = sumBy(entries, (e) => e.orders ?? 0)
  const distinctDays = new Set(entries.map((e) => e.date)).size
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
