import { describe, expect, it } from 'vitest'
import {
  buildReceiptDedupPayload,
  coercePositiveNumber,
  computeReceiptDedupHash,
  hasValidImageMagicBytes,
  normalizeReceiptDate,
  normalizeReceiptExtraction,
  normalizeReceiptTime,
  reconcileFuelMath,
} from './runReceiptScan.js'

describe('runReceiptScan helpers', () => {
  it('validates JPEG, PNG, and WebP magic bytes and rejects spoofed files', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
    const webp = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'binary')
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8')

    expect(hasValidImageMagicBytes(jpeg, 'image/jpeg')).toBe(true)
    expect(hasValidImageMagicBytes(png, 'image/png')).toBe(true)
    expect(hasValidImageMagicBytes(webp, 'image/webp')).toBe(true)
    expect(hasValidImageMagicBytes(png, 'image/jpeg')).toBe(false)
    expect(hasValidImageMagicBytes(svg, 'image/jpeg')).toBe(false)
    expect(hasValidImageMagicBytes(svg, 'image/png')).toBe(false)
    expect(hasValidImageMagicBytes(svg, 'image/webp')).toBe(false)
  })

  it('normalizes Greek and ISO dates and rejects impossible or far-future dates', () => {
    const now = new Date('2026-12-19T18:00:00Z')
    expect(normalizeReceiptDate('19/12/2026', now)).toBe('2026-12-19')
    expect(normalizeReceiptDate('19.12.26', now)).toBe('2026-12-19')
    expect(normalizeReceiptDate('2026-12-18 14:35', now)).toBe('2026-12-18')
    expect(normalizeReceiptDate('30/02/2026', now)).toBeNull()
    expect(normalizeReceiptDate('25/12/2026', now)).toBeNull()
    expect(normalizeReceiptDate('not-a-date', now)).toBeNull()
  })

  it('normalizes 24h receipt times', () => {
    expect(normalizeReceiptTime('14:35')).toBe('14:35')
    expect(normalizeReceiptTime('9:05:12')).toBe('09:05')
    expect(normalizeReceiptTime('25:10')).toBeNull()
    expect(normalizeReceiptTime(null)).toBeNull()
  })

  it('parses Greek formatted numbers and rejects negative or out-of-range values', () => {
    expect(coercePositiveNumber('6,450 LT', { decimals: 3, max: 1000 })).toBe(6.45)
    expect(coercePositiveNumber('11,93 €', { decimals: 2, max: 5000 })).toBe(11.93)
    expect(coercePositiveNumber('1.849', { decimals: 3, max: 20 })).toBe(1.849)
    expect(coercePositiveNumber('-5', { decimals: 2, max: 5000 })).toBeNull()
    expect(coercePositiveNumber(0, { decimals: 2, max: 5000 })).toBeNull()
    expect(coercePositiveNumber(999999, { decimals: 2, max: 5000 })).toBeNull()
  })

  it('reconciles fuel math: accepts exact match, flags mismatch, and derives a single missing field', () => {
    const exact = reconcileFuelMath({
      liters: 6.45,
      price_per_liter: 1.849,
      total_amount: 11.93,
    })
    expect(exact.math_mismatch).toBe(false)
    expect(exact.derived_fields).toEqual([])

    const mismatch = reconcileFuelMath({
      liters: 6.45,
      price_per_liter: 1.849,
      total_amount: 15.0,
    })
    expect(mismatch.math_mismatch).toBe(true)

    const derivedPrice = reconcileFuelMath({
      liters: 5,
      price_per_liter: null,
      total_amount: 9.25,
    })
    expect(derivedPrice.price_per_liter).toBe(1.85)
    expect(derivedPrice.derived_fields).toEqual(['price_per_liter'])

    const derivedTotal = reconcileFuelMath({
      liters: 4,
      price_per_liter: 1.85,
      total_amount: null,
    })
    expect(derivedTotal.total_amount).toBe(7.4)
    expect(derivedTotal.derived_fields).toEqual(['total_amount'])

    const derivedLiters = reconcileFuelMath({
      liters: null,
      price_per_liter: 2.0,
      total_amount: 10.0,
    })
    expect(derivedLiters.liters).toBe(5)
    expect(derivedLiters.derived_fields).toEqual(['liters'])
  })

  it('computes dedup_hash strictly from receipt_date | total_amount (2 dec) | liters (2 dec)', () => {
    expect(buildReceiptDedupPayload('2026-12-19', 11.93, 6.452)).toBe(
      '2026-12-19|11.93|6.45',
    )
    expect(buildReceiptDedupPayload(null, 11.93, 6.45)).toBeNull()

    const now = new Date('2026-12-19T20:00:00Z')
    const scanA = normalizeReceiptExtraction(
      {
        is_fuel_receipt: true,
        receipt_date: '19/12/2026',
        receipt_time: '14:32',
        station_name: 'SHELL ΚΗΦΙΣΙΑΣ',
        station_brand: 'Shell',
        station_vat: '094123456',
        liters: 6.451,
        price_per_liter: 1.849,
        total_amount: 11.93,
        payment_method: 'Κάρτα VISA',
      },
      now,
    )
    const scanB = normalizeReceiptExtraction(
      {
        is_fuel_receipt: true,
        receipt_date: '2026-12-19',
        receipt_time: '14:35', // OCR jitter on time
        station_name: 'SH3LL KIFISIAS', // OCR jitter on station name
        station_brand: 'EKO',
        station_vat: '999999999',
        liters: 6.454, // rounds to 6.45 at 2 decimals
        price_per_liter: 1.849,
        total_amount: 11.93,
      },
      now,
    )

    expect(scanA.isFuelReceipt).toBe(true)
    expect(scanA.receipt.payment_method).toBe('card')
    expect(scanA.receipt.station_vat).toBe('094123456')
    expect(scanA.receipt.dedup_hash).toBeTruthy()
    expect(scanA.receipt.dedup_hash).toBe(scanB.receipt.dedup_hash)
    expect(scanA.receipt.dedup_hash).toBe(
      computeReceiptDedupHash('2026-12-19', 11.93, 6.45),
    )
  })

  it('flags non-fuel receipts when is_fuel_receipt is false and no fuel amounts exist', () => {
    const res = normalizeReceiptExtraction({
      is_fuel_receipt: false,
      station_name: 'Supermarket',
      liters: null,
      price_per_liter: null,
      total_amount: null,
    })
    expect(res.isFuelReceipt).toBe(false)
  })
})
