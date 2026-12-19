import { useCallback, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Briefcase, Camera, Check, Clock, Confetti, GearSix, Moon, Plus, Receipt, X } from '@phosphor-icons/react'
import { format, parseISO } from 'date-fns'
import { el } from 'date-fns/locale'
import { entryNet, percentDelta } from '../hooks/useAnalytics'
import { useShiftPresets } from '../hooks/useShiftPresets'
import { asNumber } from '../lib/number'
import { clockRangeLabel } from '../lib/shiftDuration'
import type { WorkspaceSettings } from '../hooks/useWorkspaceSettings'
import type { PendingFuelReceipt, ShiftPreset, WorkEntryRow } from '../lib/types'
import { InlineCalendar } from './InlineCalendar'
import { ReceiptScanModal, type ReceiptApplyOptions } from './ReceiptScanModal'
import { TimeWheelField } from './TimeWheelField'
import { Switch } from './ui/switch'
import { DeltaPill } from './ui/DeltaPill'
import { MetricValue } from './ui/MetricValue'

export type EntryDraft = {
  date: string
  platform: string
  daily_wage: string
  tips: string
  hours: string
  km: string
  liters_per_100km: string
  orders: string
  fuel_liters: string
  fuel_price_per_liter: string
  fuel_cost: string
  service_cost: string
  fixed_cost: string
  start_time: string
  end_time: string
  preset_id: string
}

function draftNumber(raw: string) {
  const trimmed = raw.trim()
  if (trimmed === '') return 0
  const n = Number(trimmed)
  return Number.isFinite(n) ? n : 0
}

function hasExtraExpenses(draft: EntryDraft) {
  return (['fuel_price_per_liter', 'fuel_liters', 'service_cost', 'fixed_cost'] as const).some(
    (key) => draftNumber(draft[key]) > 0,
  )
}

function averageHourlyFromCache(rows: Iterable<WorkEntryRow>) {
  let net = 0
  let hours = 0
  let count = 0
  for (const row of rows) {
    count += 1
    net += entryNet(row)
    hours += asNumber(row.hours)
  }
  if (count === 0 || !(hours > 0)) return null
  return net / hours
}

function readCachedAverageHourly(queryClient: ReturnType<typeof useQueryClient>) {
  const snapshots = queryClient.getQueriesData<WorkEntryRow[]>({ queryKey: ['work_entries'] })
  const rows = new Map<string, WorkEntryRow>()
  for (const [, page] of snapshots) {
    if (!page) continue
    for (const row of page) rows.set(row.id, row)
  }
  return averageHourlyFromCache(rows.values())
}

function useCachedAverageHourly() {
  const queryClient = useQueryClient()
  const subscribe = useCallback(
    (onStoreChange: () => void) =>
      queryClient.getQueryCache().subscribe((event) => {
        if (event.query.queryKey[0] !== 'work_entries') return
        if (event.type !== 'added' && event.type !== 'removed' && event.type !== 'updated') return
        if (event.type === 'updated' && event.action.type === 'setState' && !('data' in event.action.state)) {
          return
        }
        onStoreChange()
      }),
    [queryClient],
  )

  return useSyncExternalStore(
    subscribe,
    () => readCachedAverageHourly(queryClient),
    () => null,
  )
}

function LiveShiftPreview({ draft }: { draft: EntryDraft }) {
  const hours = draftNumber(draft.hours)
  const computedFuelExpense = asNumber(draft.fuel_liters) * asNumber(draft.fuel_price_per_liter)
  const statedFuelCost = asNumber(draft.fuel_cost)
  const fuelExpense = computedFuelExpense > 0 ? computedFuelExpense : statedFuelCost
  const net =
    draftNumber(draft.daily_wage) +
    draftNumber(draft.tips) -
    fuelExpense -
    draftNumber(draft.service_cost) -
    draftNumber(draft.fixed_cost)
  const hourly = hours > 0 ? net / hours : 0
  const pace = hours > 0 ? draftNumber(draft.orders) / hours : 0
  const baseline = useCachedAverageHourly()
  const delta = hours > 0 && baseline != null ? percentDelta(hourly, baseline) : null

  return (
    <div className="app-card grid grid-cols-3 gap-3 p-4">
      <div className="min-w-0">
        <div className="text-xs text-[var(--text-secondary)]">Καθαρά Έσοδα</div>
        <div className="mt-1">
          <MetricValue value={net} suffix="€" size="sm" />
        </div>
      </div>
      <div className="min-w-0">
        <div className="text-xs text-[var(--text-secondary)]">Ωρομίσθιο</div>
        <div className="mt-1">
          <MetricValue value={hourly} suffix="€/h" size="sm" />
        </div>
        {delta != null ? (
          <div className="mt-1.5">
            <DeltaPill value={delta} label="vs μ.ό." />
          </div>
        ) : null}
      </div>
      <div className="min-w-0">
        <div className="text-xs text-[var(--text-secondary)]">Ρυθμός</div>
        <div className="mt-1">
          <MetricValue value={pace} suffix="παρ./h" size="sm" />
        </div>
      </div>
    </div>
  )
}

