import { describe, expect, it } from 'vitest'
import { computeReceiptDedupHash as serverComputeReceiptDedupHash } from '../../api/lib/runReceiptScan.js'
import {
  buildReceiptDedupPayload,
  combineFuelTotals,
  computeReceiptDedupHash,
  findDuplicateFuelReceipt,
  subtractFuelReceipt,
} from './receiptDedup'

describe('receiptDedup and fuel combination helpers', () => {
  it('produces identical SHA-256 dedup_hash on client and server from date|total|liters', async () => {
    expect(buildReceiptDedupPayload('2026-12-19', 12.5, 6.754)).toBe(
      '2026-12-19|12.50|6.75',
    )
    const clientHash = await computeReceiptDedupHash('2026-12-19', 12.5, 6.754)
    const serverHash = serverComputeReceiptDedupHash('2026-12-19', 12.5, 6.754)
    expect(clientHash).toBeTruthy()
    expect(clientHash).toBe(serverHash)
  })

  it('flags duplicate by exact dedup_hash OR same date with amount within ±0.05 EUR', async () => {
    const hash = await computeReceiptDedupHash('2026-12-19', 11.93, 6.45)
    const existing = [
      {
        id: 'r1',
        receipt_date: '2026-12-19',
        total_amount: '11.93', // numeric string as returned by Postgres
        liters: '6.450',
        station_brand: 'Shell',
        dedup_hash: hash,
      },
    ]

    const exact = findDuplicateFuelReceipt(
      { receipt_date: '2026-12-19', total_amount: 11.93, dedup_hash: hash },
      existing,
    )
    expect(exact?.reason).toBe('hash')

    const nearAmount = findDuplicateFuelReceipt(
      { receipt_date: '2026-12-19', total_amount: 11.97, dedup_hash: 'different-hash' },
      existing,
    )
    expect(nearAmount?.reason).toBe('date_amount')

    const outsideTolerance = findDuplicateFuelReceipt(
      { receipt_date: '2026-12-19', total_amount: 12.1, dedup_hash: 'different-hash' },
      existing,
    )
    expect(outsideTolerance).toBeNull()

    const differentDate = findDuplicateFuelReceipt(
      { receipt_date: '2026-12-18', total_amount: 11.93, dedup_hash: 'different-hash' },
      existing,
    )
    expect(differentDate).toBeNull()
  })

  it('combines multiple receipts with weighted price per liter and supports replace & removal', () => {
    const replaced = combineFuelTotals(
      { fuel_liters: 5, fuel_price_per_liter: 1.8, fuel_cost: 9 },
      { liters: 4, price_per_liter: 1.9, total_amount: 7.6 },
      'replace',
    )
    expect(replaced).toEqual({
      fuel_liters: 4,
      fuel_price_per_liter: 1.9,
      fuel_cost: 7.6,
    })

    const appended = combineFuelTotals(
      { fuel_liters: 5, fuel_price_per_liter: 1.8, fuel_cost: 9 },
      { liters: 5, price_per_liter: 2.0, total_amount: 10 },
      'append',
    )
    expect(appended).toEqual({
      fuel_liters: 10,
      fuel_price_per_liter: 1.9,
      fuel_cost: 19,
    })

    const afterRemove = subtractFuelReceipt(appended, {
      liters: 5,
      price_per_liter: 2.0,
      total_amount: 10,
    })
    expect(afterRemove).toEqual({
      fuel_liters: 5,
      fuel_price_per_liter: 1.8,
      fuel_cost: 9,
    })

    const emptied = subtractFuelReceipt(afterRemove, {
      liters: 5,
      price_per_liter: 1.8,
      total_amount: 9,
    })
    expect(emptied).toEqual({
      fuel_liters: 0,
      fuel_price_per_liter: 0,
      fuel_cost: 0,
    })
  })
})
