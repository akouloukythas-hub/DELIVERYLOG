import {
  endOfISOWeek,
  endOfMonth,
  format,
  getISOWeek,
  getISOWeekYear,
  parseISO,
  startOfISOWeek,
  startOfMonth,
  subMonths,
  subWeeks,
} from 'date-fns'
import { el } from 'date-fns/locale'
import { entryFuelCost, entryNet, percentDelta } from '../hooks/useAnalytics'
import { asNumber } from './number'
import { clockRangeLabel } from './shiftDuration'
import type { ShiftPreset, WorkEntryRow } from './types'
import { isOffEntry } from './workEntry'

export type ExportPeriodMode = 'month' | 'week'

export type ExportPeriod = {
  mode: ExportPeriodMode
  startDate: string
  endDate: string
  fileKey: string
  label: string
}

export type ExportColumnKey =
  | 'date'
  | 'platform'
  | 'shift'
  | 'schedule'
  | 'hours'
  | 'orders'
  | 'km'
  | 'liters_per_100km'
  | 'fuel_cost'
  | 'daily_wage'
  | 'tips'
  | 'service_cost'
  | 'fixed_cost'
  | 'net'

export type CellFormat = 'text' | 'integer' | 'decimal' | 'currency' | 'percent'

export type ExportColumnDef = {
  key: ExportColumnKey
  label: string
  financial: boolean
  summable: boolean
  format: CellFormat
}

export const EXPORT_COLUMNS: readonly ExportColumnDef[] = [
  { key: 'date', label: 'Ημερομηνία', financial: false, summable: false, format: 'text' },
  { key: 'platform', label: 'Πλατφόρμα', financial: false, summable: false, format: 'text' },
  { key: 'shift', label: 'Τύπος / Βάρδια', financial: false, summable: false, format: 'text' },
  { key: 'schedule', label: 'Ωράριο', financial: false, summable: false, format: 'text' },
  { key: 'hours', label: 'Ώρες', financial: false, summable: true, format: 'decimal' },
  { key: 'orders', label: 'Παραγγελίες', financial: false, summable: true, format: 'integer' },
  { key: 'km', label: 'Χιλιόμετρα', financial: false, summable: true, format: 'decimal' },
  { key: 'liters_per_100km', label: 'Κατανάλωση (L/100km)', financial: false, summable: false, format: 'decimal' },
  { key: 'fuel_cost', label: 'Καύσιμα (€)', financial: false, summable: true, format: 'currency' },
  { key: 'daily_wage', label: 'Μεροκάματο (€)', financial: true, summable: true, format: 'currency' },
  { key: 'tips', label: 'Tips (€)', financial: true, summable: true, format: 'currency' },
  { key: 'service_cost', label: 'Service (€)', financial: true, summable: true, format: 'currency' },
  { key: 'fixed_cost', label: 'Πάγια (€)', financial: true, summable: true, format: 'currency' },
  { key: 'net', label: 'Καθαρά (€)', financial: true, summable: true, format: 'currency' },
] as const

export const DEFAULT_PERSONAL_COLUMNS: ExportColumnKey[] = [
  'date',
  'platform',
  'shift',
  'schedule',
  'hours',
  'orders',
  'km',
  'fuel_cost',
  'daily_wage',
  'tips',
  'service_cost',
  'fixed_cost',
  'net',
]

export const DEFAULT_EMPLOYER_COLUMNS: ExportColumnKey[] = [
  'date',
  'shift',
  'schedule',
  'hours',
  'km',
  'fuel_cost',
]

const COLUMN_BY_KEY = new Map<ExportColumnKey, ExportColumnDef>(
  EXPORT_COLUMNS.map((col) => [col.key, col]),
)

function toIsoDate(date: Date) {
  return format(date, 'yyyy-MM-dd')
}

function capitalize(value: string) {
  return value ? value[0]!.toLocaleUpperCase('el-GR') + value.slice(1) : value
}

export function resolveExportMonth(year: number, monthIndex: number): ExportPeriod {
  const anchor = new Date(year, monthIndex, 1)
  const start = startOfMonth(anchor)
  const end = endOfMonth(anchor)
  return {
    mode: 'month',
    startDate: toIsoDate(start),
    endDate: toIsoDate(end),
    fileKey: format(start, 'yyyy-MM'),
    label: capitalize(format(start, 'LLLL yyyy', { locale: el })),
  }
}

