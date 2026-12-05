import { useState, type ReactNode } from 'react'
import { Briefcase, Check, Confetti, Moon, X } from '@phosphor-icons/react'
import { format, parseISO } from 'date-fns'
import { el } from 'date-fns/locale'
import type { WorkspaceSettings } from '../hooks/useWorkspaceSettings'
import { InlineCalendar } from './InlineCalendar'
import { Switch } from './ui/switch'

export type EntryDraft = {
  date: string
  platform: string
  daily_wage: string
  tips: string
  hours: string
  km: string
  orders: string
  fuel_liters: string
  fuel_price_per_liter: string
  fuel_cost: string
  service_cost: string
  fixed_cost: string
}

function settingNumber(value: number | string | null | undefined) {
  const n = Number(value ?? 0)
  return Number.isFinite(n) ? n : 0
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
  const base = settingNumber(settings?.default_hourly_rate)
  const holidayRate = settingNumber(settings?.holiday_hourly_rate)
  const allowance = settingNumber(settings?.default_fuel_allowance)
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
  onChange,
}: {
  value: string
  label: string
  suffix?: string
  inputMode?: 'decimal' | 'numeric' | 'text'
  onChange: (value: string) => void
}) {
  return (
    <span className="inline-flex min-h-9 max-w-[55%] items-center gap-1 rounded-xl bg-[var(--bg-subtle)] px-3 py-1.5">
      <input
        value={value}
        aria-label={label}
        inputMode={inputMode}
        onChange={(event) =>
          onChange(
            inputMode === 'text' ? event.target.value : event.target.value.replace(',', '.'),
          )
        }
        className="w-20 min-w-0 bg-transparent text-right text-sm text-[var(--text-primary)] tabular-nums outline-none"
      />
      {suffix ? <span className="text-xs text-[var(--text-muted)]">{suffix}</span> : null}
    </span>
  )
}

const DESKTOP_GROUPS = [
  {
    title: 'Shift basics',
    fields: [
      ['platform', 'Platform', 'text'],
      ['hours', 'Hours', 'number'],
      ['orders', 'Orders', 'number'],
    ],
  },
  {
    title: 'Earnings',
    fields: [
      ['daily_wage', 'Daily wage', 'number'],
      ['tips', 'Tips', 'number'],
    ],
  },
  {
    title: 'Vehicle & expenses',
    fields: [
      ['km', 'Km', 'number'],
      ['fuel_cost', 'Fuel cost (€)', 'number'],
      ['fuel_price_per_liter', 'Fuel €/L', 'number'],
      ['fuel_liters', 'Fuel liters', 'number'],
      ['service_cost', 'Service cost', 'number'],
      ['fixed_cost', 'Fixed cost', 'number'],
    ],
  },
] as const

const DAY_TILES = [
  ['normal', 'Κανονική', Briefcase],
  ['holiday', 'Αργία', Confetti],
  ['off', 'Ρεπό', Moon],
] as const

