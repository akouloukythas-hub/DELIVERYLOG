import { useAuth } from '@clerk/clerk-react'
import { useQueryClient } from '@tanstack/react-query'
import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { UploadSimple } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { Numeric } from '../components/Numeric'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select'
import { useActiveWorkspaceId } from '../hooks/useActiveWorkspaceId'
import { useDbUserId } from '../hooks/useDbUserId'
import { useSupabase } from '../hooks/useSupabase'
import {
  appFields,
  buildHeuristicMapping,
  mergeMapping,
  needsAiFallback,
  type AppField,
} from '../lib/importFields'
import {
  parseImportFile,
  type ParsedRow,
} from '../lib/importParse'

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

type MapStatus = 'idle' | 'rules' | 'ai' | 'ai-failed'

function parseNumber(input: unknown) {
  if (input == null) return 0
  const raw = String(input)
    .replaceAll(/[\s\u00A0\u200B-\u200D\uFEFF]/g, '')
    .replaceAll(/[€$]/g, '')
  if (!raw) return 0

  const signed = raw.startsWith('-') ? '-' : ''
  const body = signed ? raw.slice(1) : raw
  const hasDot = body.includes('.')
  const hasComma = body.includes(',')

  let normalized = body
  if (hasDot && hasComma) {
    const decimalIsComma = body.lastIndexOf(',') > body.lastIndexOf('.')
    normalized = decimalIsComma
      ? body.replaceAll('.', '').replace(',', '.')
      : body.replaceAll(',', '')
  } else if (hasComma) {
    normalized =
      body.split(',').length - 1 > 1
        ? body.replaceAll(',', '')
        : body.replace(',', '.')
  } else if (hasDot && body.split('.').length - 1 > 1) {
    normalized = body.replaceAll('.', '')
  }

  const n = Number(`${signed}${normalized}`)
  if (!Number.isFinite(n)) return 0
  return Math.round(n * 1000) / 1000
}

type DateOrder = 'DMY' | 'MDY'

function pad2(n: number) {
  return String(n).padStart(2, '0')
}

function expandYear(year: string): number {
  const n = Number(year)
  if (year.length === 2) return 2000 + n
  return n
}

function toIsoDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1) return null
  const dt = new Date(Date.UTC(year, month - 1, day))
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null
  }
  return `${year}-${pad2(month)}-${pad2(day)}`
}

function datePart(raw: unknown): string {
  return String(raw ?? '').trim().split(/[T\s]/)[0] ?? ''
}

function isRestRow(row: ParsedRow): boolean {
  return Object.values(row).some((value) =>
    String(value ?? '')
      .normalize('NFD')
      .replaceAll(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .includes('ρεπο'),
  )
}

function detectDateOrder(rawDates: string[]): DateOrder {
  let dmy = 0
  let mdy = 0
  for (const raw of rawDates) {
    const match = datePart(raw).match(
      /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/,
    )
    if (!match) continue
    const a = Number(match[1])
    const b = Number(match[2])
    if (a > 12 && b <= 12) dmy += 1
    else if (b > 12 && a <= 12) mdy += 1
  }
  return mdy > dmy ? 'MDY' : 'DMY'
}

function parseFlexibleDate(raw: string, order: DateOrder): string | null {
  const s = datePart(raw)
  if (!s) return null

  const iso = s.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/)
  if (iso) return toIsoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]))

  const parts = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/)
  if (!parts) return null

  let day = Number(order === 'DMY' ? parts[1] : parts[2])
  let month = Number(order === 'DMY' ? parts[2] : parts[1])
  const yearPart = parts[3]
  if (!yearPart) return null
  const year = expandYear(yearPart)

  if (month > 12 && day <= 12) {
    const swapped = month
    month = day
    day = swapped
  }

  return toIsoDate(year, month, day)
}