export function resolveExportWeek(anchor: Date): ExportPeriod {
  const start = startOfISOWeek(anchor)
  const end = endOfISOWeek(anchor)
  const isoYear = getISOWeekYear(start)
  const isoWeek = String(getISOWeek(start)).padStart(2, '0')
  const sameMonth = format(start, 'yyyy-MM') === format(end, 'yyyy-MM')
  const sameYear = format(start, 'yyyy') === format(end, 'yyyy')
  const span = sameMonth
    ? `${format(start, 'd')}–${format(end, 'd MMM yyyy', { locale: el })}`
    : sameYear
      ? `${format(start, 'd MMM', { locale: el })} – ${format(end, 'd MMM yyyy', { locale: el })}`
      : `${format(start, 'd MMM yyyy', { locale: el })} – ${format(end, 'd MMM yyyy', { locale: el })}`

  return {
    mode: 'week',
    startDate: toIsoDate(start),
    endDate: toIsoDate(end),
    fileKey: `${isoYear}-W${isoWeek}`,
    label: `${isoYear}-W${isoWeek} (${span})`,
  }
}

export function previousExportPeriod(period: ExportPeriod): ExportPeriod {
  const start = parseISO(period.startDate)
  if (period.mode === 'month') {
    const prev = subMonths(start, 1)
    return resolveExportMonth(prev.getFullYear(), prev.getMonth())
  }
  return resolveExportWeek(subWeeks(start, 1))
}

export function buildExportFilename(fileKey: string, employerMode: boolean) {
  return employerMode
    ? `DeliveryLog_Employer_${fileKey}.xlsx`
    : `DeliveryLog_${fileKey}.xlsx`
}

export function sanitizeExportColumns(
  selected: readonly ExportColumnKey[],
  employerMode: boolean,
): ExportColumnDef[] {
  const wanted = new Set(selected)
  return EXPORT_COLUMNS.filter(
    (col) => wanted.has(col.key) && (!employerMode || !col.financial),
  )
}

export type ReportSummary = {
  entryCount: number
  workingDays: number
  offDays: number
  totalHours: number
  totalKm: number
  totalFuelCost: number
  fuelCostPer100Km: number
  totalDailyWage: number
  totalTips: number
  totalOtherExpenses: number
  totalNet: number
  avgHourly: number
}

function round2(value: number) {
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : 0
}

export function computeReportSummary(entries: WorkEntryRow[]): ReportSummary {
  const working: WorkEntryRow[] = []
  const offDates = new Set<string>()
  const workingDates = new Set<string>()

  for (const entry of entries) {
    if (isOffEntry(entry)) {
      offDates.add(entry.date.slice(0, 10))
    } else {
      working.push(entry)
      workingDates.add(entry.date.slice(0, 10))
    }
  }

  let totalHours = 0
  let totalKm = 0
  let totalFuelCost = 0
  let totalDailyWage = 0
  let totalTips = 0
  let totalOtherExpenses = 0
  let totalNet = 0

  for (const entry of working) {
    totalHours += asNumber(entry.hours)
    totalKm += asNumber(entry.km)
    totalFuelCost += entryFuelCost(entry)
    totalDailyWage += asNumber(entry.daily_wage)
    totalTips += asNumber(entry.tips)
    totalOtherExpenses += asNumber(entry.service_cost) + asNumber(entry.fixed_cost)
    totalNet += entryNet(entry)
  }

  const fuelCostPer100Km = totalKm > 0 ? (totalFuelCost / totalKm) * 100 : 0
  const avgHourly = totalHours > 0 ? totalNet / totalHours : 0

  return {
    entryCount: entries.length,
    workingDays: workingDates.size,
    offDays: offDates.size,
    totalHours: round2(totalHours),
    totalKm: round2(totalKm),
    totalFuelCost: round2(totalFuelCost),
    fuelCostPer100Km: round2(fuelCostPer100Km),
    totalDailyWage: round2(totalDailyWage),
    totalTips: round2(totalTips),
    totalOtherExpenses: round2(totalOtherExpenses),
    totalNet: round2(totalNet),
    avgHourly: round2(avgHourly),
  }
}

export type CellTone = 'default' | 'positive' | 'negative' | 'muted'

export type StyledCell = {
  value: string | number
  format: CellFormat
  tone?: CellTone
}

export type SheetModel = {
  name: string
  rows: StyledCell[][]
  headerRowIndex: number
  titleRowCount?: number
  totalsRowIndex?: number
}

export type WorkbookModel = {
  filename: string
  sheets: [SheetModel, SheetModel]
}

type KpiDef = {
  label: string
  format: CellFormat
  financial: boolean
  lowerIsBetter?: boolean
  read: (summary: ReportSummary) => number
}

