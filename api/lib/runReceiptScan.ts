import { createHash } from 'node:crypto'
import { GoogleGenAI, Type } from '@google/genai'
import { z } from 'zod'
import {
  ClerkSyncHttpError,
  requireEnv,
  verifyClerkBearer,
} from './verifyClerkBearer.js'

export const RECEIPT_ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const

export type ReceiptMimeType = (typeof RECEIPT_ALLOWED_MIME_TYPES)[number]

export const RECEIPT_FIELD_KEYS = [
  'receipt_date',
  'receipt_time',
  'station_name',
  'station_brand',
  'station_vat',
  'fuel_type',
  'liters',
  'price_per_liter',
  'total_amount',
  'payment_method',
] as const

export type ReceiptFieldKey = (typeof RECEIPT_FIELD_KEYS)[number]
export type FuelMathField = 'liters' | 'price_per_liter' | 'total_amount'
export type ReceiptPaymentMethod = 'card' | 'cash'

const MAX_BODY_BYTES = 3 * 1024 * 1024
const MAX_IMAGE_BYTES = 2 * 1024 * 1024
const GEMINI_TIMEOUT_MS = 18_000
const RATE_WINDOW_MS = 10 * 60 * 1000
const RATE_MAX_REQUESTS = 20
const DEFAULT_RECEIPT_MODEL = 'gemini-3.5-flash-lite'
const MATH_TOLERANCE_EUR = 0.05

const receiptScanHits = new Map<string, number[]>()

const ReceiptScanBodySchema = z.object({
  imageBase64: z.string().min(16).max(3 * 1024 * 1024),
  mimeType: z.enum(RECEIPT_ALLOWED_MIME_TYPES),
})

export type ScannedReceiptData = {
  receipt_date: string | null
  receipt_time: string | null
  station_name: string | null
  station_brand: string | null
  station_vat: string | null
  fuel_type: string | null
  liters: number | null
  price_per_liter: number | null
  total_amount: number | null
  payment_method: ReceiptPaymentMethod | null
  dedup_hash: string | null
  confidence: Partial<Record<ReceiptFieldKey, number>>
  derived_fields: FuelMathField[]
  math_mismatch: boolean
  notes?: string
}

export type ReceiptScanOk = {
  ok: true
  receipt: ScannedReceiptData
  source: 'gemini'
}

export function resetReceiptScanRateLimitForTests() {
  receiptScanHits.clear()
}

function measureJsonBytes(value: unknown): number | null {
  try {
    const serialized = JSON.stringify(value)
    if (typeof serialized !== 'string') return 0
    return Buffer.byteLength(serialized, 'utf8')
  } catch (error) {
    console.error('[runReceiptScan] Failed to measure JSON body:', error)
    return null
  }
}

function assertBodySize(body: unknown) {
  const bytes = measureJsonBytes(body)
  if (bytes == null) {
    throw new ClerkSyncHttpError(400, 'Invalid request body')
  }
  if (bytes > MAX_BODY_BYTES) {
    console.error('[runReceiptScan] Payload too large:', bytes)
    throw new ClerkSyncHttpError(413, 'Payload Too Large')
  }
}

function pruneReceiptScanHits(now: number) {
  for (const [userId, stamps] of receiptScanHits) {
    const fresh = stamps.filter((stamp) => now - stamp < RATE_WINDOW_MS)
    if (fresh.length === 0) receiptScanHits.delete(userId)
    else if (fresh.length !== stamps.length) receiptScanHits.set(userId, fresh)
  }
}

function assertReceiptScanRateLimit(userId: string) {
  const now = Date.now()
  pruneReceiptScanHits(now)
  const recent = receiptScanHits.get(userId) ?? []
  if (recent.length >= RATE_MAX_REQUESTS) {
    throw new ClerkSyncHttpError(429, 'Too Many Requests')
  }
  recent.push(now)
  receiptScanHits.set(userId, recent)
}

export function hasValidImageMagicBytes(
  buf: Buffer,
  mimeType: ReceiptMimeType,
): boolean {
  if (mimeType === 'image/jpeg') {
    return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
  }
  if (mimeType === 'image/png') {
    return (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    )
  }
  return (
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  )
}

