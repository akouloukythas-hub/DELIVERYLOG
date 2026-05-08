import { useMemo } from 'react'
import { subDays } from 'date-fns'
import { useWorkEntries } from './useWorkEntries'
import type { WorkEntryRow } from '../lib/types'

function sumBy<T>(items: T[], get: (t: T) => number) {
  return items.reduce((acc, it) => acc + (Number.isFinite(get(it)) ? get(it) : 0), 0)
}

function revenue(e: WorkEntryRow) {
  return (e.daily_wage ?? 0) + (e.tips ?? 0)
}

function expenses(e: WorkEntryRow) {
  const fuelCost = (e.fuel_liters ?? 0) * (e.fuel_price_per_liter ?? 0)
  return fuelCost + (e.service_cost ?? 0) + (e.fixed_cost ?? 0)
}

export function useAnalytics() {
  const since30 = subDays(new Date(), 30)
  const { listQuery } = useWorkEntries({ startDate: since30 })

  const computed = useMemo(() => {
    const entries = listQuery.data ?? []

    const totalRevenue = sumBy(entries, revenue)
    const totalTips = sumBy(entries, (e) => e.tips ?? 0)
    const totalExpenses = sumBy(entries, expenses)
    const totalComp = totalRevenue - totalExpenses

    const totalHours = sumBy(entries, (e) => e.hours ?? 0)
    const avgHourly = totalHours > 0 ? totalComp / totalHours : 0

    const totalKm = sumBy(entries, (e) => e.km ?? 0)
    const fuelLiters = sumBy(entries, (e) => e.fuel_liters ?? 0)
    const avgConsumptionPer100 = totalKm > 0 ? (fuelLiters / totalKm) * 100 : 0
    const costPerKm = totalKm > 0 ? totalExpenses / totalKm : 0

    const totalOrders = sumBy(entries, (e) => e.orders ?? 0)
    const distinctDays = new Set(entries.map((e) => e.date)).size
    const avgOrdersPerDay = distinctDays > 0 ? totalOrders / distinctDays : 0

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
  }, [listQuery.data])

  return {
    query: listQuery,
    ...computed,
  }
}

