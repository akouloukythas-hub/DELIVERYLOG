import { useMemo, useState } from 'react'
import { addWeeks, format } from 'date-fns'
import { el } from 'date-fns/locale'
import {
  CaretLeft,
  CaretRight,
  Check,
  DownloadSimple,
  FileXls,
  Lock,
  ShieldCheck,
  SpinnerGap,
  WarningCircle,
} from '@phosphor-icons/react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'
import { Switch } from './ui/switch'
import { useShiftPresets } from '../hooks/useShiftPresets'
import { useWorkEntries } from '../hooks/useWorkEntries'
import {
  DEFAULT_EMPLOYER_COLUMNS,
  DEFAULT_PERSONAL_COLUMNS,
  EXPORT_COLUMNS,
  buildExportFilename,
  buildReportWorkbookModel,
  previousExportPeriod,
  resolveExportMonth,
  resolveExportWeek,
  sanitizeExportColumns,
  type ExportColumnKey,
  type ExportPeriodMode,
} from '../lib/exportReport'
import { cn } from '../lib/utils'

const GREEK_MONTHS = Array.from({ length: 12 }, (_, index) => {
  const name = format(new Date(2026, index, 1), 'LLLL', { locale: el })
  return name[0]!.toLocaleUpperCase('el-GR') + name.slice(1)
})

function entryCountLabel(count: number) {
  return count === 1 ? '1 καταχώρηση' : `${count} καταχωρήσεις`
}