function decodeAndValidateImage(
  rawBase64: string,
  mimeType: ReceiptMimeType,
): string {
  const stripped = rawBase64
    .trim()
    .replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '')
    .replace(/\s+/g, '')

  if (!stripped || !/^[A-Za-z0-9+/]+={0,2}$/.test(stripped)) {
    throw new ClerkSyncHttpError(400, 'Invalid image encoding')
  }

  const buf = Buffer.from(stripped, 'base64')
  if (buf.length === 0) {
    throw new ClerkSyncHttpError(400, 'Invalid image encoding')
  }
  if (buf.length > MAX_IMAGE_BYTES) {
    throw new ClerkSyncHttpError(413, 'Payload Too Large')
  }
  if (!hasValidImageMagicBytes(buf, mimeType)) {
    throw new ClerkSyncHttpError(400, 'Invalid image file')
  }

  return stripped
}

function stripCodeFence(text: string): string {
  const trimmed = text.trim()
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  return fenced?.[1]?.trim() || trimmed
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function coerceString(value: unknown, maxLen: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().replace(/\s+/g, ' ')
  if (!trimmed) return null
  const lower = trimmed.toLowerCase()
  if (lower === 'null' || lower === 'none' || lower === 'n/a') return null
  return trimmed.slice(0, maxLen)
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

export function coercePositiveNumber(
  value: unknown,
  opts: { decimals: number; max: number },
): number | null {
  if (value == null) return null
  let num: number
  if (typeof value === 'number') {
    num = value
  } else if (typeof value === 'string') {
    const cleaned = value
      .trim()
      .replace(/[\s\u00A0€$]/g, '')
      .replace(/(lt|lit|ltr|λ|λίτρα|ευρώ|eur)$/i, '')
    if (!cleaned) return null
    const hasDot = cleaned.includes('.')
    const hasComma = cleaned.includes(',')
    let normalized = cleaned
    if (hasDot && hasComma) {
      const decimalIsComma = cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')
      normalized = decimalIsComma
        ? cleaned.replaceAll('.', '').replace(',', '.')
        : cleaned.replaceAll(',', '')
    } else if (hasComma) {
      normalized =
        cleaned.split(',').length - 1 > 1
          ? cleaned.replaceAll(',', '')
          : cleaned.replace(',', '.')
    }
    num = Number(normalized)
  } else {
    return null
  }

  if (!Number.isFinite(num) || num <= 0 || num > opts.max) return null
  return roundTo(num, opts.decimals)
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false
  }
  const dt = new Date(Date.UTC(year, month - 1, day))
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  )
}

export function normalizeReceiptDate(
  value: unknown,
  now: Date = new Date(),
): string | null {
  const raw = coerceString(value, 40)
  if (!raw) return null
  const dateOnly = raw.split(/[T\s]/)[0] ?? ''

  let year: number | null = null
  let month: number | null = null
  let day: number | null = null

  const iso = dateOnly.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/)
  if (iso) {
    year = Number(iso[1])
    month = Number(iso[2])
    day = Number(iso[3])
  } else {
    const dmy = dateOnly.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/)
    if (dmy) {
      day = Number(dmy[1])
      month = Number(dmy[2])
      const rawYear = Number(dmy[3])
      year = dmy[3] && dmy[3].length === 2 ? 2000 + rawYear : rawYear
    }
  }

  if (year == null || month == null || day == null) return null
  if (!isValidCalendarDate(year, month, day)) return null

  const parsedUtc = Date.UTC(year, month - 1, day)
  const maxFutureUtc = now.getTime() + 2 * 24 * 60 * 60 * 1000
  if (parsedUtc > maxFutureUtc) return null

  return `${year}-${pad2(month)}-${pad2(day)}`
}

export function normalizeReceiptTime(value: unknown): string | null {
  const raw = coerceString(value, 20)
  if (!raw) return null
  const match = raw.match(/(\d{1,2}):(\d{2})(?::\d{2})?/)
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return null
  }
  return `${pad2(hours)}:${pad2(minutes)}`
}

function normalizeStationVat(value: unknown): string | null {
  const raw = coerceString(value, 32)
  if (!raw) return null
  const digits = raw.replace(/\D+/g, '')
  return digits.length === 9 ? digits : null
}