function chunk<T>(arr: T[], size: number) {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

function shiftKey(date: string, platform: string | null) {
  return `${date}::${(platform ?? '').trim()}`
}

const compareFields: { key: keyof ExistingShift; label: string }[] = [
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

type ExistingShift = {
  date: string
  platform: string | null
  daily_wage: number | string
  tips: number | string
  hours: number | string
  km: number | string
  orders: number | string
  fuel_liters: number | string
  fuel_price_per_liter: number | string
  service_cost: number | string
  fixed_cost: number | string
}

type FieldChange = { label: string; oldValue: number; newValue: number }

type UpdatedImportRow = { entry: ImportEntry; changes: FieldChange[] }

type ImportPlan = {
  newRows: ImportEntry[]
  updatedRows: UpdatedImportRow[]
  unchangedCount: number
}

function sameAmount(existing: unknown, next: number) {
  const current = Number(existing ?? 0)
  const safe = Number.isFinite(current) ? current : 0
  return Math.round(safe * 1000) / 1000 === Math.round(next * 1000) / 1000
}

function formatAmount(n: number) {
  return String(Math.round(n * 1000) / 1000)
}

function dedupeImportEntries(entries: ImportEntry[]): ImportEntry[] {
  const byKey = new Map<string, ImportEntry>()
  for (const entry of entries) {
    byKey.set(shiftKey(entry.date, entry.platform), entry)
  }
  return [...byKey.values()]
}

function classifyAgainstExisting(
  entries: ImportEntry[],
  existing: ExistingShift[],
): ImportPlan {
  const existingByKey = new Map<string, ExistingShift>()
  for (const row of existing) {
    existingByKey.set(shiftKey(row.date, row.platform), row)
  }

  const newRows: ImportEntry[] = []
  const updatedRows: UpdatedImportRow[] = []
  let unchangedCount = 0

  for (const entry of entries) {
    const previous = existingByKey.get(shiftKey(entry.date, entry.platform))
    if (!previous) {
      newRows.push(entry)
      continue
    }

    const changes = compareFields.flatMap(({ key, label }) => {
      const current = Number(previous[key] ?? 0)
      const oldValue = Number.isFinite(current) ? current : 0
      const parsedNext = Number(entry[key] ?? 0)
      const newValue = Number.isFinite(parsedNext) ? parsedNext : 0
      if (sameAmount(oldValue, newValue)) return []
      return [{ label, oldValue, newValue }]
    })

    if (changes.length === 0) unchangedCount += 1
    else updatedRows.push({ entry, changes })
  }

  return { newRows, updatedRows, unchangedCount }
}

export function ImportPage({ embedded = false }: { embedded?: boolean } = {}) {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  const { getToken } = useAuth()
  const { workspaceId } = useActiveWorkspaceId()
  const dbUserId = useDbUserId()

  const [file, setFile] = useState<File | null>(null)
  const [rows, setRows] = useState<ParsedRow[] | null>(null)
  const [headers, setHeaders] = useState<string[]>([])
  const [mapping, setMapping] = useState<Partial<Record<AppField, string>>>({})
  const [treatRopoAsZero, setTreatRopoAsZero] = useState(true)
  const [isImporting, setIsImporting] = useState(false)
  const [isParsing, setIsParsing] = useState(false)
  const [isAiMapping, setIsAiMapping] = useState(false)
  const [mapStatus, setMapStatus] = useState<MapStatus>('idle')
  const [importPlan, setImportPlan] = useState<ImportPlan | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const detectedOrder = useMemo(() => {
    if (!rows || !mapping.date) return 'DMY' as DateOrder
    return detectDateOrder(rows.map((row) => String(row[mapping.date!] ?? '')))
  }, [rows, mapping.date])

  const validationSummary = useMemo(() => {
    if (!rows) return { ready: 0, missingDate: 0, restRows: 0 }

    let ready = 0
    let missingDate = 0
    let restRows = 0
    for (const row of rows) {
      const dateHeader = mapping.date
      const hasDate = dateHeader
        ? !!parseFlexibleDate(row[dateHeader] ?? '', detectedOrder)
        : false
      if (hasDate) ready += 1
      else missingDate += 1

      if (isRestRow(row)) restRows += 1
    }

    return { ready, missingDate, restRows }
  }, [rows, mapping.date, detectedOrder])

  const previewRows = useMemo(() => rows?.slice(0, 5) ?? [], [rows])
  const previewHeaders = useMemo(() => headers.slice(0, 6), [headers])

  const canImport = useMemo(() => {
    return (
      !!rows &&
      rows.length > 0 &&
      !!workspaceId &&
      !!dbUserId.data &&
      !!mapping.date &&
      validationSummary.ready > 0
    )
  }, [rows, workspaceId, dbUserId.data, mapping.date, validationSummary.ready])

  async function requestAiMapping(
    hs: string[],
    sampleRows: ParsedRow[],
    current: Partial<Record<AppField, string>>,
  ): Promise<Partial<Record<AppField, string>>> {
    const token = await getToken()
    if (!token) throw new Error('Missing session token')

    const resp = await fetch('/api/import-map', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        headers: hs.slice(0, 50),
        sampleRows: sampleRows.slice(0, 5),
        appFields: appFields.map((f) => f.key),
      }),
    })

    const body = (await resp.json().catch(() => null)) as
      | { error?: string; mapping?: Partial<Record<string, string | null>> }
      | null

    if (!resp.ok) {
      throw new Error(body?.error ?? `AI mapping failed (${resp.status})`)
    }

    return mergeMapping(current, body?.mapping ?? {}, hs)
  }

  async function runAiMap(opts?: { force?: boolean }) {
    if (!rows || headers.length === 0) return
    setIsAiMapping(true)
    try {
      const next = await requestAiMapping(headers, rows, mapping)
      setMapping(next)
      setMapStatus('ai')
      toast.success(
        opts?.force
          ? 'AI mapping applied to empty fields — review before import'
          : 'Mapped with AI — review before import',
      )
    } catch (e) {
      setMapStatus((s) => (s === 'ai' ? s : 'ai-failed'))
      toast.error(e instanceof Error ? e.message : 'AI mapping failed')
    } finally {
      setIsAiMapping(false)
    }
  }

  async function parse() {
    if (!file) return

    setIsParsing(true)
    setRows(null)
    setHeaders([])
    setMapping({})
    setMapStatus('idle')
    setImportPlan(null)

    try {
      const parsed = await parseImportFile(file)
      const heuristic = buildHeuristicMapping(parsed.headers)
      let nextMapping = heuristic
      let status: MapStatus = 'rules'

      if (needsAiFallback(heuristic, parsed.headers.length)) {
        try {
          nextMapping = await requestAiMapping(
            parsed.headers,
            parsed.rows,
            heuristic,
          )
          status = 'ai'
          toast.success(
            `Parsed ${parsed.rows.length} rows · Mapped with AI — review before import`,
          )
        } catch (e) {
          status = 'ai-failed'
          toast.success(`Parsed ${parsed.rows.length} rows`)
          toast.error(
            e instanceof Error
              ? `AI mapping skipped: ${e.message}`
              : 'AI mapping skipped',
          )
        }
      } else {
        toast.success(`Parsed ${parsed.rows.length} rows · Mapped with rules`)
      }

      setHeaders(parsed.headers)
      setRows(parsed.rows)
      setMapping(nextMapping)
      setMapStatus(status)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Parse failed')
    } finally {
      setIsParsing(false)
    }
  }

  async function runImport() {
    if (!rows || rows.length === 0) return
    if (!workspaceId) {
      toast.error('Workspace not ready — ολοκλήρωσε πρώτα το Account sync')
      return
    }
    const userId = dbUserId.data
    if (!userId) {
      toast.error('User not synced yet — ολοκλήρωσε πρώτα το Account sync')
      return
    }
    const dateHeader = mapping.date
    if (!dateHeader) {
      toast.error('Map the Date column before importing')
      return
    }

    setIsImporting(true)
    let done = 0
    try {
      const mapped = rows.map((r) => {
        const rest = treatRopoAsZero && isRestRow(r)

        const get = (k: AppField) => {
          const h = mapping[k]
          return h ? r[h] : ''
        }

        const date = parseFlexibleDate(String(get('date') ?? ''), detectedOrder)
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
          fuel_price_per_liter: rest
            ? 0
            : parseNumber(get('fuel_price_per_liter')),
          service_cost: rest ? 0 : parseNumber(get('service_cost')),
          fixed_cost: rest ? 0 : parseNumber(get('fixed_cost')),
          raw: r,
        }
      })

      const validRows = mapped.filter((row): row is ImportEntry => row !== null)
      const cleaned = dedupeImportEntries(validRows)
      const mergedDuplicates = validRows.length - cleaned.length
      if (mergedDuplicates > 0) {
        toast.message(
          `Merged ${mergedDuplicates} duplicate row${mergedDuplicates === 1 ? '' : 's'} in this file`,
        )
      }

      if (cleaned.length === 0) throw new Error('No valid rows after validation')

      const uniqueDates = [...new Set(cleaned.map((row) => row.date))]
      const existing: ExistingShift[] = []
      for (const dateBatch of chunk(uniqueDates, 100)) {
        const { data, error } = await supabase
          .from('work_entries')
          .select(
            'date,platform,daily_wage,tips,hours,km,orders,fuel_liters,fuel_price_per_liter,service_cost,fixed_cost',
          )
          .eq('workspace_id', workspaceId)
          .eq('user_id', userId)
          .in('date', dateBatch)
        if (error) throw new Error(error.message)
        existing.push(...((data ?? []) as ExistingShift[]))
      }

      const plan = classifyAgainstExisting(cleaned, existing)
      if (plan.updatedRows.length > 0) {
        setImportPlan(plan)
        return
      }
      if (plan.newRows.length === 0) {
        toast.success('All rows are already up to date')
        return
      }

      done = await writeImportRows(plan.newRows, 'insert')
    } catch (e) {
      if (typeof e === 'object' && e && 'saved' in e && typeof e.saved === 'number') {
        done = e.saved
      }
      toast.error(e instanceof Error ? e.message : 'Import failed')
    } finally {
      if (done > 0) {
        await queryClient.invalidateQueries({ queryKey: ['work_entries'] })
      }
      setIsImporting(false)
    }
  }

  function resetImportForm() {
    setRows(null)
    setHeaders([])
    setMapping({})
    setFile(null)
    setMapStatus('idle')
    setImportPlan(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  async function writeImportRows(
    entries: ImportEntry[],
    mode: 'insert' | 'upsert',
  ) {
    let done = 0
    for (const batch of chunk(entries, 100)) {
      const query =
        mode === 'insert'
          ? supabase.from('work_entries').insert(batch)
          : supabase.from('work_entries').upsert(batch, {
              onConflict: 'workspace_id,user_id,date,platform',
              ignoreDuplicates: false,
            })
      const { error } = await query
      if (error) {
        const failed = new Error(error.message) as Error & { saved?: number }
        failed.saved = done
        throw failed
      }
      done += batch.length
      toast.message(`Saved ${done}/${entries.length}`)
    }
    toast.success(`Import complete: ${entries.length} rows`)
    resetImportForm()
    return done
  }

  async function confirmImport(mode: 'new-only' | 'upsert') {
    if (!importPlan) return
    const entries =
      mode === 'new-only'
        ? importPlan.newRows
        : [
            ...importPlan.newRows,
            ...importPlan.updatedRows.map((row) => row.entry),
          ]

    if (entries.length === 0) {
      toast.success('All rows are already up to date')
      setImportPlan(null)
      return
    }

    setIsImporting(true)
    let done = 0
    try {
      done = await writeImportRows(entries, mode === 'new-only' ? 'insert' : 'upsert')
    } catch (e) {
      if (typeof e === 'object' && e && 'saved' in e && typeof e.saved === 'number') {
        done = e.saved
      }
      toast.error(e instanceof Error ? e.message : 'Import failed')
    } finally {
      if (done > 0) {
        await queryClient.invalidateQueries({ queryKey: ['work_entries'] })
      }
      setIsImporting(false)
    }
  }

  const mapStatusLabel =
    mapStatus === 'ai'
      ? 'Mapped with AI — review before import'
      : mapStatus === 'ai-failed'
        ? 'Rules only (AI unavailable) — map fields manually if needed'
        : mapStatus === 'rules'
          ? 'Mapped with rules'
          : null

  return (
    <section className="space-y-6">
      {embedded ? null : (
        <header className="app-card p-5">
          <div className="text-xs font-medium uppercase tracking-[0.22em] text-[var(--brand)]">
            Guided import
          </div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">Import</h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--muted)]">
            Bring CSV or Excel into WorkTrack with rule + AI mapping, validation,
            and a readable preview before anything is saved.
          </p>
        </header>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        {['1 Upload file', '2 Map fields', '3 Validate & import'].map(
          (step, index) => (
            <div
              key={step}
              className={`rounded-2xl p-3 text-sm shadow-[var(--shadow)] ${
                index === 0 || rows
                  ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
              }`}
            >
              {step}
            </div>
          ),
        )}
      </div>

      <div className="app-card corner-shell p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-sm font-medium">1) Upload CSV or Excel</div>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Accepts <code>.csv</code>, <code>.xlsx</code>, <code>.xls</code>.
              Excel serial dates are normalized to YYYY-MM-DD.
            </p>
          </div>
          <a
            href="data:text/csv;charset=utf-8,date,platform,daily_wage,tips,hours,km,orders,fuel_liters,fuel_price_per_liter,service_cost,fixed_cost%0A2026-05-08,Wolt,45,8,6,82,18,4.6,1.85,0,5"
            download="worktrack-template.csv"
            className="btn-secondary px-3 py-2 text-sm text-[var(--muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            Download template
          </a>
        </div>
        <label className="mt-5 grid cursor-pointer place-items-center rounded-2xl border border-dashed border-[var(--border-default)] bg-[var(--bg-subtle)] p-8 text-center transition hover:border-[var(--accent-primary)] hover:bg-[var(--bg-surface)]">
          <input
            ref={fileInputRef}
            type="file"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null)
              e.currentTarget.value = ''
            }}
            className="sr-only"
            accept=".csv,.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
          />
          <UploadSimple weight="regular" size={36} className="text-[var(--brand)]" aria-hidden />
          <div className="mt-3 font-medium">
            {file ? file.name : 'Choose a CSV or Excel file'}
          </div>
          <div className="mt-1 text-sm text-[var(--muted)]">
            Click here to select your export file.
          </div>
        </label>
        <button
          onClick={() => void parse()}
          disabled={!file || isParsing || isAiMapping}
          className="btn-primary mt-4 px-4 py-2 text-sm font-medium disabled:opacity-60"
        >
          {isParsing ? 'Parsing…' : 'Parse file'}
        </button>
      </div>

      {rows ? (
        <div className="app-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium">2) Map fields</div>
              <div className="mt-1 text-sm text-[var(--muted)]">
                Parsed <Numeric className="text-[var(--fg)]">{rows.length}</Numeric>{' '}
                rows.
                {mapStatusLabel ? (
                  <>
                    {' '}
                    <span className="text-[var(--fg)]">{mapStatusLabel}</span>
                  </>
                ) : null}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm text-[var(--muted)]">
                <input
                  type="checkbox"
                  checked={treatRopoAsZero}
                  onChange={(e) => setTreatRopoAsZero(e.target.checked)}
                />
                <span>Treat “ΡΕΠΟ” rows as zero entries</span>
              </label>
              <button
                type="button"
                onClick={() => void runAiMap({ force: true })}
                disabled={isAiMapping || isParsing || isImporting}
                className="btn-secondary px-3 py-2 text-sm text-[var(--muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:opacity-60"
              >
                {isAiMapping ? 'Mapping with AI…' : 'Map with AI'}
              </button>
            </div>
          </div>

          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {appFields.map((f) => (
              <label
                key={f.key}
                className="grid gap-1 text-xs text-[var(--muted)]"
              >
                <span>
                  {f.label}{' '}
                  {f.required ? (
                    <span className="text-[var(--brand)]">*</span>
                  ) : null}
                </span>
                <Select
                  value={mapping[f.key] ?? '__not_mapped__'}
                  onValueChange={(value) =>
                    setMapping((m) => ({
                      ...m,
                      [f.key]: value === '__not_mapped__' ? undefined : value,
                    }))
                  }
                >
                  <SelectTrigger aria-label={`Map ${f.label}`}>
                    <SelectValue placeholder="(not mapped)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__not_mapped__">(not mapped)</SelectItem>
                    {headers.filter(Boolean).map((h) => (
                      <SelectItem key={h} value={h}>
                        {h}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            ))}
          </div>

          <div className="mt-5 text-xs text-[var(--muted)]">
            Detected date format:{' '}
            {detectedOrder === 'MDY' ? 'MM/DD/YYYY' : 'DD/MM/YYYY'}
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl bg-emerald-500/10 p-3 ring-1 ring-emerald-500/20">
              <div className="text-2xl font-semibold text-emerald-200 tabular-nums">
                {validationSummary.ready}
              </div>
              <div className="text-xs text-emerald-100/70">rows ready</div>
            </div>
            <div className="rounded-2xl bg-red-500/10 p-3 ring-1 ring-red-500/20">
              <div className="text-2xl font-semibold text-red-200 tabular-nums">
                {validationSummary.missingDate}
              </div>
              <div className="text-xs text-red-100/70">missing/invalid date</div>
            </div>
            <div className="rounded-2xl bg-sky-500/10 p-3 ring-1 ring-sky-500/20">
              <div className="text-2xl font-semibold text-sky-200 tabular-nums">
                {validationSummary.restRows}
              </div>
              <div className="text-xs text-sky-100/70">ΡΕΠΟ rows detected</div>
            </div>
          </div>

          <div className="mt-5 overflow-hidden rounded-2xl bg-[var(--bg-subtle)] shadow-[var(--shadow)]">
            <div className="border-b border-[var(--border)] px-4 py-3 text-sm font-medium">
              Preview (first 5 rows)
            </div>
            <div className="overflow-auto">
              <table className="w-full min-w-[720px] text-left text-xs tabular-nums">
                <thead className="text-[var(--muted)]">
                  <tr>
                    {previewHeaders.map((h) => (
                      <th
                        key={h}
                        className="border-b border-[var(--border)] px-4 py-2 font-medium"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map((row, index) => (
                    <tr key={index} className="text-[var(--muted)]">
                      {previewHeaders.map((h) => (
                        <td
                          key={h}
                          className="border-b border-[var(--border)] px-4 py-2 text-[var(--fg)]"
                        >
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
              Required: Date. Others default to 0 if unmapped. Invalid dates are
              skipped. AI only fills empty fields.
            </div>
            <div className="flex gap-2">
              <Link
                to="/work-log"
                className="btn-secondary px-4 py-2 text-sm text-[var(--muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              >
                View log
              </Link>
              <button
                onClick={() => void runImport()}
                disabled={!canImport || isImporting}
                className="btn-primary px-4 py-2 text-sm font-medium disabled:opacity-60"
              >
                {isImporting ? 'Importing…' : 'Import rows'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <Dialog
        open={importPlan != null}
        onOpenChange={(open) => {
          if (!open && !isImporting) setImportPlan(null)
        }}
      >
        <DialogContent
          className="max-h-[85vh] overflow-y-auto sm:max-w-2xl"
          showCloseButton={!isImporting}
          onEscapeKeyDown={(event) => {
            if (isImporting) event.preventDefault()
          }}
          onInteractOutside={(event) => {
            if (isImporting) event.preventDefault()
          }}
        >
          <DialogHeader>
            <DialogTitle>Confirm import changes</DialogTitle>
            <DialogDescription>
              {importPlan ? (
                <>
                  <Numeric>{importPlan.newRows.length}</Numeric> νέες εγγραφές,{' '}
                  <Numeric>{importPlan.updatedRows.length}</Numeric> εγγραφές προς ενημέρωση,{' '}
                  <Numeric>{importPlan.unchangedCount}</Numeric> αμετάβλητες.
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {importPlan?.updatedRows.map((row) => (
              <div
                key={shiftKey(row.entry.date, row.entry.platform)}
                className="rounded-xl bg-[var(--bg-subtle)] p-3 text-sm shadow-[var(--shadow)]"
              >
                <div className="font-medium tabular-nums">
                  {row.entry.date}
                  {row.entry.platform ? ` · ${row.entry.platform}` : ''}
                </div>
                <div className="mt-1 text-xs text-[var(--muted)] tabular-nums">
                  {row.changes
                    .map(
                      (change) =>
                        `${change.label}: ${formatAmount(change.oldValue)} → ${formatAmount(change.newValue)}`,
                    )
                    .join(' · ')}
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setImportPlan(null)}
              disabled={isImporting}
              className="btn-secondary px-3 py-2 text-sm text-[var(--muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void confirmImport('new-only')}
              disabled={isImporting || !importPlan || importPlan.newRows.length === 0}
              className="btn-secondary px-3 py-2 text-sm text-[var(--muted)] tabular-nums hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:opacity-60"
            >
              Import only new ({importPlan?.newRows.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => void confirmImport('upsert')}
              disabled={isImporting || !importPlan}
              className="btn-primary px-3 py-2 text-sm font-medium disabled:opacity-60"
            >
              Accept & update
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  )
}