function isZeroValue(value: string) {
  return value.trim() === '0'
}

function useZeroClear(value: string, onChange: (value: string) => void, optional: boolean) {
  const [focused, setFocused] = useState(false)
  const [text, setText] = useState(value)

  return {
    shown: focused ? text : value,
    onFocus: () => {
      setFocused(true)
      setText(isZeroValue(value) ? '' : value)
    },
    onBlur: () => {
      setFocused(false)
      if (text.trim() !== '') return
      const restored = optional ? '' : '0'
      setText(restored)
      if (value !== restored) onChange(restored)
    },
    onValueChange: (next: string) => {
      setText(next)
      onChange(next)
    },
  }
}
function DeskField({
  label,
  value,
  suffix,
  hint,
  inputMode = 'decimal',
  optional = false,
  onChange,
}: {
  label: string
  value: string
  suffix?: string
  hint?: string | null
  inputMode?: 'decimal' | 'numeric' | 'text'
  optional?: boolean
  onChange: (value: string) => void
}) {
  const numeric = inputMode !== 'text'
  const field = useZeroClear(value, onChange, optional)
  return (
    <label className="grid gap-1">
      <span className="text-xs text-[var(--text-secondary)]">{label}</span>
      <span className="flex min-h-9 items-center gap-2 rounded-xl bg-[var(--bg-subtle)] px-3">
        <input
          value={numeric ? field.shown : value}
          aria-label={label}
          inputMode={inputMode}
          placeholder={numeric ? (optional ? 'Προαιρετικό' : '0') : undefined}
          onFocus={numeric ? field.onFocus : undefined}
          onBlur={numeric ? field.onBlur : undefined}
          onChange={(event) => {
            const next = inputMode === 'text' ? event.target.value : event.target.value.replace(',', '.')
            if (numeric) field.onValueChange(next)
            else onChange(next)
          }}
          className={`w-full min-w-0 bg-transparent py-2 text-base text-[var(--text-primary)] tabular-nums outline-none placeholder:text-[var(--text-muted)] md:text-sm ${inputMode === 'text' ? 'text-left' : 'text-right'}`}
        />
        {suffix ? <span className="shrink-0 text-xs text-[var(--text-muted)]">{suffix}</span> : null}
      </span>
      {hint ? <span className="text-[11px] text-[var(--text-muted)]">{hint}</span> : null}
    </label>
  )
}

function FormSection({
  title,
  action,
  children,
}: {
  title: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="app-card p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="text-xs font-medium tracking-[0.14em] text-[var(--text-muted)]">{title}</div>
        {action}
      </div>
      {children}
    </section>
  )
}

