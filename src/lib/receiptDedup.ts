import { asNumber } from './number'

export const DUPLICATE_AMOUNT_TOLERANCE_EUR = 0.05

/**
 * Canonical dedup payload using ONLY stable core fields:
 * `receipt_date | total_amount (2 decimals) | liters (2 decimals)`.
 * Matches the backend `buildReceiptDedupPayload` byte-for-byte.
 */
export function buildReceiptDedupPayload(
  receiptDate: string | null | undefined,
  totalAmount: number | null | undefined,
  liters: number | null | undefined,
): string | null {
  if (!receiptDate || !/^\d{4}-\d{2}-\d{2}$/.test(receiptDate)) return null
  if (totalAmount == null || !Number.isFinite(totalAmount) || totalAmount <= 0) {
    return null
  }
  if (liters == null || !Number.isFinite(liters) || liters <= 0) return null
  return `${receiptDate}|${totalAmount.toFixed(2)}|${liters.toFixed(2)}`
}

export async function computeReceiptDedupHash(
  receiptDate: string | null | undefined,
  totalAmount: number | null | undefined,
  liters: number | null | undefined,
): Promise<string | null> {
  const payload = buildReceiptDedupPayload(receiptDate, totalAmount, liters)
  if (!payload) return null
  if (!globalThis.crypto?.subtle) return null
  const encoded = new TextEncoder().encode(payload)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

export type DuplicateComparableReceipt = {
  id?: string
  receipt_date: string
  total_amount: unknown
  liters?: unknown
  station_name?: string | null
  station_brand?: string | null
  dedup_hash?: string | null
}

export type DuplicateMatch<T extends DuplicateComparableReceipt> = {
  match: T
  reason: 'hash' | 'date_amount'
}

/**
 * Flags a duplicate if EITHER:
 * 1. `dedup_hash` matches an existing receipt, OR
 * 2. an existing receipt has the same `receipt_date` and `abs(total_amount - amount) <= 0.05`.
 */
export function findDuplicateFuelReceipt<T extends DuplicateComparableReceipt>(
  candidate: {
    receipt_date: string
    total_amount: number
    dedup_hash: string | null
  },
  existing: readonly T[],
): DuplicateMatch<T> | null {
  if (candidate.dedup_hash) {
    for (const row of existing) {
      if (row.dedup_hash && row.dedup_hash === candidate.dedup_hash) {
        return { match: row, reason: 'hash' }
      }
    }
  }

  if (
    /^\d{4}-\d{2}-\d{2}$/.test(candidate.receipt_date) &&
    Number.isFinite(candidate.total_amount) &&
    candidate.total_amount > 0
  ) {
    for (const row of existing) {
      if (row.receipt_date !== candidate.receipt_date) continue
      const existingAmount = asNumber(row.total_amount)
      if (!(existingAmount > 0)) continue
      if (Math.abs(existingAmount - candidate.total_amount) <= DUPLICATE_AMOUNT_TOLERANCE_EUR + 1e-9) {
        return { match: row, reason: 'date_amount' }
      }
    }
  }

  return null
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

export type FuelDraftTotals = {
  fuel_liters: number
  fuel_price_per_liter: number
  fuel_cost: number
}

/**
 * Combines existing shift fuel totals with a newly scanned receipt.
 * - `replace`: overwrites with incoming receipt totals.
 * - `append`: sums liters & cost and calculates weighted average price/liter.
 */
export function combineFuelTotals(
  existing: FuelDraftTotals,
  incoming: { liters: number; price_per_liter: number; total_amount: number },
  mode: 'replace' | 'append',
): FuelDraftTotals {
  const inLiters = Math.max(0, roundTo(incoming.liters, 3))
  const inTotal = Math.max(0, roundTo(incoming.total_amount, 2))
  const inPrice =
    incoming.price_per_liter > 0
      ? roundTo(incoming.price_per_liter, 3)
      : inLiters > 0 && inTotal > 0
        ? roundTo(inTotal / inLiters, 3)
        : 0

  if (mode === 'replace') {
    return {
      fuel_liters: inLiters,
      fuel_price_per_liter: inPrice,
      fuel_cost: inTotal > 0 ? inTotal : roundTo(inLiters * inPrice, 2),
    }
  }

  const prevLiters = Math.max(0, asNumber(existing.fuel_liters))
  const prevPrice = Math.max(0, asNumber(existing.fuel_price_per_liter))
  const prevCost =
    asNumber(existing.fuel_cost) > 0
      ? asNumber(existing.fuel_cost)
      : roundTo(prevLiters * prevPrice, 2)

  const totalLiters = roundTo(prevLiters + inLiters, 3)
  const totalCost = roundTo(prevCost + (inTotal > 0 ? inTotal : roundTo(inLiters * inPrice, 2)), 2)
  const weightedPrice =
    totalLiters > 0 && totalCost > 0 ? roundTo(totalCost / totalLiters, 3) : inPrice

  return {
    fuel_liters: totalLiters,
    fuel_price_per_liter: weightedPrice,
    fuel_cost: totalCost,
  }
}

export function subtractFuelReceipt(
  existing: FuelDraftTotals,
  removed: { liters: number; price_per_liter: number; total_amount: number },
): FuelDraftTotals {
  const prevLiters = Math.max(0, asNumber(existing.fuel_liters))
  const prevPrice = Math.max(0, asNumber(existing.fuel_price_per_liter))
  const prevCost =
    asNumber(existing.fuel_cost) > 0
      ? asNumber(existing.fuel_cost)
      : roundTo(prevLiters * prevPrice, 2)

  const remLiters = Math.max(0, asNumber(removed.liters))
  const remCost =
    asNumber(removed.total_amount) > 0
      ? asNumber(removed.total_amount)
      : roundTo(remLiters * asNumber(removed.price_per_liter), 2)

  const nextLiters = roundTo(Math.max(0, prevLiters - remLiters), 3)
  const nextCost = roundTo(Math.max(0, prevCost - remCost), 2)

  if (!(nextLiters > 0) || !(nextCost > 0)) {
    return {
      fuel_liters: 0,
      fuel_price_per_liter: 0,
      fuel_cost: 0,
    }
  }

  return {
    fuel_liters: nextLiters,
    fuel_price_per_liter: roundTo(nextCost / nextLiters, 3),
    fuel_cost: nextCost,
  }
}