const KPI_DEFS: readonly KpiDef[] = [
  { label: 'Εργάσιμες Ημέρες', format: 'integer', financial: false, read: (s) => s.workingDays },
  { label: 'Ημέρες Ρεπό', format: 'integer', financial: false, read: (s) => s.offDays },
  { label: 'Σύνολο Ωρών', format: 'decimal', financial: false, read: (s) => s.totalHours },
  { label: 'Σύνολο Χιλιομέτρων', format: 'decimal', financial: false, read: (s) => s.totalKm },
  { label: 'Σύνολο Καυσίμων (€)', format: 'currency', financial: false, lowerIsBetter: true, read: (s) => s.totalFuelCost },
  { label: 'Κόστος Καυσίμων / 100km (€)', format: 'currency', financial: false, lowerIsBetter: true, read: (s) => s.fuelCostPer100Km },
  { label: 'Σύνολο Μεροκάματων (€)', format: 'currency', financial: true, read: (s) => s.totalDailyWage },
  { label: 'Σύνολο Tips (€)', format: 'currency', financial: true, read: (s) => s.totalTips },
  { label: 'Άλλα Έξοδα (Service + Πάγια) (€)', format: 'currency', financial: true, lowerIsBetter: true, read: (s) => s.totalOtherExpenses },
  { label: 'Καθαρά Έσοδα (€)', format: 'currency', financial: true, read: (s) => s.totalNet },
  { label: 'Καθαρό Ωρομίσθιο (€/ώρα)', format: 'currency', financial: true, read: (s) => s.avgHourly },
]

function textCell(value: string, tone?: CellTone): StyledCell {
  return tone ? { value, format: 'text', tone } : { value, format: 'text' }
}

function deltaCell(
  current: number,
  previous: number,
  previousHasEntries: boolean,
  lowerIsBetter = false,
): StyledCell {
  if (!previousHasEntries) return textCell('—', 'muted')
  const pct = percentDelta(current, previous)
  if (pct == null) return textCell('—', 'muted')
  const rounded = Math.round(pct * 10) / 1000
  let tone: CellTone = 'default'
  if (rounded > 0) tone = lowerIsBetter ? 'negative' : 'positive'
  else if (rounded < 0) tone = lowerIsBetter ? 'positive' : 'negative'
  return { value: rounded, format: 'percent', tone }
}

function resolveShiftName(entry: WorkEntryRow, presetById: Map<string, ShiftPreset>): string {
  if (isOffEntry(entry)) return 'Ρεπό'
  if (entry.preset_id) {
    const preset = presetById.get(entry.preset_id)
    if (preset) return preset.name
  }
  return 'Χειροκίνητη'
}

function formatEntryDate(iso: string) {
  const parsed = parseISO(iso.slice(0, 10))
  if (Number.isNaN(parsed.getTime())) return iso
  return format(parsed, 'dd/MM/yyyy')
}

function entryColumnCell(
  entry: WorkEntryRow,
  col: ExportColumnDef,
  presetById: Map<string, ShiftPreset>,
): StyledCell {
  const off = isOffEntry(entry)
  switch (col.key) {
    case 'date':
      return textCell(formatEntryDate(entry.date))
    case 'platform':
      return textCell(off ? '—' : entry.platform?.trim() || '—')
    case 'shift':
      return textCell(resolveShiftName(entry, presetById))
    case 'schedule': {
      const range = off ? '' : clockRangeLabel(entry.start_time, entry.end_time)
      return textCell(range || '—')
    }
    case 'hours':
      return { value: off ? 0 : round2(asNumber(entry.hours)), format: 'decimal' }
    case 'orders':
      return { value: off ? 0 : Math.trunc(asNumber(entry.orders)), format: 'integer' }
    case 'km':
      return { value: off ? 0 : round2(asNumber(entry.km)), format: 'decimal' }
    case 'liters_per_100km':
      return { value: off ? 0 : round2(asNumber(entry.liters_per_100km)), format: 'decimal' }
    case 'fuel_cost':
      return { value: off ? 0 : round2(entryFuelCost(entry)), format: 'currency' }
    case 'daily_wage':
      return { value: off ? 0 : round2(asNumber(entry.daily_wage)), format: 'currency' }
    case 'tips':
      return { value: off ? 0 : round2(asNumber(entry.tips)), format: 'currency' }
    case 'service_cost':
      return { value: off ? 0 : round2(asNumber(entry.service_cost)), format: 'currency' }
    case 'fixed_cost':
      return { value: off ? 0 : round2(asNumber(entry.fixed_cost)), format: 'currency' }
    case 'net':
      return { value: off ? 0 : round2(entryNet(entry)), format: 'currency' }
  }
}