function PendingReceiptsStrip({
  receipts,
  onRemove,
}: {
  receipts: readonly PendingFuelReceipt[]
  onRemove?: (clientId: string) => void
}) {
  if (receipts.length === 0) return null
  return (
    <div className="flex flex-wrap gap-2" aria-label="Σαρωμένες αποδείξεις">
      {receipts.map((receipt) => {
        const station = receipt.station_brand || receipt.station_name || 'Απόδειξη καυσίμων'
        const litersText = new Intl.NumberFormat('el-GR', {
          maximumFractionDigits: 2,
        }).format(asNumber(receipt.liters))
        return (
          <div
            key={receipt.clientId}
            className="inline-flex max-w-full items-center gap-1.5 rounded-xl bg-[var(--bg-subtle)] py-1 pl-2.5 pr-1 text-xs text-[var(--text-primary)]"
          >
            <Receipt weight="regular" size={14} className="shrink-0 text-[var(--text-muted)]" aria-hidden />
            <span className="truncate font-medium">{station}</span>
            <span className="shrink-0 text-[var(--text-secondary)] tabular-nums">
              · {litersText} L · {money(asNumber(receipt.total_amount))} €
            </span>
            {onRemove ? (
              <button
                type="button"
                aria-label={`Αφαίρεση απόδειξης ${station}`}
                onClick={() => onRemove(receipt.clientId)}
                className="grid size-7 shrink-0 place-items-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
              >
                <X weight="regular" size={13} aria-hidden />
              </button>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
function ExtrasToggle({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onClick}
      className="flex items-center gap-1.5 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
    >
      <Plus
        size={14}
        aria-hidden
        className={open ? 'rotate-45 transition-transform duration-200' : 'transition-transform duration-200'}
      />
      Περισσότερα έξοδα οχήματος / service
    </button>
  )
}

function money(n: number) {
  return new Intl.NumberFormat('el-GR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n)
}

function dateLabel(iso: string) {
  const parsed = parseISO(iso)
  if (Number.isNaN(parsed.getTime())) return iso || 'Επιλογή'
  return format(parsed, 'd MMM yyyy', { locale: el })
}

function wageHint(
  editing: boolean,
  wageTouched: boolean,
  holiday: boolean,
  settings: WorkspaceSettings | null | undefined,
) {
  if (editing || wageTouched) return 'Χειροκίνητα'
  const base = asNumber(settings?.default_hourly_rate)
  const holidayRate = asNumber(settings?.holiday_hourly_rate)
  const allowance = asNumber(settings?.default_fuel_allowance)
  const rate = holiday && holidayRate > 0 ? holidayRate : base
  if (!(rate > 0 || allowance > 0)) return null
  return `Αυτόματα · ${money(rate)} €/h + ${money(allowance)} € καύσιμα`
}

function FormRow({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string | null
  children: ReactNode
}) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3 px-4 py-2">
      <div className="min-w-0">
        <div className="text-sm text-[var(--text-primary)]">{label}</div>
        {hint ? <div className="mt-0.5 text-xs text-[var(--text-secondary)]">{hint}</div> : null}
      </div>
      {children}
    </div>
  )
}

function PillInput({
  value,
  label,
  suffix,
  inputMode = 'decimal',
  optional = false,
  onChange,
}: {
  value: string
  label: string
  suffix?: string
  inputMode?: 'decimal' | 'numeric' | 'text'
  optional?: boolean
  onChange: (value: string) => void
}) {
  const numeric = inputMode !== 'text'
  const field = useZeroClear(value, onChange, optional)
  return (
    <span className="inline-flex min-h-9 max-w-[55%] items-center gap-1 rounded-xl bg-[var(--bg-subtle)] px-3 py-1.5">
      <input
        value={numeric ? field.shown : value}
        aria-label={label}
        inputMode={inputMode}
        placeholder={numeric ? (optional ? 'Προαιρετικό' : '0') : undefined}
        onFocus={numeric ? field.onFocus : undefined}
        onBlur={numeric ? field.onBlur : undefined}
        onChange={(event) => {
          const next = inputMode === 'text' ? event.target.value : event.target.value.replace(',', '.')
          if (numeric) field.onValueChange(next)
          else onChange(next)
        }}
        className="w-24 min-w-0 bg-transparent text-right text-base text-[var(--text-primary)] tabular-nums outline-none placeholder:text-[var(--text-muted)]"
      />
      {suffix ? <span className="text-xs text-[var(--text-muted)]">{suffix}</span> : null}
    </span>
  )
}

const DAY_TILES = [
  ['normal', 'Κανονική', Briefcase],
  ['holiday', 'Αργία', Confetti],
  ['off', 'Ρεπό', Moon],
] as const

function hoursShort(value: unknown) {
  const n = asNumber(value)
  if (!(n > 0)) return ''
  return `${new Intl.NumberFormat('el-GR', { maximumFractionDigits: 2 }).format(n)}h`
}

function PresetPicker({
  selectedId,
  onApply,
  onClear,
}: {
  selectedId: string
  onApply: (preset: ShiftPreset) => void
  onClear: () => void
}) {
  const { query, presets, isLoading } = useShiftPresets()

  if (isLoading) {
    return (
      <div className="space-y-2" aria-hidden>
        <div className="h-4 w-28 animate-pulse rounded bg-[var(--bg-subtle)]" />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <div className="h-14 animate-pulse rounded-xl bg-[var(--bg-subtle)]" />
          <div className="h-14 animate-pulse rounded-xl bg-[var(--bg-subtle)]" />
          <div className="hidden h-14 animate-pulse rounded-xl bg-[var(--bg-subtle)] sm:block" />
        </div>
      </div>
    )
  }

  if (query.isError || presets.length === 0) {
    return (
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-[var(--text-secondary)]">Γρήγορο ωράριο</span>
        <Link
          to="/settings#shift-presets"
          className="inline-flex min-h-11 -my-2 items-center gap-1 text-xs font-medium text-[var(--text-secondary)] underline-offset-2 hover:text-[var(--text-primary)] hover:underline md:min-h-9 md:-my-1.5"
        >
          <GearSix weight="regular" size={14} aria-hidden />
          Προσθήκη βαρδιών
        </Link>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-[var(--text-secondary)]">Γρήγορο ωράριο</span>
        <Link
          to="/settings#shift-presets"
          className="inline-flex min-h-11 -my-2 items-center gap-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] md:min-h-9 md:-my-1.5"
        >
          <GearSix weight="regular" size={14} aria-hidden />
          Διαχείριση
        </Link>
      </div>
      <div
        className="grid grid-cols-2 gap-2 sm:grid-cols-3"
        role="group"
        aria-label="Προαποθηκευμένες βάρδιες"
      >
        {presets.map((preset) => {
          const active = preset.id === selectedId
          const range = clockRangeLabel(preset.start_time, preset.end_time)
          const duration = hoursShort(preset.duration_hours)
          const meta = [range, duration].filter(Boolean).join(' · ')
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={active}
              onClick={() => (active ? onClear() : onApply(preset))}
              className={
                active
                  ? 'flex min-h-14 flex-col items-start justify-center gap-0.5 rounded-xl border border-[var(--accent-primary)] bg-[var(--bg-subtle)] px-3 py-2 text-left text-[var(--text-primary)] transition-colors'
                  : 'flex min-h-14 flex-col items-start justify-center gap-0.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-left text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
              }
            >
              <span className="flex w-full min-w-0 items-center gap-1.5">
                {preset.color ? (
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: preset.color }}
                    aria-hidden
                  />
                ) : null}
                <span
                  className={
                    active
                      ? 'truncate text-sm font-semibold text-[var(--text-primary)]'
                      : 'truncate text-sm font-medium text-[var(--text-primary)]'
                  }
                >
                  {preset.name}
                </span>
              </span>
              {meta ? (
                <span className="w-full truncate text-xs text-[var(--text-secondary)] tabular-nums">
                  {meta}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function ShiftEntryForm({
  editing,
  draft,
  pendingReceipts = [],
  dayKind,
  wageTouched,
  settings,
  saving,
  fuelPriceRequest,
  onClose,
  onSave,
  onShiftMode,
  onDayKind,
  onHoliday,
  onChange,
  onApplyPreset,
  onClearPreset,
  onApplyReceipt,
  onRemovePendingReceipt,
}: {
  editing: boolean
  draft: EntryDraft
  pendingReceipts?: readonly PendingFuelReceipt[]
  dayKind: 'normal' | 'holiday' | 'off'
  wageTouched: boolean
  settings: WorkspaceSettings | null | undefined
  saving: boolean
  fuelPriceRequest: number
  onClose: () => void
  onSave: () => void
  onShiftMode: (mode: 'shift' | 'off') => void
  onDayKind: (kind: 'normal' | 'holiday' | 'off') => void
  onHoliday: (holiday: boolean) => void
  onChange: (key: keyof EntryDraft, value: string) => void
  onApplyPreset: (preset: ShiftPreset) => void
  onClearPreset: () => void
  onApplyReceipt?: (receipt: PendingFuelReceipt, options: ReceiptApplyOptions) => void
  onRemovePendingReceipt?: (clientId: string) => void
}) {
  const [dateOpen, setDateOpen] = useState(false)
  const [scanOpen, setScanOpen] = useState(false)
  const [extrasOpen, setExtrasOpen] = useState(() => editing && hasExtraExpenses(draft))
  const [isTimeExpanded, setIsTimeExpanded] = useState(false)
  const [seenPresetId, setSeenPresetId] = useState(draft.preset_id)
  if (draft.preset_id !== seenPresetId) {
    setSeenPresetId(draft.preset_id)
    setIsTimeExpanded(false)
  }
  const expenseSignature = [
    draft.fuel_price_per_liter,
    draft.fuel_liters,
    draft.service_cost,
    draft.fixed_cost,
  ].join('\0')
  const [seenExpenseSignature, setSeenExpenseSignature] = useState(expenseSignature)
  const [seenFuelPriceRequest, setSeenFuelPriceRequest] = useState(fuelPriceRequest)
  if (expenseSignature !== seenExpenseSignature) {
    setSeenExpenseSignature(expenseSignature)
    if (hasExtraExpenses(draft)) setExtrasOpen(true)
  }
  if (fuelPriceRequest !== seenFuelPriceRequest) {
    setSeenFuelPriceRequest(fuelPriceRequest)
    if (fuelPriceRequest > 0) setExtrasOpen(true)
  }
  const onShift = dayKind !== 'off'
  const ready = entryDraftReady(draft) && !saving
  const hasExistingFuel =
    asNumber(draft.fuel_liters) > 0 ||
    asNumber(draft.fuel_cost) > 0 ||
    pendingReceipts.length > 0
  const holidayRate = asNumber(settings?.holiday_hourly_rate)
  const clockRange = clockRangeLabel(draft.start_time, draft.end_time)
  const hasPresetClock = Boolean(draft.preset_id) && Boolean(clockRange)
  const timeCollapsed = hasPresetClock && !isTimeExpanded
  const draftHoursLabel = hoursShort(draft.hours)

  function handleApplyPreset(preset: ShiftPreset) {
    setIsTimeExpanded(false)
    onApplyPreset(preset)
  }

  function handleClearPreset() {
    setIsTimeExpanded(false)
    onClearPreset()
  }

  return (
    <>
    <div className="flex min-h-0 flex-1 flex-col bg-[var(--bg-canvas)] md:hidden">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-[var(--border-default)] bg-[var(--bg-canvas)] px-2 py-2">
        <button
          type="button"
          onClick={onClose}
          aria-label="Κλείσιμο"
          className="grid size-11 shrink-0 place-items-center rounded-full text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
        >
          <X weight="regular" size={20} aria-hidden />
        </button>
        <div
          role="group"
          aria-label="Τύπος ημέρας"
          className="mx-auto flex min-w-0 rounded-full bg-[var(--bg-subtle)] p-1"
        >
          {(
            [
              ['shift', 'Βάρδια'],
              ['off', 'Ρεπό'],
            ] as const
          ).map(([id, label]) => {
            const active = id === 'shift' ? onShift : !onShift
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => onShiftMode(id)}
                className={
                  active
                    ? 'min-h-9 min-w-20 rounded-full bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--text-primary)] shadow-[var(--shadow)]'
                    : 'min-h-9 min-w-20 rounded-full px-4 text-sm text-[var(--text-secondary)]'
                }
              >
                {label}
              </button>
            )
          })}
        </div>
        <button
          type="button"
          onClick={onSave}
          disabled={!ready}
          aria-label={onShift ? 'Αποθήκευση' : editing ? 'Ενημέρωση Ρεπό' : 'Καταχώρηση Ρεπό'}
          className={
            onShift
              ? ready
                ? 'grid size-11 shrink-0 place-items-center rounded-full bg-[var(--accent-primary)] text-[var(--bg-surface)]'
                : 'grid size-11 shrink-0 place-items-center rounded-full bg-[var(--bg-subtle)] text-[var(--text-muted)]'
              : ready
                ? 'h-11 shrink-0 rounded-full bg-[var(--accent-primary)] px-3 text-xs font-medium text-[var(--bg-surface)]'
                : 'h-11 shrink-0 rounded-full bg-[var(--bg-subtle)] px-3 text-xs font-medium text-[var(--text-muted)]'
          }
        >
          {onShift ? (
            <Check weight="bold" size={20} aria-hidden />
          ) : editing ? (
            'Ενημέρωση Ρεπό'
          ) : (
            'Καταχώρηση Ρεπό'
          )}
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
        <section className="overflow-hidden rounded-2xl bg-[var(--bg-surface)] shadow-[var(--shadow)]">
          <div className="divide-y divide-[var(--border-default)]">
            <div className="flex min-h-11 items-center justify-between gap-3 px-4 py-2">
              <span className="text-sm text-[var(--text-primary)]">Ημερομηνία</span>
              <button
                type="button"
                aria-expanded={dateOpen}
                onClick={() => setDateOpen((open) => !open)}
                className="rounded-xl bg-[var(--bg-subtle)] px-3 py-1.5 text-sm text-[var(--text-primary)] tabular-nums"
              >
                {dateLabel(draft.date)}
              </button>
            </div>
            {dateOpen ? (
              <InlineCalendar
                value={draft.date}
                onSelect={(iso) => {
                  onChange('date', iso)
                  setDateOpen(false)
                }}
              />
            ) : null}
            {onShift ? (
              <FormRow label="Κατάστημα / Πλατφόρμα">
                <PillInput
                  label="Κατάστημα / Πλατφόρμα"
                  value={draft.platform}
                  inputMode="text"
                  onChange={(value) => onChange('platform', value)}
                />
              </FormRow>
            ) : null}
            {onShift ? (
              <FormRow
                label="Αργία"
                hint={
                  holidayRate > 0
                    ? `Ωρομίσθιο αργίας ${money(holidayRate)} €/h`
                    : 'Χωρίς ξεχωριστό ωρομίσθιο αργίας'
                }
              >
                <Switch
                  checked={dayKind === 'holiday'}
                  onCheckedChange={onHoliday}
                  aria-label="Αργία"
                />
              </FormRow>
            ) : null}
            {onShift ? (
              <div className="px-4 py-3">
                <PresetPicker
                  selectedId={draft.preset_id}
                  onApply={handleApplyPreset}
                  onClear={handleClearPreset}
                />
              </div>
            ) : null}
            {onShift && timeCollapsed ? (
              <div className="flex min-h-11 items-center justify-between gap-3 px-4 py-2">
                <div className="min-w-0">
                  <div className="text-sm text-[var(--text-primary)]">Ωράριο</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--text-secondary)] tabular-nums">
                    <Clock weight="regular" size={14} className="shrink-0 text-[var(--text-muted)]" aria-hidden />
                    <span>
                      {clockRange}
                      {draftHoursLabel ? ` · ${draftHoursLabel}` : ''}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsTimeExpanded(true)}
                  className="min-h-11 shrink-0 rounded-xl bg-[var(--bg-subtle)] px-3 text-xs font-medium text-[var(--text-primary)]"
                >
                  Αλλαγή
                </button>
              </div>
            ) : null}
            {onShift && !timeCollapsed ? (
              <div className="grid gap-2 px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm text-[var(--text-primary)]">Ώρα έναρξης</span>
                  {hasPresetClock ? (
                    <button
                      type="button"
                      onClick={() => setIsTimeExpanded(false)}
                      className="min-h-11 -my-2 px-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      Σύμπτυξη
                    </button>
                  ) : null}
                </div>
                <TimeWheelField
                  label="Ώρα έναρξης"
                  value={draft.start_time}
                  onChange={(value) => onChange('start_time', value)}
                />
              </div>
            ) : null}
            {onShift && !timeCollapsed ? (
              <div className="grid gap-2 px-4 py-3">
                <span className="text-sm text-[var(--text-primary)]">Ώρα λήξης</span>
                <TimeWheelField
                  label="Ώρα λήξης"
                  value={draft.end_time}
                  onChange={(value) => onChange('end_time', value)}
                />
              </div>
            ) : null}
            {onShift ? (
              <FormRow label="Ώρες">
                <PillInput
                  label="Ώρες"
                  value={draft.hours}
                  suffix="h"
                  onChange={(value) => onChange('hours', value)}
                />
              </FormRow>
            ) : null}
            {onShift ? (
              <FormRow label="Παραγγελίες">
                <PillInput
                  label="Παραγγελίες"
                  value={draft.orders}
                  inputMode="numeric"
                  onChange={(value) => onChange('orders', value)}
                />
              </FormRow>
            ) : null}
          </div>
        </section>

        {onShift ? (
          <>
          <section className="overflow-hidden rounded-2xl bg-[var(--bg-surface)] shadow-[var(--shadow)]">
            <div className="divide-y divide-[var(--border-default)]">
              <FormRow
                label="Ημερομίσθιο"
                hint={wageHint(editing, wageTouched, dayKind === 'holiday', settings)}
              >
                <PillInput
                  label="Ημερομίσθιο"
                  value={draft.daily_wage}
                  suffix="€"
                  onChange={(value) => onChange('daily_wage', value)}
                />
              </FormRow>
              <FormRow label="Tips">
                <PillInput
                  label="Tips"
                  value={draft.tips}
                  suffix="€"
                  onChange={(value) => onChange('tips', value)}
                />
              </FormRow>
              <FormRow label="Καύσιμα (€)">
                <PillInput
                  label="Καύσιμα (€)"
                  value={draft.fuel_cost}
                  suffix="€"
                  optional
                  onChange={(value) => onChange('fuel_cost', value)}
                />
              </FormRow>
              {onApplyReceipt ? (
                <div className="space-y-2 px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() => setScanOpen(true)}
                    className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--bg-subtle)] px-3 text-sm font-medium text-[var(--text-primary)] hover:opacity-90"
                  >
                    <Camera weight="regular" size={18} aria-hidden />
                    {pendingReceipts.length > 0
                      ? 'Σάρωση επιπλέον απόδειξης'
                      : 'Σάρωση απόδειξης καυσίμων'}
                  </button>
                  <PendingReceiptsStrip
                    receipts={pendingReceipts}
                    onRemove={onRemovePendingReceipt}
                  />
                </div>
              ) : null}
              <FormRow label="Χιλιόμετρα (km)">
                <PillInput
                  label="Χιλιόμετρα (km)"
                  value={draft.km}
                  suffix="km"
                  onChange={(value) => onChange('km', value)}
                />
              </FormRow>
              <FormRow label="Λίτρα / 100 km">
                <PillInput
                  label="Λίτρα / 100 km"
                  value={draft.liters_per_100km}
                  suffix="L"
                  onChange={(value) => onChange('liters_per_100km', value)}
                />
              </FormRow>
              <div className="px-4 py-3">
                <ExtrasToggle open={extrasOpen} onClick={() => setExtrasOpen((open) => !open)} />
                {extrasOpen ? (
                  <div className="mt-2 divide-y divide-[var(--border-default)]">
                    <FormRow label="Τιμή λίτρου (€/L)">
                      <PillInput
                        label="Τιμή λίτρου (€/L)"
                        value={draft.fuel_price_per_liter}
                        suffix="€/L"
                        onChange={(value) => onChange('fuel_price_per_liter', value)}
                      />
                    </FormRow>
                    <FormRow label="Λίτρα (L)">
                      <PillInput
                        label="Λίτρα (L)"
                        value={draft.fuel_liters}
                        suffix="L"
                        onChange={(value) => onChange('fuel_liters', value)}
                      />
                    </FormRow>
                    <FormRow label="Έξοδα Service (€)">
                      <PillInput
                        label="Έξοδα Service (€)"
                        value={draft.service_cost}
                        suffix="€"
                        onChange={(value) => onChange('service_cost', value)}
                      />
                    </FormRow>
                    <FormRow label="Πάγια Έξοδα (€)">
                      <PillInput
                        label="Πάγια Έξοδα (€)"
                        value={draft.fixed_cost}
                        suffix="€"
                        onChange={(value) => onChange('fixed_cost', value)}
                      />
                    </FormRow>
                  </div>
                ) : null}
              </div>
            </div>
          </section>
          <LiveShiftPreview draft={draft} />
          </>
        ) : null}
      </div>
    </div>

    <div className="hidden md:flex md:min-h-0 md:flex-auto md:flex-col">
      <div className={editing ? 'min-h-0 flex-auto space-y-4 overflow-y-auto pr-1' : 'space-y-4'}>
        <div className="grid grid-cols-3 gap-2.5" role="group" aria-label="Τύπος ημέρας">
          {DAY_TILES.map(([id, label, Icon]) => {
            const active = dayKind === id
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => onDayKind(id)}
                className={
                  active
                    ? 'grid min-h-16 place-items-center gap-1 rounded-xl border border-[var(--accent-primary)] bg-[var(--bg-subtle)] px-2 py-3 text-sm font-semibold text-[var(--text-primary)]'
                    : 'grid min-h-16 place-items-center gap-1 rounded-xl border border-transparent bg-[var(--bg-surface)] px-2 py-3 text-sm text-[var(--text-secondary)] shadow-[var(--shadow)]'
                }
              >
                <Icon weight={active ? 'fill' : 'regular'} size={18} aria-hidden />
                {label}
              </button>
            )
          })}
        </div>

        <FormSection title="ΒΑΣΙΚΑ ΒΑΡΔΙΑΣ">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className={onShift ? 'grid gap-1' : 'grid gap-1 sm:col-span-2'}>
              <span className="text-xs text-[var(--text-secondary)]">Ημερομηνία</span>
              <button
                type="button"
                aria-expanded={dateOpen}
                onClick={() => setDateOpen((open) => !open)}
                className="flex min-h-9 w-full items-center rounded-xl bg-[var(--bg-subtle)] px-3 py-2 text-left text-sm text-[var(--text-primary)] tabular-nums"
              >
                {dateLabel(draft.date)}
              </button>
            </div>
            {onShift ? (
              <DeskField
                label="Κατάστημα / Πλατφόρμα"
                value={draft.platform}
                inputMode="text"
                onChange={(value) => onChange('platform', value)}
              />
            ) : null}
            {dateOpen ? (
              <div className="sm:col-span-2">
                <InlineCalendar
                  value={draft.date}
                  onSelect={(iso) => {
                    onChange('date', iso)
                    setDateOpen(false)
                  }}
                />
              </div>
            ) : null}
            {onShift ? (
              <div className="border-t border-[var(--border-default)] pt-3 sm:col-span-2">
                <PresetPicker
                  selectedId={draft.preset_id}
                  onApply={handleApplyPreset}
                  onClear={handleClearPreset}
                />
              </div>
            ) : null}
            {onShift && timeCollapsed ? (
              <div className="flex min-h-11 items-center justify-between gap-3 rounded-xl bg-[var(--bg-subtle)] px-3 py-2 sm:col-span-2">
                <div className="flex min-w-0 items-center gap-2 text-sm text-[var(--text-primary)] tabular-nums">
                  <Clock weight="regular" size={16} className="shrink-0 text-[var(--text-secondary)]" aria-hidden />
                  <span className="truncate font-medium">{clockRange}</span>
                  {draftHoursLabel ? (
                    <span className="shrink-0 text-xs text-[var(--text-secondary)]">· {draftHoursLabel}</span>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => setIsTimeExpanded(true)}
                  className="min-h-9 shrink-0 rounded-lg px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                >
                  Αλλαγή ωραρίου
                </button>
              </div>
            ) : null}
            {onShift && !timeCollapsed ? (
              <>
                <div className="grid gap-1 self-start">
                  <span className="text-xs text-[var(--text-secondary)]">Ώρα έναρξης</span>
                  <TimeWheelField
                    label="Ώρα έναρξης"
                    value={draft.start_time}
                    onChange={(value) => onChange('start_time', value)}
                  />
                </div>
                <div className="grid gap-1 self-start">
                  <span className="text-xs text-[var(--text-secondary)]">Ώρα λήξης</span>
                  <TimeWheelField
                    label="Ώρα λήξης"
                    value={draft.end_time}
                    onChange={(value) => onChange('end_time', value)}
                  />
                </div>
                {hasPresetClock ? (
                  <div className="-mt-1 flex justify-end sm:col-span-2">
                    <button
                      type="button"
                      onClick={() => setIsTimeExpanded(false)}
                      className="min-h-9 rounded-lg px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                    >
                      Σύμπτυξη ωραρίου
                    </button>
                  </div>
                ) : null}
              </>
            ) : null}
            {onShift ? (
              <DeskField
                label="Ώρες"
                value={draft.hours}
                suffix="h"
                onChange={(value) => onChange('hours', value)}
              />
            ) : null}
            {onShift ? (
              <DeskField
                label="Παραγγελίες"
                value={draft.orders}
                inputMode="numeric"
                onChange={(value) => onChange('orders', value)}
              />
            ) : null}
          </div>
        </FormSection>

        {onShift ? (
          <>
            <FormSection title="ΕΣΟΔΑ">
              <div className="grid gap-3 sm:grid-cols-2">
                <DeskField
                  label="Ημερομίσθιο"
                  value={draft.daily_wage}
                  suffix="€"
                  hint={wageHint(editing, wageTouched, dayKind === 'holiday', settings)}
                  onChange={(value) => onChange('daily_wage', value)}
                />
                <DeskField
                  label="Tips"
                  value={draft.tips}
                  suffix="€"
                  onChange={(value) => onChange('tips', value)}
                />
              </div>
            </FormSection>

            <FormSection
              title="ΟΧΗΜΑ & ΕΞΟΔΑ"
              action={
                onApplyReceipt ? (
                  <button
                    type="button"
                    onClick={() => setScanOpen(true)}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[var(--bg-subtle)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--accent-primary)] hover:text-[var(--accent-primary-fg)]"
                  >
                    <Camera weight="regular" size={15} aria-hidden />
                    {pendingReceipts.length > 0
                      ? 'Νέα απόδειξη'
                      : 'Σάρωση απόδειξης'}
                  </button>
                ) : null
              }
            >
              {pendingReceipts.length > 0 ? (
                <div className="mb-3">
                  <PendingReceiptsStrip
                    receipts={pendingReceipts}
                    onRemove={onRemovePendingReceipt}
                  />
                </div>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-2">
                <DeskField
                  label="Χιλιόμετρα (km)"
                  value={draft.km}
                  suffix="km"
                  onChange={(value) => onChange('km', value)}
                />
                <DeskField
                  label="Λίτρα / 100 km"
                  value={draft.liters_per_100km}
                  suffix="L"
                  onChange={(value) => onChange('liters_per_100km', value)}
                />
                <DeskField
                  label="Καύσιμα (€)"
                  value={draft.fuel_cost}
                  suffix="€"
                  optional
                  onChange={(value) => onChange('fuel_cost', value)}
                />
              </div>
              <div className="mt-3">
                <ExtrasToggle open={extrasOpen} onClick={() => setExtrasOpen((open) => !open)} />
                {extrasOpen ? (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <DeskField
                      label="Τιμή λίτρου (€/L)"
                      value={draft.fuel_price_per_liter}
                      suffix="€/L"
                      onChange={(value) => onChange('fuel_price_per_liter', value)}
                    />
                    <DeskField
                      label="Λίτρα (L)"
                      value={draft.fuel_liters}
                      suffix="L"
                      onChange={(value) => onChange('fuel_liters', value)}
                    />
                    <DeskField
                      label="Έξοδα Service (€)"
                      value={draft.service_cost}
                      suffix="€"
                      onChange={(value) => onChange('service_cost', value)}
                    />
                    <DeskField
                      label="Πάγια Έξοδα (€)"
                      value={draft.fixed_cost}
                      suffix="€"
                      onChange={(value) => onChange('fixed_cost', value)}
                    />
                  </div>
                ) : null}
              </div>
            </FormSection>

            <LiveShiftPreview draft={draft} />
          </>
        ) : null}
      </div>

      <div
        className={
          editing
            ? 'mt-4 flex shrink-0 items-center justify-end gap-2 border-t border-[var(--border-default)] pt-4'
            : 'mt-4 flex items-center justify-end gap-2'
        }
      >
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg bg-[var(--bg-subtle)] px-3 py-2 text-sm shadow-[var(--shadow)] hover:bg-[var(--bg-subtle)]"
        >
          Ακύρωση
        </button>
        <button
          type="button"
          onClick={onSave}
          disabled={!ready}
          className="btn-primary px-4 py-2 text-sm font-medium disabled:opacity-60"
        >
          {onShift ? 'Αποθήκευση' : editing ? 'Ενημέρωση Ρεπό' : 'Καταχώρηση Ρεπό'}
        </button>
      </div>
    </div>

    {onApplyReceipt ? (
      <ReceiptScanModal
        open={scanOpen}
        onOpenChange={setScanOpen}
        currentShiftDate={draft.date}
        hasExistingFuel={hasExistingFuel}
        pendingReceipts={pendingReceipts}
        onApply={onApplyReceipt}
      />
    ) : null}
    </>
  )
}

function entryDraftReady(draft: EntryDraft) {
  const parsed = parseISO(draft.date)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date) || Number.isNaN(parsed.getTime())) return false
  const numeric: (keyof EntryDraft)[] = [
    'daily_wage',
    'tips',
    'hours',
    'km',
    'liters_per_100km',
    'orders',
    'fuel_liters',
    'fuel_price_per_liter',
    'service_cost',
    'fixed_cost',
  ]
  for (const key of numeric) {
    const raw = draft[key].trim()
    if (raw === '') continue
    const n = Number(raw)
    if (!Number.isFinite(n) || n < 0) return false
  }
  const fuel = draft.fuel_cost.trim()
  if (fuel !== '') {
    const n = Number(fuel)
    if (!Number.isFinite(n) || n < 0) return false
  }
  return true
}
