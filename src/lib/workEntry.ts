import { asNumber } from './number'
import type { WorkEntryRow } from './types'

export function isOffEntry(entry: WorkEntryRow) {
  return (
    asNumber(entry.daily_wage) === 0 &&
    asNumber(entry.tips) === 0 &&
    asNumber(entry.hours) === 0 &&
    asNumber(entry.km) === 0 &&
    asNumber(entry.liters_per_100km) === 0 &&
    asNumber(entry.orders) === 0 &&
    asNumber(entry.fuel_liters) === 0 &&
    asNumber(entry.fuel_price_per_liter) === 0 &&
    asNumber(entry.service_cost) === 0 &&
    asNumber(entry.fixed_cost) === 0
  )
}
