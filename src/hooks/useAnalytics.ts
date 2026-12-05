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

function revenue(e: WorkEntryRow) {
  return (e.daily_wage ?? 0) + (e.tips ?? 0)
}

function expenses(e: WorkEntryRow) {
  const fuelCost = (e.fuel_liters ?? 0) * (e.fuel_price_per_liter ?? 0)
  return fuelCost + (e.service_cost ?? 0) + (e.fixed_cost ?? 0)
}

export function useAnalytics(range: { startDate: string; endDate: string }) {
  const { listQuery } = useWorkEntries({
    startDate: range.startDate,
    endDate: range.endDate,
  })

  const entries = useMemo(() => listQuery.data ?? [], [listQuery.data])

  const computed = useMemo(() => {
    const totalRevenue = sumBy(entries, revenue)
    const totalTips = sumBy(entries, (e) => e.tips ?? 0)
    const totalExpenses = sumBy(entries, expenses)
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
    }
  }, [entries])

  return {
    query: listQuery,
    entries,
    ...computed,
  }
}
