import Papa, { type ParseResult } from 'papaparse'
import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { useActiveWorkspaceId } from '../hooks/useActiveWorkspaceId'
import { useDbUserId } from '../hooks/useDbUserId'
import { useSupabase } from '../hooks/useSupabase'

type ParsedRow = Record<string, string>

type ImportEntry = {
  workspace_id: string
  user_id: string
  date: string
  platform: string | null
  daily_wage: number
  tips: number
  hours: number
  km: number
  orders: number
  fuel_liters: number
  fuel_price_per_liter: number
  service_cost: number
  fixed_cost: number
  raw: ParsedRow
}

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
    .replaceAll(/[._–—/\\(){},:;-]/g, '')
    .replaceAll('[', '')
    .replaceAll(']', '')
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
  const queryClient = useQueryClient()
  const { workspaceId } = useActiveWorkspaceId()
  const dbUserId = useDbUserId()

  const [file, setFile] = useState<File | null>(null)
  const [rows, setRows] = useState<ParsedRow[] | null>(null)
  const [headers, setHeaders] = useState<string[]>([])
  const [mapping, setMapping] = useState<Partial<Record<AppField, string>>>({})
  const [treatRopoAsZero, setTreatRopoAsZero] = useState(true)
  const [isImporting, setIsImporting] = useState(false)

  const validationSummary = useMemo(() => {
    if (!rows) return { ready: 0, missingDate: 0, restRows: 0 }

    let ready = 0
    let missingDate = 0
    let restRows = 0
    for (const row of rows) {
      const dateHeader = mapping.date
      const hasDate = dateHeader ? !!parseDate(row[dateHeader]) : false
      if (hasDate) ready += 1
      else missingDate += 1

      if (Object.values(row).some((v) => String(v ?? '').toLowerCase().includes('ρεπο'))) {
        restRows += 1
      }
    }

    return { ready, missingDate, restRows }
  }, [rows, mapping.date])

  const previewRows = useMemo(() => rows?.slice(0, 5) ?? [], [rows])
  const previewHeaders = useMemo(() => headers.slice(0, 6), [headers])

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
    if (!workspaceId) {
      toast.error('Workspace not ready — ολο πρώτα το Account sync')
      return
    }
    const userId = dbUserId.data
    if (!userId) {
      toast.error('User not synced yet — ολο πρώτα το Account sync')
      return
    }
    const dateHeader = mapping.date
    if (!dateHeader) {
      toast.error('Map the Date column before importing')
      return
    }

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

      const cleaned = mapped.filter((row): row is ImportEntry => row !== null)
      const batches = chunk(cleaned, 100)

      if (cleaned.length === 0) throw new Error('No valid rows after validation')

      let done = 0
      for (const batch of batches) {
        const { error } = await supabase.from('work_entries').insert(batch)
        if (error) throw new Error(error.message)
        done += batch.length
        toast.message(`Imported ${done}/${cleaned.length}`)
      }

      await queryClient.invalidateQueries({ queryKey: ['work_entries'] })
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
      <header className="app-card p-5">
        <div className="text-xs font-medium uppercase tracking-[0.22em] text-[var(--brand)]">Guided import</div>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Import</h1>
        <p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--muted)]">
          Bring your Excel export into WorkTrack with auto-mapping, validation, and a readable preview before anything is saved.
        </p>
      </header>

      <div className="grid gap-3 sm:grid-cols-3">
        {['1 Upload CSV', '2 Map fields', '3 Validate & import'].map((step, index) => (
          <div key={step} className={`rounded-2xl p-3 text-sm ring-1 ${index === 0 || rows ? 'bg-white/8 text-[var(--fg)] ring-white/15' : 'bg-white/[0.03] text-[var(--muted2)] ring-white/10'}`}>
            {step}
          </div>
        ))}
      </div>

      <div className="app-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-sm font-medium">1) Upload CSV</div>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Export your Excel to CSV (UTF-8), then import it here.
            </p>
          </div>
          <a
            href="data:text/csv;charset=utf-8,date,platform,daily_wage,tips,hours,km,orders,fuel_liters,fuel_price_per_liter,service_cost,fixed_cost%0A2026-05-08,Wolt,45,8,6,82,18,4.6,1.85,0,5"
            download="worktrack-template.csv"
            className="btn-secondary px-3 py-2 text-sm text-[var(--muted)] hover:bg-white/10 hover:text-[var(--fg)]"
          >
            Download template
          </a>
        </div>
        <label className="mt-5 grid cursor-pointer place-items-center rounded-2xl border border-dashed border-white/15 bg-white/[0.03] p-8 text-center transition hover:border-[var(--brand)] hover:bg-white/[0.05]">
          <input
            type="file"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="sr-only"
            accept=".csv"
          />
          <div className="text-4xl">⬆️</div>
          <div className="mt-3 font-medium">{file ? file.name : 'Choose a CSV file'}</div>
          <div className="mt-1 text-sm text-[var(--muted)]">Click here to select your export file.</div>
        </label>
        <button
          onClick={parse}
          disabled={!file}
          className="btn-primary mt-4 px-4 py-2 text-sm font-medium disabled:opacity-60"
        >
          Parse CSV
        </button>
      </div>

      {rows ? (
        <div className="app-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium">2) Map fields</div>
              <div className="mt-1 text-sm text-[var(--muted)]">
                Parsed <span className="text-[var(--fg)]">{rows.length}</span> rows. Auto-mapped fields are ready to review.
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm text-[var(--muted)]">
              <input
                type="checkbox"
                checked={treatRopoAsZero}
                onChange={(e) => setTreatRopoAsZero(e.target.checked)}
              />
              <span>Treat “ΡΕΠΟ” rows as zero entries</span>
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
                  className="rounded-xl bg-black/10 px-3 py-2 text-sm text-[var(--fg)] ring-1 ring-[var(--border)]"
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

          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl bg-emerald-500/10 p-3 ring-1 ring-emerald-500/20">
              <div className="text-2xl font-semibold text-emerald-200">{validationSummary.ready}</div>
              <div className="text-xs text-emerald-100/70">rows ready</div>
            </div>
            <div className="rounded-2xl bg-red-500/10 p-3 ring-1 ring-red-500/20">
              <div className="text-2xl font-semibold text-red-200">{validationSummary.missingDate}</div>
              <div className="text-xs text-red-100/70">missing/invalid date</div>
            </div>
            <div className="rounded-2xl bg-sky-500/10 p-3 ring-1 ring-sky-500/20">
              <div className="text-2xl font-semibold text-sky-200">{validationSummary.restRows}</div>
              <div className="text-xs text-sky-100/70">ΡΕΠΟ rows detected</div>
            </div>
          </div>

          <div className="mt-5 overflow-hidden rounded-2xl bg-white/[0.03] ring-1 ring-white/10">
            <div className="border-b border-[var(--border)] px-4 py-3 text-sm font-medium">Preview (first 5 rows)</div>
            <div className="overflow-auto">
              <table className="w-full min-w-[720px] text-left text-xs">
                <thead className="text-[var(--muted)]">
                  <tr>
                    {previewHeaders.map((h) => (
                      <th key={h} className="border-b border-[var(--border)] px-4 py-2 font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map((row, index) => (
                    <tr key={index} className="text-[var(--muted)]">
                      {previewHeaders.map((h) => (
                        <td key={h} className="border-b border-[var(--border)] px-4 py-2 text-[var(--fg)]">
                          {String(row[h] ?? '—')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-[var(--muted2)]">
              Required: Date. Others default to 0 if unmapped. Invalid dates are skipped.
            </div>
            <div className="flex gap-2">
              <Link to="/work-log" className="btn-secondary px-4 py-2 text-sm text-[var(--muted)] hover:bg-white/10 hover:text-[var(--fg)]">
                View log
              </Link>
              <button
                onClick={runImport}
                disabled={!canImport || isImporting}
                className="btn-primary px-4 py-2 text-sm font-medium disabled:opacity-60"
              >
                {isImporting ? 'Importing…' : 'Import rows'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  )
}