function normalizePaymentMethod(value: unknown): ReceiptPaymentMethod | null {
  const raw = coerceString(value, 32)?.toLowerCase()
  if (!raw) return null
  if (
    raw === 'card' ||
    raw.includes('καρτ') ||
    raw.includes('κάρτ') ||
    raw.includes('visa') ||
    raw.includes('mastercard') ||
    raw.includes('pos')
  ) {
    return 'card'
  }
  if (raw === 'cash' || raw.includes('μετρητ')) {
    return 'cash'
  }
  return null
}

function coerceConfidenceValue(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, Math.min(1, value))
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value)
    if (Number.isFinite(n)) return Math.max(0, Math.min(1, n))
  }
  return undefined
}

/**
 * Canonical dedup hash payload using ONLY the stable core fields:
 * `receipt_date | total_amount (2 decimals) | liters (2 decimals)`.
 * Excludes receipt_time and station_name/vat so minor OCR jitter never breaks dedup.
 */
export function buildReceiptDedupPayload(
  receiptDate: string | null,
  totalAmount: number | null,
  liters: number | null,
): string | null {
  if (!receiptDate || !/^\d{4}-\d{2}-\d{2}$/.test(receiptDate)) return null
  if (totalAmount == null || !Number.isFinite(totalAmount) || totalAmount <= 0) {
    return null
  }
  if (liters == null || !Number.isFinite(liters) || liters <= 0) return null
  return `${receiptDate}|${totalAmount.toFixed(2)}|${liters.toFixed(2)}`
}

export function computeReceiptDedupHash(
  receiptDate: string | null,
  totalAmount: number | null,
  liters: number | null,
): string | null {
  const payload = buildReceiptDedupPayload(receiptDate, totalAmount, liters)
  if (!payload) return null
  return createHash('sha256').update(payload, 'utf8').digest('hex')
}

export function reconcileFuelMath(input: {
  liters: number | null
  price_per_liter: number | null
  total_amount: number | null
}): {
  liters: number | null
  price_per_liter: number | null
  total_amount: number | null
  derived_fields: FuelMathField[]
  math_mismatch: boolean
} {
  let { liters, price_per_liter, total_amount } = input
  const derived_fields: FuelMathField[] = []
  let math_mismatch = false

  if (liters != null && price_per_liter != null && total_amount != null) {
    const expected = roundTo(liters * price_per_liter, 2)
    if (Math.abs(expected - total_amount) > MATH_TOLERANCE_EUR) {
      math_mismatch = true
    }
  } else if (liters != null && price_per_liter != null && total_amount == null) {
    total_amount = roundTo(liters * price_per_liter, 2)
    derived_fields.push('total_amount')
  } else if (liters != null && total_amount != null && price_per_liter == null) {
    const derived = roundTo(total_amount / liters, 3)
    if (derived > 0 && derived <= 20) {
      price_per_liter = derived
      derived_fields.push('price_per_liter')
    }
  } else if (price_per_liter != null && total_amount != null && liters == null) {
    const derived = roundTo(total_amount / price_per_liter, 3)
    if (derived > 0 && derived <= 1000) {
      liters = derived
      derived_fields.push('liters')
    }
  }

  return {
    liters,
    price_per_liter,
    total_amount,
    derived_fields,
    math_mismatch,
  }
}

