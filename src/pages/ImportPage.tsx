import Papa, { type ParseResult } from 'papaparse'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useActiveWorkspaceId } from '../hooks/useActiveWorkspaceId'
import { useDbUserId } from '../hooks/useDbUserId'
import { useSupabase } from '../hooks/useSupabase'

type ParsedRow = Record<string, string>

type AppField =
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

const appFields: { key: AppField; label: string; required?: boolean }[] = [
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

function normalizeHeader(s: string) {
  return s
    .toLowerCase()
    .replaceAll(/\s+/g, '')
    .replaceAll(/[._\-–—/\\(){}\[\],:;]/g, '')
}

function parseNumber(input: unknown) {
  if (input == null) return 0
  const s = String(input).trim()
  if (!s) return 0
  const normalized = s.replaceAll('.', '').replaceAll(',', '.')
  const n = Number(normalized)
  return Number.isFinite(n) ? n : 0
}

function parseDate(input: unknown) {
  const s = String(input ?? '').trim()
  if (!s) return null

  // Accept YYYY-MM-DD (preferred)
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s

  // Accept DD/MM/YYYY
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (m) {
    const dd = String(m[1]).padStart(2, '0')
    const mm = String(m[2]).padStart(2, '0')
    const yyyy = m[3]
    return `${yyyy}-${mm}-${dd}`
  }

  // Fallback: Date.parse
  const t = Date.parse(s)
  if (!Number.isFinite(t)) return null
  const d = new Date(t)
  const yyyy = d.getFullYear()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

function chunk<T>(arr: T[], size: number) {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

export function ImportPage() {
  const supabase = useSupabase()
  const { workspaceId } = useActiveWorkspaceId()
  const dbUserId = useDbUserId()

  const [file, setFile] = useState<File | null>(null)
  const [rows, setRows] = useState<ParsedRow[] | null>(null)
  const [headers, setHeaders] = useState<string[]>([])
  const [mapping, setMapping] = useState<Partial<Record<AppField, string>>>({})
  const [treatRopoAsZero, setTreatRopoAsZero] = useState(true)
  const [isImporting, setIsImporting] = useState(false)

  const canImport = useMemo(() => {
    return (
      !!rows &&
      rows.length > 0 &&
      !!workspaceId &&
      !!dbUserId.data &&
      !!mapping.date
    )
  }, [rows, workspaceId, dbUserId.data, mapping.date])

  function autoMap(hs: string[]) {
    const norm = new Map(hs.map((h) => [normalizeHeader(h), h] as const))
    const guess = (candidates: string[]) => {
      for (const c of candidates) {
        const found = norm.get(normalizeHeader(c))
        if (found) return found
      }
      return undefined
    }

    setMapping((m) => ({
      ...m,
      date:
        m.date ??
        guess(['date', 'ημερομηνια', 'ημερ', 'ημερομηνία', 'ημερομηνια']),
      platform: m.platform ?? guess(['platform', 'πλατφορμα', 'πλατφόρμα']),
      daily_wage:
        m.daily_wage ??
        guess(['dailywage', 'ημερομισθιο', 'ημερομίσθιο', 'ημερομισ']),
      tips: m.tips ?? guess(['tips', 'tip']),
      hours: m.hours ?? guess(['hours', 'ωρες', 'ώρες']),
      km: m.km ?? guess(['km', 'χλμ', 'χιλιομετρα', 'χιλιόμετρα']),
      orders: m.orders ?? guess(['orders', 'αρπαρ', 'αρπαρ.', 'παραγγελιες']),
      fuel_liters: m.fuel_liters ?? guess(['liters', 'λιτρα', 'λίτρα']),
      fuel_price_per_liter:
        m.fuel_price_per_liter ?? guess(['fuelprice', 'τιμη', 'τιμή']),
      service_cost:
        m.service_cost ?? guess(['service', 'servicecost', 'κοστοςservice']),
      fixed_cost: m.fixed_cost ?? guess(['fixed', 'σταθερα', 'σταθερά']),
    }))
  }

  async function parse() {
    if (!file) return

    if (!file.name.toLowerCase().endsWith('.csv')) {
      toast.error('For now: please export as CSV (UTF-8) and import the .csv.')
      return
    }

    setRows(null)
    setHeaders([])
    setMapping({})

    Papa.parse<ParsedRow>(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h: string) => h.trim(),
      complete: (result: ParseResult<ParsedRow>) => {
        const hs = (result.meta.fields ?? []).filter(Boolean)
        const data = (result.data ?? []).filter((r) =>
          Object.values(r).some((v) => String(v ?? '').trim() !== ''),
        )

        setHeaders(hs)
        setRows(data)
        autoMap(hs)
        toast.success(`Parsed ${data.length} rows`)
      },
      error: (err: Error) => {
        toast.error(err.message)
      },
    })
  }

  async function runImport() {
    if (!rows || rows.length === 0) return
    if (!workspaceId) return
    const userId = dbUserId.data
    if (!userId) return
    const dateHeader = mapping.date
    if (!dateHeader) return

    setIsImporting(true)
    try {
      const mapped = rows.map((r) => {
        const rest =
          treatRopoAsZero &&
          Object.values(r).some((v) =>
            String(v ?? '').toLowerCase().includes('ρεπο'),
          )

        const get = (k: AppField) => {
          const h = mapping[k]
          return h ? r[h] : ''
        }

        const date = parseDate(get('date'))
        if (!date) return null

        return {
          workspace_id: workspaceId,
          user_id: userId,
          date,
          platform: String(get('platform') || '').trim() || null,
          daily_wage: rest ? 0 : parseNumber(get('daily_wage')),
          tips: rest ? 0 : parseNumber(get('tips')),
          hours: rest ? 0 : parseNumber(get('hours')),
          km: rest ? 0 : parseNumber(get('km')),
          orders: rest ? 0 : Math.trunc(parseNumber(get('orders'))),
          fuel_liters: rest ? 0 : parseNumber(get('fuel_liters')),
          fuel_price_per_liter: rest ? 0 : parseNumber(get('fuel_price_per_liter')),
          service_cost: rest ? 0 : parseNumber(get('service_cost')),
          fixed_cost: rest ? 0 : parseNumber(get('fixed_cost')),
          raw: r,
        }
      })

      const cleaned = mapped.filter(Boolean) as any[]
      const batches = chunk(cleaned, 100)

      if (cleaned.length === 0) throw new Error('No valid rows after validation')

      let done = 0
      for (const batch of batches) {
        const { error } = await supabase.from('work_entries').insert(batch)
        if (error) throw new Error(error.message)
        done += batch.length
        toast.message(`Imported ${done}/${cleaned.length}`)
      }

      toast.success(`Import complete: ${cleaned.length} rows`)
      setRows(null)
      setHeaders([])
      setMapping({})
      setFile(null)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Import failed')
    } finally {
      setIsImporting(false)
    }
  }

  return (
    <section className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Import</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">
          CSV migrator with header mapping and batch inserts.
        </p>
      </header>

      <div className="rounded-xl bg-[var(--card)] p-4 ring-1 ring-[var(--border)]">
        <div className="text-sm font-medium">1) Upload CSV</div>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Export your Excel to CSV (UTF-8), then import it here.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input
            type="file"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="block w-full text-sm text-[var(--muted)] file:mr-3 file:rounded-lg file:border-0 file:bg-white/5 file:px-3 file:py-2 file:text-sm file:text-[var(--fg)] hover:file:bg-white/10"
            accept=".csv"
          />
          <button
            onClick={parse}
            disabled={!file}
            className="rounded-lg bg-white/5 px-3 py-2 text-sm ring-1 ring-[var(--border)] hover:bg-white/10 disabled:opacity-60"
          >
            Parse
          </button>
        </div>
      </div>

      {rows ? (
        <div className="rounded-xl bg-[var(--card)] p-4 ring-1 ring-[var(--border)]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium">2) Map fields</div>
              <div className="mt-1 text-sm text-[var(--muted)]">
                Parsed <span className="text-[var(--fg)]">{rows.length}</span> rows.
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm text-[var(--muted)]">
              <input
                type="checkbox"
                checked={treatRopoAsZero}
                onChange={(e) => setTreatRopoAsZero(e.target.checked)}
              />
              Treat “ΡΕΠΟ” rows as zero entries
            </label>
          </div>

          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {appFields.map((f) => (
              <label key={f.key} className="grid gap-1 text-xs text-[var(--muted)]">
                <span>
                  {f.label}{' '}
                  {f.required ? (
                    <span className="text-[var(--brand)]">*</span>
                  ) : null}
                </span>
                <select
                  value={mapping[f.key] ?? ''}
                  onChange={(e) =>
                    setMapping((m) => ({
                      ...m,
                      [f.key]: e.target.value || undefined,
                    }))
                  }
                  className="rounded-lg bg-transparent px-3 py-2 text-sm text-[var(--fg)] ring-1 ring-[var(--border)]"
                >
                  <option value="">(not mapped)</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>

          <div className="mt-4 flex items-center justify-between gap-3">
            <div className="text-xs text-[var(--muted2)]">
              Required: Date. Others default to 0 if unmapped.
            </div>
            <button
              onClick={runImport}
              disabled={!canImport || isImporting}
              className="rounded-lg bg-white/10 px-3 py-2 text-sm font-medium ring-1 ring-[var(--border)] hover:bg-white/20 disabled:opacity-60"
            >
              {isImporting ? 'Importing…' : 'Import'}
            </button>
          </div>

          <div className="mt-4 rounded-lg bg-white/5 p-3 text-xs text-[var(--muted)]">
            Preview (first row):{' '}
            <span className="text-[var(--fg)]">
              {JSON.stringify(rows[0] ?? {}, null, 0)}
            </span>
          </div>
        </div>
      ) : null}
    </section>
  )
}

