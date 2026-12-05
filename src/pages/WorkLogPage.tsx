import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { CalendarBlank, Funnel, Notebook, Plus } from '@phosphor-icons/react'
import {
  endOfMonth,
  format,
  getISOWeek,
  getISOWeekYear,
  parseISO,
  startOfISOWeek,
  startOfMonth,
} from 'date-fns'
import { el } from 'date-fns/locale'
import { Popover } from 'radix-ui'
import { toast } from 'sonner'
import { MonthWheel } from '../components/MonthWheel'
import { ShiftEntryForm, type EntryDraft } from '../components/ShiftEntryForm'
import { QueryErrorBanner } from '../components/QueryErrorBanner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import type { WorkEntryRow } from '../lib/types'
import { useActiveWorkspaceId } from '../hooks/useActiveWorkspaceId'
import { useDbUserId } from '../hooks/useDbUserId'
import { useWorkEntries } from '../hooks/useWorkEntries'
import {
  useWorkspaceSettings,
  type WorkspaceSettings,
} from '../hooks/useWorkspaceSettings'

function money(n: number) {
  return new Intl.NumberFormat('el-GR', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 2,
  }).format(n)
}

function num(n: number) {
  return new Intl.NumberFormat('el-GR', { maximumFractionDigits: 2 }).format(n)
}

function expenses(e: WorkEntryRow) {
  const fuel = (e.fuel_liters ?? 0) * (e.fuel_price_per_liter ?? 0)
  return fuel + (e.service_cost ?? 0) + (e.fixed_cost ?? 0)
}

type EntryPayload = Omit<WorkEntryRow, 'id' | 'created_at' | 'updated_at'>

const numericDraftFields: { key: keyof EntryDraft; label: string }[] = [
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

function createEmptyDraft(): EntryDraft {
  return {
    date: format(new Date(), 'yyyy-MM-dd'),
    platform: '',
    daily_wage: '0',
    tips: '0',
    hours: '0',
    km: '0',
    orders: '0',
    fuel_liters: '0',
    fuel_price_per_liter: '0',
    fuel_cost: '',
    service_cost: '0',
    fixed_cost: '0',
  }
}

function settingNumber(value: number | string | null | undefined) {
  const n = Number(value ?? 0)
  return Number.isFinite(n) ? n : 0
}

function wageFromHours(
  hoursRaw: string,
  isHoliday: boolean,
  settings: WorkspaceSettings | null | undefined,
) {
  const hours = Number(hoursRaw.trim() === '' ? 0 : hoursRaw)
  if (!Number.isFinite(hours) || hours <= 0) return '0'
  const base = settingNumber(settings?.default_hourly_rate)
  const holiday = settingNumber(settings?.holiday_hourly_rate)
  const allowance = settingNumber(settings?.default_fuel_allowance)
  const rate = isHoliday && holiday > 0 ? holiday : base
  if (!(rate > 0 || allowance > 0)) return null
  return String(Math.round((hours * rate + allowance) * 100) / 100)
}

function litersFromFuelCost(costRaw: string, priceRaw: string) {
  const cost = Number(costRaw)
  const price = Number(priceRaw)
  if (!Number.isFinite(cost) || !Number.isFinite(price) || price <= 0 || cost <= 0 || costRaw.trim() === '') {
    return null
  }
  return String(Math.round((cost / price) * 1000) / 1000)
}

function parseNonNegative(raw: string, label: string): number {
  const trimmed = raw.trim()
  const n = trimmed === '' ? 0 : Number(trimmed)
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`${label} must be a number greater than or equal to 0`)
  }
  return n
}

