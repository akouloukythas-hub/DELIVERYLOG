import { asNumber } from './number'
import type { ShiftPreset, WorkEntryRow } from './types'
import { isOffEntry } from './workEntry'

export const MANUAL_SHIFT_ID = '__manual__'
export const MANUAL_SHIFT_LABEL = 'Άλλες / Χειροκίνητες'

export type ShiftPerformanceGroup = {
  id: string
  name: string
  color: string | null
  named: boolean
  shifts: number
  hours: number
  earnings: number
  tips: number
  km: number
  hourly: number
  tipsPerHour: number
  tipsPerShift: number
  kmPerShift: number
}

export type ShiftInsight = {
  highName: string
  lowName: string
  diffPerHour: number
}

function fuelCost(entry: WorkEntryRow) {
  return asNumber(entry.fuel_liters) * asNumber(entry.fuel_price_per_liter)
}

/** Wage + tips − fuel. Service and fixed costs are excluded so one-off bills do not skew a shift type. */
export function shiftComparableEarnings(entry: WorkEntryRow) {
  return asNumber(entry.daily_wage) + asNumber(entry.tips) - fuelCost(entry)
}

function perHour(total: number, hours: number) {
  if (!(hours > 0) || !Number.isFinite(total) || !Number.isFinite(hours)) return 0
  const value = total / hours
  return Number.isFinite(value) ? value : 0
}

function perShift(total: number, shifts: number) {
  if (!(shifts > 0) || !Number.isFinite(total)) return 0
  const value = total / shifts
  return Number.isFinite(value) ? value : 0
}

export function shiftPerformance(entries: WorkEntryRow[], presets: ShiftPreset[]) {
  const presetById = new Map(presets.map((preset) => [preset.id, preset]))
  const buckets = new Map<
    string,
    {
      name: string
      color: string | null
      named: boolean
      sort: number
      shifts: number
      hours: number
      earnings: number
      tips: number
      km: number
    }
  >()

  for (const entry of entries) {
    if (isOffEntry(entry)) continue
    const preset = entry.preset_id ? presetById.get(entry.preset_id) : undefined
    const id = preset?.id ?? MANUAL_SHIFT_ID
    const bucket = buckets.get(id) ?? {
      name: preset?.name ?? MANUAL_SHIFT_LABEL,
      color: preset?.color ?? null,
      named: Boolean(preset),
      sort: preset ? asNumber(preset.sort_order) : Number.MAX_SAFE_INTEGER,
      shifts: 0,
      hours: 0,
      earnings: 0,
      tips: 0,
      km: 0,
    }
    bucket.shifts += 1
    bucket.hours += asNumber(entry.hours)
    bucket.earnings += shiftComparableEarnings(entry)
    bucket.tips += asNumber(entry.tips)
    bucket.km += asNumber(entry.km)
    buckets.set(id, bucket)
  }

  return [...buckets.entries()]
    .sort((a, b) => a[1].sort - b[1].sort || a[1].name.localeCompare(b[1].name, 'el'))
    .map(([id, bucket]): ShiftPerformanceGroup => ({
      id,
      name: bucket.name,
      color: bucket.color,
      named: bucket.named,
      shifts: bucket.shifts,
      hours: bucket.hours,
      earnings: bucket.earnings,
      tips: bucket.tips,
      km: bucket.km,
      hourly: perHour(bucket.earnings, bucket.hours),
      tipsPerHour: perHour(bucket.tips, bucket.hours),
      tipsPerShift: perShift(bucket.tips, bucket.shifts),
      kmPerShift: perShift(bucket.km, bucket.shifts),
    }))
}

/** Highest vs lowest named preset, each with at least two shifts and some hours. Manual shifts are excluded. */
export function shiftPerformanceInsight(groups: ShiftPerformanceGroup[]): ShiftInsight | null {
  const eligible = groups.filter((group) => group.named && group.shifts >= 2 && group.hours > 0)
  if (eligible.length < 2) return null

  let high = eligible[0]
  let low = eligible[0]
  if (!high || !low) return null
  for (const group of eligible) {
    if (group.hourly > high.hourly) high = group
    if (group.hourly < low.hourly) low = group
  }
  if (high.id === low.id) return null
  const diff = high.hourly - low.hourly
  if (!Number.isFinite(diff) || Math.abs(diff) < 0.005) return null
  return { highName: high.name, lowName: low.name, diffPerHour: diff }
}
