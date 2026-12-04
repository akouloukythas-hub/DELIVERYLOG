export type AppField =
  | 'date'
  | 'platform'
  | 'daily_wage'
  | 'tips'
  | 'hours'
  | 'km'
  | 'orders'
  | 'fuel_liters'
  | 'fuel_price_per_liter'
  | 'service_cost'
  | 'fixed_cost'

export const appFields: { key: AppField; label: string; required?: boolean }[] =
  [
    { key: 'date', label: 'Date', required: true },
    { key: 'platform', label: 'Platform' },
    { key: 'daily_wage', label: 'Daily wage' },
    { key: 'tips', label: 'Tips' },
    { key: 'hours', label: 'Hours' },
    { key: 'km', label: 'Km' },
    { key: 'orders', label: 'Orders' },
    { key: 'fuel_liters', label: 'Fuel liters' },
    { key: 'fuel_price_per_liter', label: 'Fuel €/L' },
    { key: 'service_cost', label: 'Service cost' },
    { key: 'fixed_cost', label: 'Fixed cost' },
  ]

export function normalizeHeader(s: string) {
  return s
    .normalize('NFD')
    .replaceAll(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replaceAll('ς', 'σ')
    .replaceAll(/\s+/g, '')
    .replaceAll(/[._–—/\\(){},:;-]/g, '')
    .replaceAll('[', '')
    .replaceAll(']', '')
}

export function buildHeuristicMapping(
  hs: string[],
): Partial<Record<AppField, string>> {
  const norm = new Map<string, string>()
  for (const header of hs) {
    const key = normalizeHeader(header)
    if (!norm.has(key)) norm.set(key, header)
  }

  const used = new Set<string>()
  const guess = (candidates: string[]) => {
    for (const candidate of candidates) {
      const found = norm.get(normalizeHeader(candidate))
      if (!found || used.has(found)) continue
      used.add(found)
      return found
    }
    return undefined
  }

  return {
    date: guess(['date', 'ημερομηνία', 'ημερ']),
    platform: guess(['platform', 'πλατφόρμα']),
    daily_wage: guess(['dailywage', 'ημερομίσθιο', 'ημερομισ', 'μεροκάματο']),
    tips: guess(['tips', 'tip', 'φιλοδωρήματα', 'μπουρμπουάρ']),
    hours: guess(['hours', 'ώρες']),
    km: guess(['km', 'χλμ', 'χιλιόμετρα']),
    orders: guess(['orders', 'αρ.παρ.', 'παραγγελίες']),
    fuel_liters: guess(['liters', 'λίτρα']),
    fuel_price_per_liter: guess(['fuelprice', 'τιμή']),
    service_cost: guess(['service', 'servicecost', 'κόστος service']),
    fixed_cost: guess(['fixed', 'σταθερά']),
  }
}

export function mappedFieldCount(
  mapping: Partial<Record<AppField, string>>,
): number {
  return appFields.filter((f) => !!mapping[f.key]).length
}

export function needsAiFallback(
  mapping: Partial<Record<AppField, string>>,
  headerCount: number,
): boolean {
  const mapped = mappedFieldCount(mapping)
  if (mapping.date && mapped >= headerCount) return false
  if (!mapping.date) return true
  return mapped < Math.min(headerCount, Math.ceil(appFields.length / 2))
}

/** Fill only empty slots; never overwrite an existing mapping. */
export function mergeMapping(
  current: Partial<Record<AppField, string>>,
  incoming: Partial<Record<string, string | null | undefined>>,
  validHeaders?: string[],
): Partial<Record<AppField, string>> {
  const next = { ...current }
  const used = new Set(Object.values(next).filter(Boolean) as string[])
  const allowed = validHeaders ? new Set(validHeaders) : null

  for (const field of appFields) {
    if (next[field.key]) continue
    const header = incoming[field.key]
    if (typeof header !== 'string' || !header) continue
    if (allowed && !allowed.has(header)) continue
    if (used.has(header)) continue
    next[field.key] = header
    used.add(header)
  }
  return next
}
