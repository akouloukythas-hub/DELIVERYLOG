import { describe, expect, it } from 'vitest'
import { buildExcelBuffer } from './exportExcel'
import {
  DEFAULT_EMPLOYER_COLUMNS,
  DEFAULT_PERSONAL_COLUMNS,
  EXPORT_COLUMNS,
  buildExportFilename,
  buildReportWorkbookModel,
  computeReportSummary,
  previousExportPeriod,
  resolveExportMonth,
  resolveExportWeek,
  sanitizeExportColumns,
} from './exportReport'
import type { ShiftPreset, WorkEntryRow } from './types'

function makeEntry(overrides: Partial<WorkEntryRow> = {}): WorkEntryRow {
  return {
    id: 'e-1',
    workspace_id: 'ws-1',
    user_id: 'u-1',
    date: '2026-12-10',
    platform: 'Wolt',
    daily_wage: 50,
    tips: 12.5,
    hours: 7,
    km: 100,
    liters_per_100km: 3.5,
    orders: 20,
    fuel_liters: 5,
    fuel_price_per_liter: 2,
    service_cost: 3,
    fixed_cost: 2,
    preset_id: 'p-1',
    start_time: '07:15:00',
    end_time: '14:15:00',
    created_at: '2026-12-10T15:00:00Z',
    updated_at: '2026-12-10T15:00:00Z',
    ...overrides,
  }
}

function makeOffEntry(date: string): WorkEntryRow {
  return makeEntry({
    id: `off-${date}`,
    date,
    platform: null,
    daily_wage: 0,
    tips: 0,
    hours: 0,
    km: 0,
    liters_per_100km: 0,
    orders: 0,
    fuel_liters: 0,
    fuel_price_per_liter: 0,
    service_cost: 0,
    fixed_cost: 0,
    preset_id: null,
    start_time: null,
    end_time: null,
  })
}

const PRESETS: ShiftPreset[] = [
  {
    id: 'p-1',
    user_id: 'u-1',
    name: 'Πρωινή',
    start_time: '07:15:00',
    end_time: '14:15:00',
    duration_hours: 7,
    color: null,
    sort_order: 0,
    created_at: '2026-01-01T00:00:00Z',
  },
]