export function normalizeReceiptExtraction(
  json: unknown,
  now: Date = new Date(),
): { isFuelReceipt: boolean; receipt: ScannedReceiptData } {
  const root = asRecord(json)
  if (!root) {
    throw new ClerkSyncHttpError(500, 'Receipt scan failed')
  }

  const receipt_date = normalizeReceiptDate(root.receipt_date, now)
  const receipt_time = normalizeReceiptTime(root.receipt_time)
  const station_name = coerceString(root.station_name, 120)
  const station_brand = coerceString(root.station_brand, 60)
  const station_vat = normalizeStationVat(root.station_vat)
  const fuel_type = coerceString(root.fuel_type, 60)
  const payment_method = normalizePaymentMethod(root.payment_method)

  const rawLiters = coercePositiveNumber(root.liters, { decimals: 3, max: 1000 })
  const rawPrice = coercePositiveNumber(root.price_per_liter, {
    decimals: 3,
    max: 20,
  })
  const rawTotal = coercePositiveNumber(root.total_amount, {
    decimals: 2,
    max: 5000,
  })

  const math = reconcileFuelMath({
    liters: rawLiters,
    price_per_liter: rawPrice,
    total_amount: rawTotal,
  })

  const hasAnyNumericFuelData =
    math.liters != null || math.price_per_liter != null || math.total_amount != null

  const explicitIsFuel =
    typeof root.is_fuel_receipt === 'boolean' ? root.is_fuel_receipt : null

  const isFuelReceipt =
    explicitIsFuel === false && !hasAnyNumericFuelData ? false : explicitIsFuel !== false

  const confidence: Partial<Record<ReceiptFieldKey, number>> = {}
  const confidenceSource = asRecord(root.confidence)
  if (confidenceSource) {
    for (const key of RECEIPT_FIELD_KEYS) {
      const value = coerceConfidenceValue(confidenceSource[key])
      if (value != null) confidence[key] = value
    }
  }

  const notes = coerceString(root.notes, 300) ?? undefined
  const dedup_hash = computeReceiptDedupHash(
    receipt_date,
    math.total_amount,
    math.liters,
  )

  return {
    isFuelReceipt,
    receipt: {
      receipt_date,
      receipt_time,
      station_name,
      station_brand,
      station_vat,
      fuel_type,
      liters: math.liters,
      price_per_liter: math.price_per_liter,
      total_amount: math.total_amount,
      payment_method,
      dedup_hash,
      confidence,
      derived_fields: math.derived_fields,
      math_mismatch: math.math_mismatch,
      notes,
    },
  }
}

const responseSchema = {
  type: Type.OBJECT,
  properties: {
    is_fuel_receipt: {
      type: Type.BOOLEAN,
      description:
        'True if the image shows a gas station / fuel purchase receipt, false otherwise.',
    },
    receipt_date: {
      type: Type.STRING,
      nullable: true,
      description: 'Receipt issue date normalized as YYYY-MM-DD, or null if unreadable.',
    },
    receipt_time: {
      type: Type.STRING,
      nullable: true,
      description: 'Receipt issue time as 24h HH:MM, or null if unreadable.',
    },
    station_name: {
      type: Type.STRING,
      nullable: true,
      description: 'Gas station legal/display name as printed on the receipt, or null.',
    },
    station_brand: {
      type: Type.STRING,
      nullable: true,
      description:
        'Normalized fuel brand if recognizable (e.g. Shell, EKO, BP, Avin, Aegean, Revoil, Silk Oil, Coral, ELIN, JetOil, Cyclon), or null.',
    },
    station_vat: {
      type: Type.STRING,
      nullable: true,
      description: '9-digit Greek VAT number (ΑΦΜ) of the gas station, digits only, or null.',
    },
    fuel_type: {
      type: Type.STRING,
      nullable: true,
      description:
        'Normalized fuel type in Greek (e.g. Αμόλυβδη 95, Αμόλυβδη 100, Diesel, LPG), or null.',
    },
    liters: {
      type: Type.NUMBER,
      nullable: true,
      description: 'Quantity of fuel in liters (up to 3 decimals), or null.',
    },
    price_per_liter: {
      type: Type.NUMBER,
      nullable: true,
      description: 'Unit price per liter in EUR (up to 3 decimals), or null.',
    },
    total_amount: {
      type: Type.NUMBER,
      nullable: true,
      description: 'Total paid amount for fuel in EUR including VAT (2 decimals), or null.',
    },
    payment_method: {
      type: Type.STRING,
      nullable: true,
      description: '"card" or "cash", or null if unclear.',
    },
    confidence: {
      type: Type.OBJECT,
      description: '0 to 1 confidence score per extracted field.',
      properties: Object.fromEntries(
        RECEIPT_FIELD_KEYS.map((key) => [key, { type: Type.NUMBER }]),
      ),
    },
    notes: {
      type: Type.STRING,
      nullable: true,
      description: 'Short Greek note if any field was blurry or ambiguous, else null.',
    },
  },
  required: ['is_fuel_receipt'],
}