export function ShiftEntryForm({
  editing,
  draft,
  dayKind,
  wageTouched,
  settings,
  saving,
  onClose,
  onSave,
  onShiftMode,
  onDayKind,
  onHoliday,
  onChange,
}: {
  editing: boolean
  draft: EntryDraft
  dayKind: 'normal' | 'holiday' | 'off'
  wageTouched: boolean
  settings: WorkspaceSettings | null | undefined
  saving: boolean
  onClose: () => void
  onSave: () => void
  onShiftMode: (mode: 'shift' | 'off') => void
  onDayKind: (kind: 'normal' | 'holiday' | 'off') => void
  onHoliday: (holiday: boolean) => void
  onChange: (key: keyof EntryDraft, value: string) => void
}) {
  const [dateOpen, setDateOpen] = useState(false)
  const [notes, setNotes] = useState('')
  const onShift = dayKind !== 'off'
  const ready = entryDraftReady(draft) && !saving
  const holidayRate = settingNumber(settings?.holiday_hourly_rate)

  const baseRate = settingNumber(settings?.default_hourly_rate)
  const allowance = settingNumber(settings?.default_fuel_allowance)
  const wageRate = dayKind === 'holiday' && holidayRate > 0 ? holidayRate : baseRate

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
          aria-label="Αποθήκευση"
          className={
            ready
              ? 'grid size-11 shrink-0 place-items-center rounded-full bg-[var(--accent-primary)] text-[var(--bg-surface)]'
              : 'grid size-11 shrink-0 place-items-center rounded-full bg-[var(--bg-subtle)] text-[var(--text-muted)]'
          }
        >
          <Check weight="bold" size={20} aria-hidden />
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
            <FormRow label="Πλατφόρμα">
              <PillInput
                label="Πλατφόρμα"
                value={draft.platform}
                inputMode="text"
                onChange={(value) => onChange('platform', value)}
              />
            </FormRow>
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
              <FormRow label="Ώρες">
                <PillInput
                  label="Ώρες"
                  value={draft.hours}
                  suffix="h"
                  onChange={(value) => onChange('hours', value)}
                />
              </FormRow>
            ) : null}
          </div>
        </section>

        {onShift ? (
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
              <FormRow label="Παραγγελίες">
                <PillInput
                  label="Παραγγελίες"
                  value={draft.orders}
                  inputMode="numeric"
                  onChange={(value) => onChange('orders', value)}
                />
              </FormRow>
              <FormRow label="Καύσιμα">
                <PillInput
                  label="Καύσιμα"
                  value={draft.fuel_cost}
                  suffix="€"
                  onChange={(value) => onChange('fuel_cost', value)}
                />
              </FormRow>
              <FormRow label="Τιμή λίτρου">
                <PillInput
                  label="Τιμή λίτρου"
                  value={draft.fuel_price_per_liter}
                  suffix="€/L"
                  onChange={(value) => onChange('fuel_price_per_liter', value)}
                />
              </FormRow>
              <FormRow label="Λίτρα">
                <PillInput
                  label="Λίτρα"
                  value={draft.fuel_liters}
                  suffix="L"
                  onChange={(value) => onChange('fuel_liters', value)}
                />
              </FormRow>
              <FormRow label="Χιλιόμετρα">
                <PillInput
                  label="Χιλιόμετρα"
                  value={draft.km}
                  suffix="km"
                  onChange={(value) => onChange('km', value)}
                />
              </FormRow>
              <FormRow label="Σέρβις">
                <PillInput
                  label="Σέρβις"
                  value={draft.service_cost}
                  suffix="€"
                  onChange={(value) => onChange('service_cost', value)}
                />
              </FormRow>
              <FormRow label="Πάγια">
                <PillInput
                  label="Πάγια"
                  value={draft.fixed_cost}
                  suffix="€"
                  onChange={(value) => onChange('fixed_cost', value)}
                />
              </FormRow>
            </div>
          </section>
        ) : null}

        <section className="overflow-hidden rounded-2xl bg-[var(--bg-surface)] shadow-[var(--shadow)]">
          <label className="block px-4 py-3">
            <span className="text-sm text-[var(--text-primary)]">Σημειώσεις</span>
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={3}
              placeholder="Προαιρετικά"
              className="mt-2 w-full resize-none bg-transparent text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
            />
          </label>
        </section>
      </div>
    </div>

    <div className="hidden md:block">
      {!editing ? (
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
      ) : null}

      <div className={`${editing ? '' : 'mt-4 '}max-h-[70vh] space-y-4 overflow-auto pr-1`}>
        {DESKTOP_GROUPS.map((group) => (
          <div
            key={group.title}
            className="rounded-2xl bg-[var(--bg-subtle)] p-3 shadow-[var(--shadow)]"
          >
            <div className="mb-3 text-xs font-medium tracking-[0.16em] text-[var(--muted)] uppercase">
              {group.title}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {group.title === 'Shift basics' ? (
                <div className="grid gap-1 sm:col-span-2">
                  <span className="text-xs text-[var(--muted)]">Date</span>
                  <button
                    type="button"
                    aria-expanded={dateOpen}
                    onClick={() => setDateOpen((open) => !open)}
                    className="w-fit rounded-xl bg-[var(--bg-subtle)] px-3 py-1.5 text-sm text-[var(--text-primary)] tabular-nums ring-1 ring-[var(--border)]"
                  >
                    {dateLabel(draft.date)}
                  </button>
                  {dateOpen ? (
                    <InlineCalendar
                      value={draft.date}
                      onSelect={(iso) => {
                        onChange('date', iso)
                        setDateOpen(false)
                      }}
                    />
                  ) : null}
                </div>
              ) : null}
              {group.fields.map(([key, label, type]) => (
                <label key={key} className="grid gap-1 text-xs text-[var(--muted)]">
                  <span>{label}</span>
                  <input
                    type={type}
                    value={draft[key]}
                    min={type === 'number' ? 0 : undefined}
                    step={type === 'number' ? (key === 'orders' ? '1' : 'any') : undefined}
                    placeholder={key === 'fuel_cost' ? 'Optional' : undefined}
                    onChange={(event) => onChange(key, event.target.value)}
                    className={`rounded-md bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--fg)] ring-1 ring-[var(--border)] placeholder:text-[var(--muted2)] focus:bg-[var(--bg-surface)] ${type === 'number' ? 'tabular-nums' : ''}`}
                  />
                  {key === 'daily_wage' && !editing && !wageTouched && (wageRate > 0 || allowance > 0) ? (
                    <span className="text-[11px] text-[var(--muted2)] tabular-nums">
                      Auto · {wageRate.toFixed(2)} €/h + {allowance.toFixed(2)} € fuel
                    </span>
                  ) : null}
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-4 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg bg-[var(--bg-subtle)] px-3 py-2 text-sm shadow-[var(--shadow)] hover:bg-[var(--bg-subtle)]"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onSave}
          disabled={saving}
          className="btn-primary px-4 py-2 text-sm font-medium disabled:opacity-60"
        >
          Save
        </button>
      </div>
    </div>
    </>
  )
}

export function entryDraftReady(draft: EntryDraft) {
  const parsed = parseISO(draft.date)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date) || Number.isNaN(parsed.getTime())) return false
  const numeric: (keyof EntryDraft)[] = [
    'daily_wage',
    'tips',
    'hours',
    'km',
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