describe('exportReport', () => {
  it('resolves month and ISO week periods and their previous periods', () => {
    const dec = resolveExportMonth(2026, 11)
    expect(dec.startDate).toBe('2026-12-01')
    expect(dec.endDate).toBe('2026-12-31')
    expect(dec.fileKey).toBe('2026-12')

    const nov = previousExportPeriod(dec)
    expect(nov.fileKey).toBe('2026-11')

    const week = resolveExportWeek(new Date(2026, 11, 18))
    expect(week.fileKey).toBe('2026-W51')
    expect(week.startDate).toBe('2026-12-14')
    expect(week.endDate).toBe('2026-12-20')

    const prevWeek = previousExportPeriod(week)
    expect(prevWeek.fileKey).toBe('2026-W50')
  })

  it('builds filenames for personal and employer modes', () => {
    expect(buildExportFilename('2026-12', false)).toBe('DeliveryLog_2026-12.xlsx')
    expect(buildExportFilename('2026-W51', false)).toBe('DeliveryLog_2026-W51.xlsx')
    expect(buildExportFilename('2026-12', true)).toBe('DeliveryLog_Employer_2026-12.xlsx')
  })

  it('computes operational and financial summaries accurately', () => {
    const summary = computeReportSummary([
      makeEntry(),
      makeOffEntry('2026-12-11'),
    ])
    expect(summary.entryCount).toBe(2)
    expect(summary.workingDays).toBe(1)
    expect(summary.offDays).toBe(1)
    expect(summary.totalHours).toBe(7)
    expect(summary.totalKm).toBe(100)
    expect(summary.totalFuelCost).toBe(10)
    expect(summary.fuelCostPer100Km).toBe(10)
    expect(summary.totalDailyWage).toBe(50)
    expect(summary.totalTips).toBe(12.5)
    expect(summary.totalOtherExpenses).toBe(5)
    expect(summary.totalNet).toBe(47.5)
    expect(summary.avgHourly).toBe(6.79)
  })

  it('never leaks financial fields in Employer Mode on either sheet', () => {
    const allKeys = EXPORT_COLUMNS.map((c) => c.key)
    const sanitized = sanitizeExportColumns(allKeys, true)
    expect(sanitized.some((c) => c.financial)).toBe(false)

    const model = buildReportWorkbookModel({
      period: resolveExportMonth(2026, 11),
      entries: [makeEntry(), makeOffEntry('2026-12-11')],
      presets: PRESETS,
      selectedColumns: allKeys,
      employerMode: true,
    })

    expect(model.filename).toBe('DeliveryLog_Employer_2026-12.xlsx')
    const [summarySheet, detailSheet] = model.sheets
    const summaryText = summarySheet.rows.flat().map((c) => String(c.value)).join(' ')
    expect(summaryText).toContain('Αναφορά Εργοδότη')
    expect(summaryText).not.toContain('Μεροκάματων')
    expect(summaryText).not.toContain('Tips')
    expect(summaryText).not.toContain('Service')
    expect(summaryText).not.toContain('Πάγια')
    expect(summaryText).not.toContain('Καθαρά')
    expect(summaryText).not.toContain('Ωρομίσθιο')

    const detailHeaders = detailSheet.rows[0]!.map((c) => String(c.value))
    expect(detailHeaders).not.toContain('Μεροκάματο (€)')
    expect(detailHeaders).not.toContain('Tips (€)')
    expect(detailHeaders).not.toContain('Service (€)')
    expect(detailHeaders).not.toContain('Πάγια (€)')
    expect(detailHeaders).not.toContain('Καθαρά (€)')
    expect(DEFAULT_EMPLOYER_COLUMNS.every((k) => !EXPORT_COLUMNS.find((c) => c.key === k)?.financial)).toBe(true)
  })

  it('handles empty previous period comparison gracefully without NaN or Infinity', () => {
    const model = buildReportWorkbookModel({
      period: resolveExportMonth(2026, 11),
      entries: [makeEntry()],
      presets: PRESETS,
      selectedColumns: DEFAULT_PERSONAL_COLUMNS,
      employerMode: false,
      comparison: {
        period: resolveExportMonth(2026, 10),
        entries: [],
      },
    })

    const [summarySheet] = model.sheets
    const kpiRows = summarySheet.rows.slice(summarySheet.headerRowIndex)
    expect(kpiRows.length).toBeGreaterThan(0)
    for (const row of kpiRows) {
      expect(row[2]?.value).toBe('—')
      expect(row[3]?.value).toBe('—')
    }
  })

  it('sorts detail entries chronologically, resolves preset names, formats schedules, and appends totals', () => {
    const model = buildReportWorkbookModel({
      period: resolveExportMonth(2026, 11),
      entries: [
        makeOffEntry('2026-12-12'),
        makeEntry({ id: 'e-late', date: '2026-12-10', preset_id: null, start_time: '15:00:00', end_time: '20:00:00', hours: 5, km: 50 }),
        makeEntry({ id: 'e-early', date: '2026-12-09', preset_id: 'p-1', start_time: '07:15:00', end_time: '14:15:00', hours: 7, km: 100 }),
      ],
      presets: PRESETS,
      selectedColumns: ['date', 'shift', 'schedule', 'hours', 'km'],
      employerMode: true,
    })

    const [, detailSheet] = model.sheets
    expect(detailSheet.rows[1]!.map((c) => c.value)).toEqual(['09/12/2026', 'Πρωινή', '07:15–14:15', 7, 100])
    expect(detailSheet.rows[2]!.map((c) => c.value)).toEqual(['10/12/2026', 'Χειροκίνητη', '15:00–20:00', 5, 50])
    expect(detailSheet.rows[3]!.map((c) => c.value)).toEqual(['12/12/2026', 'Ρεπό', '—', 0, 0])
    expect(detailSheet.rows[4]!.map((c) => c.value)).toEqual(['Σύνολο', '', '', 12, 150])
    expect(detailSheet.totalsRowIndex).toBe(5)
  })

  it('generates a valid .xlsx workbook buffer with both styled sheets', async () => {
    const model = buildReportWorkbookModel({
      period: resolveExportMonth(2026, 11),
      entries: [makeEntry(), makeOffEntry('2026-12-11')],
      presets: PRESETS,
      selectedColumns: DEFAULT_PERSONAL_COLUMNS,
      employerMode: false,
      comparison: {
        period: resolveExportMonth(2026, 10),
        entries: [],
      },
    })

    const buffer = await buildExcelBuffer(model)
    const bytes = new Uint8Array(buffer)
    expect(bytes.byteLength).toBeGreaterThan(1000)
    expect(bytes[0]).toBe(0x50)
    expect(bytes[1]).toBe(0x4b)
  })
})
