import { GoogleGenAI, Type } from '@google/genai'
import { z } from 'zod'
import {
  ClerkSyncHttpError,
  requireEnv,
  verifyClerkBearer,
} from './verifyClerkBearer.js'

export const APP_FIELD_KEYS = [
  'date',
  'platform',
  'daily_wage',
  'tips',
  'hours',
  'km',
  'orders',
  'fuel_liters',
  'fuel_price_per_liter',
  'service_cost',
  'fixed_cost',
] as const

export type AppFieldKey = (typeof APP_FIELD_KEYS)[number]

const ImportMapBodySchema = z.object({
  headers: z.array(z.string().min(1).max(200)).min(1).max(50),
  sampleRows: z
    .array(z.record(z.string(), z.string()))
    .max(5)
    .default([]),
  appFields: z
    .array(z.enum(APP_FIELD_KEYS))
    .min(1)
    .max(APP_FIELD_KEYS.length)
    .default([...APP_FIELD_KEYS]),
})

export type ImportMapOk = {
  ok: true
  mapping: Partial<Record<AppFieldKey, string>>
  confidence: Partial<Record<AppFieldKey, number>>
  notes?: string
  source: 'gemini'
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

function coerceHeaderValue(value: unknown): string | null {
  if (value == null) return null
  if (typeof value === 'string') {
    const t = value.trim()
    if (!t || t.toLowerCase() === 'null' || t.toLowerCase() === 'none') {
      return null
    }
    return t
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}

function coerceConfidenceValue(value: unknown): number | undefined {
  if (value == null) return undefined
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value)
    if (Number.isFinite(n)) return n
  }
  return undefined
}

/**
 * Gemini structured JSON often returns null for optional fields; Zod .optional()
 * rejects null. Normalize loosely instead of failing the whole request.
 */
function normalizeGeminiPayload(json: unknown): {
  mapping: Record<string, string | null>
  confidence: Record<string, number>
  notes?: string
} {
  const root = asRecord(json)
  if (!root) {
    throw new ClerkSyncHttpError(500, 'Gemini JSON did not match expected shape')
  }

  let mappingSource = asRecord(root.mapping)

  // Some responses put field→header pairs at the top level.
  if (!mappingSource) {
    const looksLikeDirectMap = APP_FIELD_KEYS.some((k) => k in root)
    if (looksLikeDirectMap) mappingSource = root
  }

  // Or: { mapping: [ { field, header } ] }
  if (!mappingSource && Array.isArray(root.mapping)) {
    mappingSource = {}
    for (const item of root.mapping) {
      const row = asRecord(item)
      if (!row) continue
      const field = typeof row.field === 'string' ? row.field : null
      if (!field) continue
      mappingSource[field] = coerceHeaderValue(row.header ?? row.column ?? row.value)
    }
  }

  if (!mappingSource) {
    throw new ClerkSyncHttpError(500, 'Gemini JSON did not match expected shape')
  }

  const mapping: Record<string, string | null> = {}
  for (const [field, value] of Object.entries(mappingSource)) {
    if (field === 'mapping' || field === 'confidence' || field === 'notes') {
      continue
    }
    mapping[field] = coerceHeaderValue(value)
  }

  const confidence: Record<string, number> = {}
  const confidenceSource = asRecord(root.confidence)
  if (confidenceSource) {
    for (const [field, value] of Object.entries(confidenceSource)) {
      const n = coerceConfidenceValue(value)
      if (n != null) confidence[field] = n
    }
  }

  const notes =
    typeof root.notes === 'string' && root.notes.trim()
      ? root.notes.trim()
      : undefined

  return { mapping, confidence, notes }
}

function sanitizeMapping(
  raw: Record<string, string | null | undefined>,
  headers: string[],
  appFields: AppFieldKey[],
): Partial<Record<AppFieldKey, string>> {
  const allowedFields = new Set<string>(appFields)
  const headerSet = new Set(headers)
  const usedHeaders = new Set<string>()
  const mapping: Partial<Record<AppFieldKey, string>> = {}

  for (const [field, header] of Object.entries(raw)) {
    if (!allowedFields.has(field)) continue
    if (typeof header !== 'string' || !header) continue
    if (!headerSet.has(header)) continue
    if (usedHeaders.has(header)) continue
    usedHeaders.add(header)
    mapping[field as AppFieldKey] = header
  }

  return mapping
}