const RECEIPT_PROMPT = [
  'You are an OCR & structured data extractor for Greek gas station receipts (Α.Λ.Π. / Απόδειξη Λιανικής Πώλησης καυσίμων / Απόδειξη Εσόδου).',
  'Inspect the image carefully and extract fuel purchase fields into JSON matching the schema.',
  'Rules:',
  '- Set is_fuel_receipt=false if the image is NOT a gas station / fuel receipt.',
  '- Greek receipts use DD/MM/YYYY for dates and comma for decimals (e.g. 6,450 LT, 1,849 €/L, 11,93 €). Convert dates to YYYY-MM-DD and numbers to standard JSON numbers.',
  '- If the receipt has both fuel and non-fuel items (e.g. water/coffee), extract ONLY the fuel liters, fuel unit price, and fuel total amount.',
  '- Recognize Greek gas station brands (Shell, EKO, BP, Avin, Aegean, Revoil, Silk Oil, Coral, ELIN, JetOil, Cyclon) from header text, website/footer (e.g. avinoil.gr), or logo.',
  '- Extract ΑΦΜ (9 digits) as station_vat if visible.',
  '- Provide honest 0..1 confidence scores for each extracted field (use < 0.75 if blurry, crumpled, faded, or partially cut off).',
  '- Never guess unreadable numbers: return null instead.',
].join('\n')

function isTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return error.name === 'TimeoutError' || error.name === 'AbortError'
}

export async function runReceiptScan(opts: {
  authorizationHeader: string | string[] | undefined
  body: unknown
  env: Record<string, string | undefined>
  generateReceiptJson?: (args: {
    imageBase64: string
    mimeType: ReceiptMimeType
    model: string
    apiKey: string
  }) => Promise<string | undefined>
}): Promise<ReceiptScanOk> {
  const claims = await verifyClerkBearer(opts.authorizationHeader, opts.env)
  assertReceiptScanRateLimit(claims.sub)
  assertBodySize(opts.body)

  const parsedBody = ReceiptScanBodySchema.safeParse(opts.body)
  if (!parsedBody.success) {
    console.error('[runReceiptScan] Invalid request body:', parsedBody.error.issues)
    throw new ClerkSyncHttpError(400, 'Invalid request body')
  }

  const { mimeType } = parsedBody.data
  const cleanBase64 = decodeAndValidateImage(parsedBody.data.imageBase64, mimeType)

  const geminiKey = requireEnv(opts.env, 'GEMINI_API_KEY')
  const model = opts.env.GEMINI_RECEIPT_MODEL?.trim() || DEFAULT_RECEIPT_MODEL

  let text: string | undefined
  try {
    if (opts.generateReceiptJson) {
      text = await opts.generateReceiptJson({
        imageBase64: cleanBase64,
        mimeType,
        model,
        apiKey: geminiKey,
      })
    } else {
      const ai = new GoogleGenAI({ apiKey: geminiKey })
      const response = await ai.models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              { text: RECEIPT_PROMPT },
              {
                inlineData: {
                  mimeType,
                  data: cleanBase64,
                },
              },
            ],
          },
        ],
        config: {
          abortSignal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
          responseMimeType: 'application/json',
          responseSchema,
        },
      })
      text = response.text
    }
  } catch (e) {
    if (isTimeoutError(e)) {
      console.error('[runReceiptScan] Gemini request timed out:', e)
      throw new ClerkSyncHttpError(504, 'Receipt scan timed out')
    }
    console.error('[runReceiptScan] Gemini request failed:', e)
    throw new ClerkSyncHttpError(500, 'Receipt scan failed')
  }

  if (!text) {
    throw new ClerkSyncHttpError(500, 'Receipt scan failed')
  }

  let json: unknown
  try {
    json = JSON.parse(stripCodeFence(text))
  } catch (e) {
    console.error('[runReceiptScan] Gemini returned invalid JSON:', e)
    throw new ClerkSyncHttpError(500, 'Receipt scan failed')
  }

  const normalized = normalizeReceiptExtraction(json)
  if (!normalized.isFuelReceipt) {
    throw new ClerkSyncHttpError(422, 'Not a fuel receipt')
  }

  return {
    ok: true,
    receipt: normalized.receipt,
    source: 'gemini',
  }
}