export function ExportReportModal({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto bg-[var(--bg-surface)] text-[var(--text-primary)] max-sm:top-auto max-sm:right-0 max-sm:bottom-0 max-sm:left-0 max-sm:max-w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-t-[28px] max-sm:rounded-b-none max-sm:pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:max-w-xl sm:rounded-[28px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            <FileXls weight="regular" size={20} className="text-[var(--text-secondary)]" aria-hidden />
            Εξαγωγή Excel
          </DialogTitle>
          <DialogDescription className="text-sm text-[var(--text-secondary)]">
            Δημιούργησε μηνιαία ή εβδομαδιαία αναφορά με φύλλο σύνοψης και αναλυτικό πίνακα.
          </DialogDescription>
        </DialogHeader>
        {open ? <ExportReportModalBody onClose={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function ExportReportModalBody({ onClose }: { onClose: () => void }) {
  const now = useMemo(() => new Date(), [])
  const currentYear = now.getFullYear()
  const currentWeek = useMemo(() => resolveExportWeek(now), [now])

  const [mode, setMode] = useState<ExportPeriodMode>('month')
  const [year, setYear] = useState(currentYear)
  const [monthIndex, setMonthIndex] = useState(now.getMonth())
  const [weekAnchor, setWeekAnchor] = useState(() => now)
  const [compare, setCompare] = useState(false)
  const [employerMode, setEmployerMode] = useState(false)
  const [personalColumns, setPersonalColumns] = useState<ExportColumnKey[]>(() => [
    ...DEFAULT_PERSONAL_COLUMNS,
  ])
  const [employerColumns, setEmployerColumns] = useState<ExportColumnKey[]>(() => [
    ...DEFAULT_EMPLOYER_COLUMNS,
  ])
  const [isExporting, setIsExporting] = useState(false)

  const years = useMemo(() => {
    const start = currentYear - 5
    const end = currentYear + 1
    return Array.from({ length: end - start + 1 }, (_, i) => end - i)
  }, [currentYear])

  const period = useMemo(
    () => (mode === 'month' ? resolveExportMonth(year, monthIndex) : resolveExportWeek(weekAnchor)),
    [mode, monthIndex, weekAnchor, year],
  )
  const previousPeriod = useMemo(() => previousExportPeriod(period), [period])

  const currentQuery = useWorkEntries({
    startDate: period.startDate,
    endDate: period.endDate,
  }).listQuery

  const previousQuery = useWorkEntries({
    startDate: previousPeriod.startDate,
    endDate: previousPeriod.endDate,
    list: compare,
  }).listQuery

  const { presets } = useShiftPresets()

  const activeSelection = employerMode ? employerColumns : personalColumns
  const effectiveColumns = useMemo(
    () => sanitizeExportColumns(activeSelection, employerMode),
    [activeSelection, employerMode],
  )

  const currentEntries = currentQuery.data ?? []
  const previousEntries = previousQuery.data ?? []
  const isFetching = currentQuery.isLoading || (compare && previousQuery.isLoading)
  const hasError = currentQuery.isError || (compare && previousQuery.isError)
  const isCurrentWeek = period.fileKey === currentWeek.fileKey

  function toggleColumn(key: ExportColumnKey) {
    const def = EXPORT_COLUMNS.find((col) => col.key === key)
    if (!def || (employerMode && def.financial)) return
    const setter = employerMode ? setEmployerColumns : setPersonalColumns
    setter((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    )
  }

  function selectAllColumns() {
    if (employerMode) {
      setEmployerColumns(EXPORT_COLUMNS.filter((c) => !c.financial).map((c) => c.key))
    } else {
      setPersonalColumns(EXPORT_COLUMNS.map((c) => c.key))
    }
  }

  function resetDefaultColumns() {
    if (employerMode) {
      setEmployerColumns([...DEFAULT_EMPLOYER_COLUMNS])
    } else {
      setPersonalColumns([...DEFAULT_PERSONAL_COLUMNS])
    }
  }

  async function handleDownload() {
    if (isFetching || isExporting) return
    if (hasError) {
      toast.error('Δεν ήταν δυνατή η φόρτωση των καταχωρήσεων. Δοκίμασε ξανά.')
      return
    }
    if (effectiveColumns.length === 0) {
      toast.error('Επίλεξε τουλάχιστον μία στήλη για εξαγωγή')
      return
    }
    if (currentEntries.length === 0) {
      toast.error('Δεν υπάρχουν καταχωρήσεις για την επιλεγμένη περίοδο')
      return
    }

    setIsExporting(true)
    try {
      const model = buildReportWorkbookModel({
        period,
        entries: currentEntries,
        presets,
        selectedColumns: activeSelection,
        employerMode,
        comparison: compare
          ? { period: previousPeriod, entries: previousEntries }
          : null,
      })
      const { downloadExcelWorkbook } = await import('../lib/exportExcel')
      await downloadExcelWorkbook(model)
      toast.success('Το αρχείο Excel κατέβηκε')
      onClose()
    } catch {
      toast.error('Αποτυχία δημιουργίας αρχείου Excel. Δοκίμασε ξανά.')
    } finally {
      setIsExporting(false)
    }
  }

  return (
    <div className="grid gap-4">
      {/* 1. Period Mode + Picker */}
      <div className="grid gap-2.5">
        <div className="text-xs font-medium text-[var(--text-secondary)]">Περίοδος</div>
        <div
          role="group"
          aria-label="Τύπος περιόδου"
          className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--bg-subtle)] p-1"
        >
          {(
            [
              ['month', 'Μηνιαίο'],
              ['week', 'Εβδομαδιαίο'],
            ] as const
          ).map(([id, label]) => {
            const selected = mode === id
            return (
              <button
                key={id}
                type="button"
                aria-pressed={selected}
                onClick={() => setMode(id)}
                className={cn(
                  'min-h-10 rounded-lg px-3 text-sm font-medium transition-colors',
                  selected
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
              >
                {label}
              </button>
            )
          })}
        </div>

        {mode === 'month' ? (
          <div className="grid grid-cols-[1fr_7.5rem] gap-2">
            <select
              aria-label="Μήνας"
              value={monthIndex}
              onChange={(event) => setMonthIndex(Number(event.target.value))}
              className="min-h-11 rounded-xl bg-[var(--bg-subtle)] px-3 text-base text-[var(--text-primary)] ring-1 ring-[var(--border-default)] md:text-sm"
            >
              {GREEK_MONTHS.map((name, index) => (
                <option key={name} value={index}>
                  {name}
                </option>
              ))}
            </select>
            <select
              aria-label="Έτος"
              value={year}
              onChange={(event) => setYear(Number(event.target.value))}
              className="min-h-11 rounded-xl bg-[var(--bg-subtle)] px-3 text-base tabular-nums text-[var(--text-primary)] ring-1 ring-[var(--border-default)] md:text-sm"
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Προηγούμενη εβδομάδα"
              onClick={() => setWeekAnchor((prev) => addWeeks(prev, -1))}
              className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--bg-subtle)] text-[var(--text-secondary)] ring-1 ring-[var(--border-default)] hover:text-[var(--text-primary)]"
            >
              <CaretLeft weight="regular" size={18} aria-hidden />
            </button>
            <div className="min-w-0 flex-1 rounded-xl bg-[var(--bg-subtle)] px-3 py-2 text-center ring-1 ring-[var(--border-default)]">
              <div className="truncate text-sm font-medium tabular-nums text-[var(--text-primary)]">
                {period.label}
              </div>
              {!isCurrentWeek ? (
                <button
                  type="button"
                  onClick={() => setWeekAnchor(now)}
                  className="mt-0.5 text-[11px] font-medium text-[var(--text-secondary)] underline underline-offset-2 hover:text-[var(--text-primary)]"
                >
                  Τρέχουσα εβδομάδα
                </button>
              ) : null}
            </div>
            <button
              type="button"
              aria-label="Επόμενη εβδομάδα"
              onClick={() => setWeekAnchor((prev) => addWeeks(prev, 1))}
              className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--bg-subtle)] text-[var(--text-secondary)] ring-1 ring-[var(--border-default)] hover:text-[var(--text-primary)]"
            >
              <CaretRight weight="regular" size={18} aria-hidden />
            </button>
          </div>
        )}
      </div>

      {/* 2. Comparison Toggle */}
      <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl bg-[var(--bg-subtle)] px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="text-sm font-medium text-[var(--text-primary)]">
            Σύγκριση με προηγούμενη περίοδο
          </div>
          <div className="truncate text-xs tabular-nums text-[var(--text-secondary)]">
            vs {previousPeriod.label}
          </div>
        </div>
        <input
          type="checkbox"
          checked={compare}
          onChange={(event) => setCompare(event.target.checked)}
          className="size-4 shrink-0 accent-[var(--accent-primary)]"
        />
      </label>

      {/* 3. Employer Mode Toggle */}
      <div
        className={cn(
          'flex items-start justify-between gap-3 rounded-2xl p-3.5 transition-colors',
          employerMode
            ? 'bg-[var(--warning-bg)] ring-1 ring-[color-mix(in_oklab,var(--warning)_40%,transparent)]'
            : 'bg-[var(--bg-subtle)]',
        )}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
            <ShieldCheck
              weight={employerMode ? 'fill' : 'regular'}
              size={18}
              className={employerMode ? 'text-[var(--warning)]' : 'text-[var(--text-secondary)]'}
              aria-hidden
            />
            Για Εργοδότη (Απόκρυψη οικονομικών)
          </div>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
            {employerMode
              ? 'Αποκρύπτονται Μεροκάματο, Tips, Service, Πάγια, Καθαρά και €/ώρα και στα δύο φύλλα.'
              : 'Προσωπικό report με όλα τα οικονομικά και λειτουργικά πεδία διαθέσιμα.'}
          </p>
        </div>
        <Switch
          checked={employerMode}
          onCheckedChange={setEmployerMode}
          aria-label="Για Εργοδότη (Απόκρυψη οικονομικών)"
        />
      </div>

      {/* 4. Customizable Columns */}
      <div className="grid gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[var(--text-secondary)]">
            Επιλογή στοιχείων ({effectiveColumns.length})
          </span>
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={selectAllColumns}
              className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Όλα
            </button>
            <span className="text-[var(--border-default)]">·</span>
            <button
              type="button"
              onClick={resetDefaultColumns}
              className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Προεπιλογή
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {EXPORT_COLUMNS.map((col) => {
            const locked = employerMode && col.financial
            const checked = !locked && activeSelection.includes(col.key)
            return (
              <button
                key={col.key}
                type="button"
                role="checkbox"
                aria-checked={checked}
                aria-disabled={locked}
                disabled={locked}
                onClick={() => toggleColumn(col.key)}
                className={cn(
                  'flex min-h-11 items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium transition-colors sm:min-h-10',
                  locked
                    ? 'cursor-not-allowed bg-[var(--bg-subtle)] text-[var(--text-muted)] opacity-60'
                    : checked
                      ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
              >
                <span className="grid size-4 shrink-0 place-items-center">
                  {locked ? (
                    <Lock weight="regular" size={14} aria-hidden />
                  ) : checked ? (
                    <Check weight="bold" size={14} aria-hidden />
                  ) : (
                    <span className="size-3 rounded-[4px] border border-current opacity-45" />
                  )}
                </span>
                <span className="min-w-0 truncate">{col.label}</span>
              </button>
            )
          })}
        </div>

        {effectiveColumns.length === 0 ? (
          <p className="text-xs text-[var(--negative)]">Επίλεξε τουλάχιστον μία στήλη.</p>
        ) : null}
      </div>

      {/* 5. Live Mini-Preview Summary */}
      <div className="flex items-start gap-2.5 rounded-xl bg-[var(--bg-subtle)] px-3.5 py-2.5 text-xs">
        {isFetching ? (
          <>
            <SpinnerGap weight="regular" size={16} className="mt-0.5 shrink-0 animate-spin text-[var(--text-muted)]" aria-hidden />
            <span className="text-[var(--text-secondary)]">Φόρτωση καταχωρήσεων…</span>
          </>
        ) : hasError ? (
          <>
            <WarningCircle weight="regular" size={16} className="mt-0.5 shrink-0 text-[var(--negative)]" aria-hidden />
            <span className="text-[var(--negative)]">
              Αποτυχία φόρτωσης δεδομένων. Κλείσε και ξαναδοκίμασε.
            </span>
          </>
        ) : (
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="tabular-nums text-[var(--text-primary)]">
              <span className={cn('font-semibold', currentEntries.length === 0 && 'text-[var(--warning)]')}>
                {entryCountLabel(currentEntries.length)}
              </span>
              <span className="text-[var(--text-secondary)]"> · 2 φύλλα (Σύνοψη + Αναλυτικά)</span>
              {compare ? (
                <span className="text-[var(--text-secondary)]">
                  {' '}
                  · Προηγ.: {previousEntries.length}
                </span>
              ) : null}
            </div>
            <div className="truncate tabular-nums text-[var(--text-muted)]">
              {buildExportFilename(period.fileKey, employerMode)}
            </div>
          </div>
        )}
      </div>

      {/* 6. Download Action */}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={onClose}
          disabled={isExporting}
          className="btn-secondary min-h-11 px-4 text-sm font-medium disabled:opacity-50"
        >
          Ακύρωση
        </button>
        <button
          type="button"
          onClick={() => void handleDownload()}
          disabled={isFetching || hasError || isExporting || effectiveColumns.length === 0}
          className="btn-primary inline-flex min-h-11 items-center justify-center gap-2 px-5 text-sm font-medium disabled:opacity-50"
        >
          {isExporting ? (
            <>
              <SpinnerGap weight="regular" size={18} className="animate-spin" aria-hidden />
              Δημιουργία…
            </>
          ) : (
            <>
              <DownloadSimple weight="regular" size={18} aria-hidden />
              Λήψη Excel (.xlsx)
            </>
          )}
        </button>
      </div>
    </div>
  )
}