function sanitizeConfidence(
  raw: Record<string, number> | undefined,
  mapping: Partial<Record<AppFieldKey, string>>,
): Partial<Record<AppFieldKey, number>> {
  if (!raw) return {}
  const out: Partial<Record<AppFieldKey, number>> = {}
  for (const key of Object.keys(mapping) as AppFieldKey[]) {
    const n = raw[key]
    if (typeof n === 'number' && Number.isFinite(n)) {
      out[key] = Math.max(0, Math.min(1, n))
    }
  }
  return out
}

const responseSchema = {
  type: Type.OBJECT,
  properties: {
    mapping: {
      type: Type.OBJECT,
      description:
        'Map each app field key to an exact header string from the provided headers list, or null if unknown.',
      properties: Object.fromEntries(
        APP_FIELD_KEYS.map((key) => [
          key,
          {
            type: Type.STRING,
            nullable: true,
            description: `Header for ${key}, or null`,
          },
        ]),
      ),
      required: [...APP_FIELD_KEYS],
    },
    confidence: {
      type: Type.OBJECT,
      description:
        'Optional 0-1 confidence only for fields that were mapped (omit unknowns).',
      properties: Object.fromEntries(
        APP_FIELD_KEYS.map((key) => [key, { type: Type.NUMBER }]),
      ),
    },
    notes: {
      type: Type.STRING,
      description: 'Brief note about ambiguous columns; use empty string if none.',
    },
  },
  required: ['mapping'],
}

export async function runImportMap(opts: {
  authorizationHeader: string | string[] | undefined
  body: unknown
  env: Record<string, string | undefined>
}): Promise<ImportMapOk> {
  await verifyClerkBearer(opts.authorizationHeader, opts.env)

  const parsedBody = ImportMapBodySchema.safeParse(opts.body)
  if (!parsedBody.success) {
    throw new ClerkSyncHttpError(
      400,
      parsedBody.error.issues[0]?.message ?? 'Invalid request body',
    )
  }

  const { headers, sampleRows, appFields } = parsedBody.data
  const geminiKey = requireEnv(opts.env, 'GEMINI_API_KEY')

  const ai = new GoogleGenAI({ apiKey: geminiKey })
  const prompt = [
    'You map spreadsheet column headers to delivery work-log fields.',
    'Return JSON only. Use ONLY exact header strings from the headers list.',
    'Each header may map to at most one field. Leave unknown fields null.',
    'Fields: date, platform, daily_wage, tips, hours, km, orders, fuel_liters, fuel_price_per_liter, service_cost, fixed_cost.',
    'Headers may be Greek or English (e.g. ημερομηνία, tips, χλμ, αρ.παρ).',
    '',
    `headers: ${JSON.stringify(headers)}`,
    `appFields: ${JSON.stringify(appFields)}`,
    `sampleRows: ${JSON.stringify(sampleRows)}`,
  ].join('\n')

  let text: string | undefined
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema,
      },
    })
    text = response.text
  } catch (e) {
    console.error('[runImportMap] Gemini request failed:', e)
    throw new ClerkSyncHttpError(500, 'Import map failed')
  }

  if (!text) {
    throw new ClerkSyncHttpError(500, 'Gemini returned empty response')
  }

  let json: unknown
  try {
    json = JSON.parse(stripCodeFence(text))
  } catch {
    throw new ClerkSyncHttpError(500, 'Gemini returned invalid JSON')
  }

  const geminiParsed = normalizeGeminiPayload(json)
  const mapping = sanitizeMapping(geminiParsed.mapping, headers, appFields)
  const confidence = sanitizeConfidence(geminiParsed.confidence, mapping)

  return {
    ok: true,
    mapping,
    confidence,
    notes: geminiParsed.notes,
    source: 'gemini',
  }
}