export function buildReportWorkbookModel(options: {
  period: ExportPeriod
  entries: WorkEntryRow[]
  presets: ShiftPreset[]
  selectedColumns: readonly ExportColumnKey[]
  employerMode: boolean
  comparison?: {
    period: ExportPeriod
    entries: WorkEntryRow[]
  } | null
}): WorkbookModel {
  const { period, entries, presets, employerMode, comparison } = options
  const columns = sanitizeExportColumns(options.selectedColumns, employerMode)
  const effectiveColumns =
    columns.length > 0
      ? columns
      : [COLUMN_BY_KEY.get('date')!]

  const summary = computeReportSummary(entries)
  const prevSummary = comparison ? computeReportSummary(comparison.entries) : null
  const kpis = KPI_DEFS.filter((kpi) => !employerMode || !kpi.financial)

  // Sheet 1: Σύνοψη
  const summaryRows: StyledCell[][] = [
    [textCell(`DeliveryLog — Αναφορά ${period.label}`)],
    [
      textCell(
        employerMode
          ? `Αναφορά Εργοδότη (χωρίς προσωπικά οικονομικά στοιχεία) · ${period.startDate} έως ${period.endDate}`
          : `Προσωπική Αναφορά · ${period.startDate} έως ${period.endDate}`,
      ),
    ],
  ]

  if (comparison) {
    summaryRows.push([textCell(`Σύγκριση με: ${comparison.period.label}`)])
  }

  const titleRowCount = summaryRows.length
  summaryRows.push([])
  const summaryHeaderRowIndex = summaryRows.length + 1

  if (prevSummary) {
    summaryRows.push([
      textCell('Δείκτης'),
      textCell('Τρέχουσα Περίοδος'),
      textCell('Προηγούμενη Περίοδος'),
      textCell('Διαφορά (%)'),
    ])
    for (const kpi of kpis) {
      const currentVal = kpi.read(summary)
      const prevVal = kpi.read(prevSummary)
      summaryRows.push([
        textCell(kpi.label),
        { value: currentVal, format: kpi.format },
        prevSummary.entryCount > 0 ? { value: prevVal, format: kpi.format } : textCell('—', 'muted'),
        deltaCell(currentVal, prevVal, prevSummary.entryCount > 0, kpi.lowerIsBetter),
      ])
    }
  } else {
    summaryRows.push([textCell('Δείκτης'), textCell('Τιμή')])
    for (const kpi of kpis) {
      summaryRows.push([textCell(kpi.label), { value: kpi.read(summary), format: kpi.format }])
    }
  }

  // Sheet 2: Αναλυτικά (sorted chronologically ascending)
  const presetById = new Map(presets.map((preset) => [preset.id, preset]))
  const sortedEntries = [...entries].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.start_time ?? '').localeCompare(b.start_time ?? '') ||
      a.id.localeCompare(b.id),
  )

  const detailRows: StyledCell[][] = [effectiveColumns.map((col) => textCell(col.label))]
  const totals = new Map<ExportColumnKey, number>()

  for (const entry of sortedEntries) {
    const row = effectiveColumns.map((col) => {
      const cell = entryColumnCell(entry, col, presetById)
      if (col.summable && typeof cell.value === 'number') {
        totals.set(col.key, (totals.get(col.key) ?? 0) + cell.value)
      }
      return cell
    })
    detailRows.push(row)
  }

  // Totals row
  const totalsRow: StyledCell[] = effectiveColumns.map((col, index) => {
    if (index === 0) return textCell('Σύνολο')
    if (!col.summable) return textCell('')
    const sum = totals.get(col.key) ?? 0
    return {
      value: col.format === 'integer' ? Math.trunc(sum) : round2(sum),
      format: col.format,
    }
  })
  const detailTotalsRowIndex = detailRows.length + 1
  detailRows.push(totalsRow)

  return {
    filename: buildExportFilename(period.fileKey, employerMode),
    sheets: [
      {
        name: 'Σύνοψη',
        rows: summaryRows,
        headerRowIndex: summaryHeaderRowIndex,
        titleRowCount,
      },
      {
        name: 'Αναλυτικά',
        rows: detailRows,
        headerRowIndex: 1,
        totalsRowIndex: detailTotalsRowIndex,
      },
    ],
  }
}