export function WorkLogPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const createRequested = Boolean(
    (location.state as { create?: boolean } | null)?.create,
  )
  const [filterDate, setFilterDate] = useState(() => format(new Date(), 'yyyy-MM-dd'))
  const [monthOpen, setMonthOpen] = useState(false)
  const [platform, setPlatform] = useState<string>('')
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editing, setEditing] = useState<WorkEntryRow | null>(null)
  const [draft, setDraft] = useState<EntryDraft>(createEmptyDraft)
  const [entryPendingDelete, setEntryPendingDelete] = useState<WorkEntryRow | null>(null)
  const [isHoliday, setIsHoliday] = useState(false)
  const [dayKind, setDayKind] = useState<'normal' | 'holiday' | 'off'>('normal')
  const [wageTouched, setWageTouched] = useState(false)
  const [isDefaultsOpen, setIsDefaultsOpen] = useState(false)
  const [defaultsDraft, setDefaultsDraft] = useState({
    default_hourly_rate: '0',
    holiday_hourly_rate: '0',
    default_fuel_allowance: '0',
    default_platform: '',
  })

  const month = filterDate.slice(0, 7)
  const currentMonth = format(new Date(), 'yyyy-MM')
  const activeFilterCount = (month === currentMonth ? 0 : 1) + (platform.trim() ? 1 : 0)
  const monthDate = parseISO(`${month}-01`)
  const startDate = format(startOfMonth(monthDate), 'yyyy-MM-dd')
  const endDate = format(endOfMonth(monthDate), 'yyyy-MM-dd')

  const { workspaceId, listQuery, createMutation, updateMutation, deleteMutation } =
    useWorkEntries({
      startDate,
      endDate,
      platform: platform || undefined,
    })

  const dbUserId = useDbUserId()
  const workspaceQuery = useActiveWorkspaceId()
  const { query: settingsQuery, saveMutation: saveSettings } = useWorkspaceSettings()
  const settings = settingsQuery.data

  const bootstrapError =
    (dbUserId.isError &&
      (dbUserId.error instanceof Error
        ? dbUserId.error.message
        : 'User lookup failed')) ||
    (workspaceQuery.isError &&
      (workspaceQuery.error instanceof Error
        ? workspaceQuery.error.message
        : 'Workspace lookup failed')) ||
    (listQuery.isError &&
      (listQuery.error instanceof Error
        ? listQuery.error.message
        : 'Failed to load entries')) ||
    null

  // Missing user/workspace after fetch = sync still racing, not a hard failure.
  const workspaceNotReady =
    !bootstrapError &&
    !workspaceQuery.isLoading &&
    !dbUserId.isLoading &&
    dbUserId.isFetched &&
    (!dbUserId.data || !workspaceId)

  const buckets = useMemo(() => {
    const entries = listQuery.data ?? []
    const map = new Map<string, { weekKey: string; start: Date; items: WorkEntryRow[] }>()

    for (const e of entries) {
      const d = parseISO(e.date)
      const week = getISOWeek(d)
      const year = getISOWeekYear(d)
      const key = `${year}-W${String(week).padStart(2, '0')}`
      const start = startOfISOWeek(d)
      const existing = map.get(key)
      if (existing) existing.items.push(e)
      else map.set(key, { weekKey: key, start, items: [e] })
    }

    return [...map.values()].sort((a, b) => b.start.getTime() - a.start.getTime())
  }, [listQuery.data])

  function openCreate() {
    setEditing(null)
    setIsHoliday(false)
    setDayKind('normal')
    setWageTouched(false)
    setDraft({
      ...createEmptyDraft(),
      platform: settings?.default_platform ?? '',
    })
    setIsModalOpen(true)
  }

  useEffect(() => {
    if (!createRequested || settingsQuery.isLoading) return
    openCreate()
    navigate('/work-log', { replace: true, state: null })
  }, [createRequested, settingsQuery.isLoading])

  function openDefaults() {
    setDefaultsDraft({
      default_hourly_rate: String(settingNumber(settings?.default_hourly_rate)),
      holiday_hourly_rate: String(settingNumber(settings?.holiday_hourly_rate)),
      default_fuel_allowance: String(settingNumber(settings?.default_fuel_allowance)),
      default_platform: settings?.default_platform ?? '',
    })
    setIsDefaultsOpen(true)
  }

  async function saveDefaults() {
    try {
      await saveSettings.mutateAsync({
        default_hourly_rate: parseNonNegative(
          defaultsDraft.default_hourly_rate,
          'Base hourly rate',
        ),
        holiday_hourly_rate: parseNonNegative(
          defaultsDraft.holiday_hourly_rate,
          'Holiday hourly rate',
        ),
        default_fuel_allowance: parseNonNegative(
          defaultsDraft.default_fuel_allowance,
          'Daily fuel allowance',
        ),
        default_platform: defaultsDraft.default_platform.trim() || null,
      })
      toast.success('Defaults saved')
      setIsDefaultsOpen(false)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save defaults')
    }
  }

  function openEdit(e: WorkEntryRow) {
    setEditing(e)
    setIsHoliday(false)
    setDayKind('normal')
    setWageTouched(true)
    setDraft({
      date: e.date,
      platform: e.platform ?? '',
      daily_wage: String(e.daily_wage ?? 0),
      tips: String(e.tips ?? 0),
      hours: String(e.hours ?? 0),
      km: String(e.km ?? 0),
      orders: String(e.orders ?? 0),
      fuel_liters: String(e.fuel_liters ?? 0),
      fuel_price_per_liter: String(e.fuel_price_per_liter ?? 0),
      fuel_cost: '',
      service_cost: String(e.service_cost ?? 0),
      fixed_cost: String(e.fixed_cost ?? 0),
    })
    setIsModalOpen(true)
  }

  function applyRepo() {
    setIsHoliday(false)
    setWageTouched(false)
    setDraft((d) => ({
      ...d,
      daily_wage: '0',
      tips: '0',
      hours: '0',
      km: '0',
      orders: '0',
      fuel_liters: '0',
      fuel_price_per_liter: '0',
      fuel_cost: '',
      service_cost: '0',
      fixed_cost: '0',
    }))
  }

  function updateDraft(key: keyof EntryDraft, value: string) {
    if (key === 'daily_wage') setWageTouched(true)
    setDraft((current) => {
      const next = { ...current, [key]: value }
      if (key === 'hours' && !editing && !wageTouched) {
        const wage = wageFromHours(value, isHoliday, settings)
        if (wage != null) next.daily_wage = wage
      }
      if (key === 'fuel_cost' || key === 'fuel_price_per_liter') {
        const liters = litersFromFuelCost(next.fuel_cost, next.fuel_price_per_liter)
        if (liters != null) next.fuel_liters = liters
      }
      return next
    })
  }

  function onShiftMode(mode: 'shift' | 'off') {
    if (mode === 'off') {
      selectDayKind('off')
      return
    }
    if (dayKind === 'off') selectDayKind('normal')
  }

  function selectDayKind(kind: 'normal' | 'holiday' | 'off') {
    if (kind === 'off') {
      setDayKind('off')
      applyRepo()
      return
    }
    const leavingOff = dayKind === 'off'
    setDayKind(kind)
    setIsHoliday(kind === 'holiday')
    if (leavingOff) setWageTouched(false)
    setDraft((current) => {
      const base = leavingOff
        ? {
            ...createEmptyDraft(),
            date: current.date,
            platform: current.platform || settings?.default_platform || '',
          }
        : current
      if ((wageTouched && !leavingOff) || editing) return base
      const wage = wageFromHours(base.hours, kind === 'holiday', settings)
      return wage == null ? base : { ...base, daily_wage: wage }
    })
  }

  async function submitDraft() {
    try {
      if (!workspaceId) throw new Error('Workspace not ready')
      const userId = dbUserId.data
      if (!userId) throw new Error('User not synced yet')
      if (!draft.date.trim()) throw new Error('Date is required')

      const numbers = Object.fromEntries(
        numericDraftFields.map(({ key, label }) => [
          key,
          parseNonNegative(draft[key], label),
        ]),
      ) as Record<(typeof numericDraftFields)[number]['key'], number>

      const payload: EntryPayload = {
        workspace_id: workspaceId,
        user_id: userId,
        date: draft.date,
        platform: draft.platform.trim() || null,
        daily_wage: numbers.daily_wage,
        tips: numbers.tips,
        hours: numbers.hours,
        km: numbers.km,
        orders: Math.trunc(numbers.orders),
        fuel_liters: numbers.fuel_liters,
        fuel_price_per_liter: numbers.fuel_price_per_liter,
        service_cost: numbers.service_cost,
        fixed_cost: numbers.fixed_cost,
      }

      if (editing) {
        await updateMutation.mutateAsync({ id: editing.id, patch: payload })
        toast.success('Entry updated')
      } else {
        await createMutation.mutateAsync(payload)
        toast.success('Entry added')
      }

      setIsModalOpen(false)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Save failed')
    }
  }

  async function remove(entry: WorkEntryRow) {
    setEntryPendingDelete(entry)
  }

  async function confirmDelete() {
    if (!entryPendingDelete) return

    try {
      await deleteMutation.mutateAsync(entryPendingDelete.id)
      toast.success('Entry deleted')
      setEntryPendingDelete(null)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Delete failed')
    }
  }

  return (
    <section className="space-y-6">
      <header className="app-card corner-shell flex flex-col gap-4 p-5">
        <div>
          <div className="text-xs font-medium uppercase tracking-[0.22em] text-[var(--brand)]">Daily diary</div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">Work Log</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Review shifts by week, filter fast, and keep every expense under control.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Popover.Root>
            <Popover.Trigger className="btn-secondary inline-flex items-center gap-2 px-4 py-2 text-sm">
              <Funnel weight="regular" size={16} aria-hidden />
              Φίλτρο
              {activeFilterCount > 0 ? (
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[var(--accent-primary)] px-1 text-[11px] font-medium text-[var(--accent-primary-fg)] tabular-nums">
                  {activeFilterCount}
                </span>
              ) : null}
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                align="start"
                sideOffset={8}
                className="z-50 w-[min(24rem,calc(100vw-2rem))] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow)] outline-none"
                style={{ borderRadius: 16, padding: 8 }}
              >
                <div className="grid gap-3">
                  <div className="grid gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                    Μήνας
                    <button
                      type="button"
                      aria-expanded={monthOpen}
                      onClick={() => setMonthOpen((open) => !open)}
                      className="flex min-h-11 cursor-pointer items-center justify-between gap-2 bg-[var(--bg-subtle)] px-3 py-2 text-left text-sm font-normal text-[var(--text-primary)] ring-1 ring-[var(--border-default)]"
                      style={{ borderRadius: 8 }}
                    >
                      <span className="capitalize tabular-nums">
                        {format(monthDate, 'LLLL yyyy', { locale: el })}
                      </span>
                      <CalendarBlank weight="regular" size={18} aria-hidden />
                    </button>
                    {monthOpen ? (
                      <MonthWheel
                        value={month}
                        onChange={(next) => setFilterDate(`${next}-01`)}
                        onPick={(next) => {
                          setFilterDate(`${next}-01`)
                          setMonthOpen(false)
                        }}
                      />
                    ) : null}
                  </div>
                  <label className="grid gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                    Πλατφόρμα
                    <input
                      value={platform}
                      onChange={(e) => setPlatform(e.target.value)}
                      placeholder="Wolt, efood…"
                      className="min-h-11 cursor-pointer bg-[var(--bg-subtle)] px-3 py-2 text-sm font-normal text-[var(--text-primary)] outline-none ring-1 ring-[var(--border-default)] placeholder:text-[var(--text-muted)]"
                      style={{ borderRadius: 8 }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setFilterDate(format(new Date(), 'yyyy-MM-dd'))
                      setPlatform('')
                      setMonthOpen(false)
                    }}
                    disabled={activeFilterCount === 0}
                    className="cursor-pointer px-3 py-2 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:pointer-events-none disabled:opacity-40"
                    style={{ borderRadius: 8 }}
                  >
                    Καθαρισμός
                  </button>
                </div>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={openDefaults}
              className="btn-secondary px-4 py-2 text-sm hover:bg-[var(--bg-subtle)]"
            >
              Defaults
            </button>
            <button
              onClick={openCreate}
              className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium"
            >
              <Plus weight="regular" size={16} aria-hidden />
              Add entry
            </button>
          </div>
        </div>
      </header>

      {bootstrapError ? (
        <QueryErrorBanner title="Could not load work log" message={bootstrapError} />
      ) : null}
      {workspaceNotReady ? (
        <QueryErrorBanner
          title="Workspace not ready"
          message="Δεν βρέθηκε workspace. Ολοκλήρωσε / κάνε Retry στο Account sync και ξαναφόρτωσε."
        />
      ) : null}

      {listQuery.isLoading ? (
        <div className="app-card p-4">
          <div className="h-4 w-40 rounded bg-[var(--bg-subtle)]" />
          <div className="mt-3 h-40 rounded-lg bg-[var(--bg-subtle)]" />
        </div>
      ) : bootstrapError || workspaceNotReady ? null : buckets.length === 0 ? (
        <div className="app-card p-8 text-center">
          <Notebook weight="regular" size={32} className="mx-auto text-[var(--muted2)]" aria-hidden />
          <div className="mt-3 text-lg font-semibold">No entries for this period</div>
          <p className="mx-auto mt-2 max-w-md text-sm text-[var(--muted)]">
            Add a shift manually or import a CSV or Excel file to start building your delivery history.
          </p>
          <button onClick={openCreate} className="btn-primary mt-5 px-4 py-2 text-sm font-medium">
            Add first entry
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {buckets.map((b) => {
            const totals = {
              hours: b.items.reduce((a, e) => a + (e.hours ?? 0), 0),
              wage: b.items.reduce((a, e) => a + (e.daily_wage ?? 0), 0),
              tips: b.items.reduce((a, e) => a + (e.tips ?? 0), 0),
              expenses: b.items.reduce((a, e) => a + expenses(e), 0),
            }

            return (
              <div
                key={b.weekKey}
                className="app-card overflow-hidden"
              >
                <div className="sticky top-0 z-10 border-b border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-3 text-[var(--text-primary)] md:px-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <div className="text-sm font-medium tabular-nums">{b.weekKey}</div>
                    <div className="text-xs text-[var(--text-secondary)] tabular-nums">
                      Totals: {num(totals.hours)}h • {money(totals.wage)} • Tips{' '}
                      {money(totals.tips)} • Expenses {money(totals.expenses)}
                    </div>
                  </div>
                </div>

                <div className="grid gap-3 p-3 md:hidden">
                  {b.items.map((e) => (
                    <div
                      key={e.id}
                      onDoubleClick={() => openEdit(e)}
                      className="cursor-pointer bg-[var(--bg-subtle)] p-4 shadow-[var(--shadow)]"
                      style={{ borderRadius: 28 }}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="font-medium tabular-nums">{format(parseISO(e.date), 'yyyy-MM-dd')}</div>
                          <div className="mt-1 text-sm text-[var(--muted)]">{e.platform ?? 'No platform'}</div>
                        </div>
                        <div className="text-right">
                          <div className="font-semibold tabular-nums">{money((e.daily_wage ?? 0) + (e.tips ?? 0) - expenses(e))}</div>
                          <div className="text-xs text-[var(--muted2)]">net</div>
                        </div>
                      </div>
                      <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
                        <div className="rounded-xl bg-[var(--bg-subtle)] p-2"><div className="text-[var(--fg)] tabular-nums">{num(e.hours ?? 0)}</div><div className="text-[var(--muted2)]">hours</div></div>
                        <div className="rounded-xl bg-[var(--bg-subtle)] p-2"><div className="text-[var(--fg)] tabular-nums">{num(e.orders ?? 0)}</div><div className="text-[var(--muted2)]">orders</div></div>
                        <div className="rounded-xl bg-[var(--bg-subtle)] p-2"><div className="text-[var(--fg)] tabular-nums">{num(e.km ?? 0)}</div><div className="text-[var(--muted2)]">km</div></div>
                      </div>
                      <div className="mt-4 flex justify-end gap-2">
                        <button onClick={() => openEdit(e)} className="btn-secondary px-3 py-1.5 text-xs hover:bg-[var(--bg-subtle)]">Edit</button>
                        <button
                          onClick={() => remove(e)}
                          onDoubleClick={(event) => event.stopPropagation()}
                          className="rounded-[12px] bg-red-500/10 px-3 py-1.5 text-xs text-red-200 ring-1 ring-red-500/20 hover:bg-red-500/20"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="hidden overflow-auto px-4 md:block md:px-5">
                  <table className="w-full min-w-[980px] border-collapse text-left text-sm tabular-nums">
                    <thead className="bg-[var(--card)]">
                      <tr className="text-xs text-[var(--muted)]">
                        {[
                          'Date',
                          'Platform',
                          'Wage',
                          'Tips',
                          'Hours',
                          'Km',
                          'Orders',
                          'Expenses',
                          '',
                        ].map((h) => (
                          <th
                            key={h}
                            className="border-b border-[var(--border)] px-4 py-2 font-medium first:pl-0 last:pr-0"
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {b.items.map((e) => (
                        <tr
                          key={e.id}
                          onDoubleClick={() => openEdit(e)}
                          className="cursor-pointer hover:bg-[var(--bg-subtle)] last:[&>td]:border-b-0"
                        >
                          <td className="border-b border-[var(--border)] px-4 py-2 first:pl-0 last:pr-0">
                            {format(parseISO(e.date), 'yyyy-MM-dd')}
                          </td>
                          <td className="border-b border-[var(--border)] px-4 py-2 first:pl-0 last:pr-0">
                            {e.platform ?? '—'}
                          </td>
                          <td className="border-b border-[var(--border)] px-4 py-2 first:pl-0 last:pr-0">
                            {money(e.daily_wage ?? 0)}
                          </td>
                          <td className="border-b border-[var(--border)] px-4 py-2 first:pl-0 last:pr-0">
                            {money(e.tips ?? 0)}
                          </td>
                          <td className="border-b border-[var(--border)] px-4 py-2 first:pl-0 last:pr-0">
                            {num(e.hours ?? 0)}
                          </td>
                          <td className="border-b border-[var(--border)] px-4 py-2 first:pl-0 last:pr-0">
                            {num(e.km ?? 0)}
                          </td>
                          <td className="border-b border-[var(--border)] px-4 py-2 first:pl-0 last:pr-0">
                            {num(e.orders ?? 0)}
                          </td>
                          <td className="border-b border-[var(--border)] px-4 py-2 first:pl-0 last:pr-0">
                            {money(expenses(e))}
                          </td>
                          <td className="border-b border-[var(--border)] px-4 py-2 first:pl-0 last:pr-0">
                            <div className="flex justify-end gap-2">
                              <button
                                onClick={() => openEdit(e)}
                                className="rounded-md bg-[var(--bg-subtle)] px-2 py-1 text-xs shadow-[var(--shadow)] hover:bg-[var(--bg-subtle)]"
                              >
                                Edit
                              </button>
                              <button
                                onClick={() => remove(e)}
                                onDoubleClick={(event) => event.stopPropagation()}
                                className="rounded-md bg-red-500/10 px-2 py-1 text-xs text-red-200 ring-1 ring-red-500/20 hover:bg-red-500/20"
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          })}
        </div>
      )}



      <Dialog
        open={entryPendingDelete != null}
        onOpenChange={(open) => {
          if (!open) setEntryPendingDelete(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this entry?</DialogTitle>
            <DialogDescription className="tabular-nums">
              {entryPendingDelete
                ? `${format(parseISO(entryPendingDelete.date), 'yyyy-MM-dd')} • ${entryPendingDelete.platform ?? 'No platform'} will be permanently removed.`
                : 'This shift will be permanently removed.'}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setEntryPendingDelete(null)}
              className="btn-secondary px-4 py-2 text-sm hover:bg-[var(--bg-subtle)]"
            >
              Cancel
            </button>
            <button
              onClick={confirmDelete}
              disabled={deleteMutation.isPending || !entryPendingDelete}
              className="rounded-[12px] bg-red-500 px-4 py-2 text-sm font-medium text-white hover:bg-red-400 disabled:opacity-60"
            >
              Delete
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent
          className="flex max-h-[min(100dvh-1rem,880px)] flex-col gap-0 overflow-hidden bg-[var(--bg-canvas)] p-0 shadow-[var(--shadow)] max-md:[&_[data-slot=dialog-close]]:hidden sm:max-w-md md:grid md:max-w-2xl md:gap-4 md:bg-[var(--card)] md:p-5"
        >
          <DialogHeader className="max-md:hidden">
            <DialogTitle>{editing ? 'Edit entry' : 'New entry'}</DialogTitle>
            <DialogDescription>
              {editing ? 'Update this shift.' : 'Log hours, earnings, and vehicle costs.'}
            </DialogDescription>
          </DialogHeader>
          <DialogTitle className="sr-only md:hidden">
            {editing ? 'Επεξεργασία βάρδιας' : 'Νέα βάρδια'}
          </DialogTitle>
          <DialogDescription className="sr-only md:hidden">
            Ημερομηνία, τύπος βάρδιας και ποσά.
          </DialogDescription>
          <ShiftEntryForm
            editing={editing != null}
            draft={draft}
            dayKind={dayKind}
            wageTouched={wageTouched}
            settings={settings}
            saving={
              createMutation.isPending || updateMutation.isPending || dbUserId.isLoading
            }
            onClose={() => setIsModalOpen(false)}
            onSave={() => void submitDraft()}
            onShiftMode={onShiftMode}
            onDayKind={selectDayKind}
            onHoliday={(holiday) => selectDayKind(holiday ? 'holiday' : 'normal')}
            onChange={updateDraft}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={isDefaultsOpen} onOpenChange={setIsDefaultsOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Shift defaults</DialogTitle>
            <DialogDescription>
              Saved for this workspace and used on new entries.
            </DialogDescription>
          </DialogHeader>
            <div className="mt-4 grid gap-3">
              {(
                [
                  ['default_hourly_rate', 'Base hourly rate €/h'],
                  ['holiday_hourly_rate', 'Holiday hourly rate €/h'],
                  ['default_fuel_allowance', 'Daily fuel allowance €'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="grid gap-1 text-xs text-[var(--muted)]">
                  <span>{label}</span>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={defaultsDraft[key]}
                    onChange={(e) =>
                      setDefaultsDraft((current) => ({ ...current, [key]: e.target.value }))
                    }
                    className="rounded-xl bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--fg)] tabular-nums ring-1 ring-[var(--border)]"
                  />
                </label>
              ))}
              <label className="grid gap-1 text-xs text-[var(--muted)]">
                <span>Default platform</span>
                <input
                  value={defaultsDraft.default_platform}
                  onChange={(e) =>
                    setDefaultsDraft((current) => ({
                      ...current,
                      default_platform: e.target.value,
                    }))
                  }
                  placeholder="Come Up"
                  className="rounded-xl bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--fg)] ring-1 ring-[var(--border)] placeholder:text-[var(--muted2)]"
                />
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsDefaultsOpen(false)}
                className="btn-secondary px-4 py-2 text-sm hover:bg-[var(--bg-subtle)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveDefaults}
                disabled={saveSettings.isPending}
                className="btn-primary px-4 py-2 text-sm font-medium disabled:opacity-60"
              >
                Save
              </button>
            </div>
        </DialogContent>
      </Dialog>
    </section>
  )
}

