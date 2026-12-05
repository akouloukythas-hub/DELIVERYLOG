import { useMemo, useState } from 'react'
import {
  endOfMonth,
  format,
  getISOWeek,
  getISOWeekYear,
  parseISO,
  startOfISOWeek,
  startOfMonth,
} from 'date-fns'
import { toast } from 'sonner'
import { QueryErrorBanner } from '../components/QueryErrorBanner'
import type { WorkEntryRow } from '../lib/types'
import { useActiveWorkspaceId } from '../hooks/useActiveWorkspaceId'
import { useDbUserId } from '../hooks/useDbUserId'
import { useWorkEntries } from '../hooks/useWorkEntries'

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

type EntryDraft = {
  date: string
  platform: string
  daily_wage: string
  tips: string
  hours: string
  km: string
  orders: string
  fuel_liters: string
  fuel_price_per_liter: string
  service_cost: string
  fixed_cost: string
}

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
    service_cost: '0',
    fixed_cost: '0',
  }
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
  const [month, setMonth] = useState<string>('')
  const [platform, setPlatform] = useState<string>('')
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editing, setEditing] = useState<WorkEntryRow | null>(null)
  const [draft, setDraft] = useState<EntryDraft>(createEmptyDraft)
  const [entryPendingDelete, setEntryPendingDelete] = useState<WorkEntryRow | null>(null)

  const monthDate = month ? parseISO(`${month}-01`) : undefined
  const startDate = monthDate ? startOfMonth(monthDate) : undefined
  const endDate = monthDate ? endOfMonth(monthDate) : undefined

  const { workspaceId, listQuery, createMutation, updateMutation, deleteMutation } =
    useWorkEntries({
      startDate,
      endDate,
      platform: platform || undefined,
    })

  const dbUserId = useDbUserId()
  const workspaceQuery = useActiveWorkspaceId()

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
    setDraft(createEmptyDraft())
    setIsModalOpen(true)
  }

  function openEdit(e: WorkEntryRow) {
    setEditing(e)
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
      service_cost: String(e.service_cost ?? 0),
      fixed_cost: String(e.fixed_cost ?? 0),
    })
    setIsModalOpen(true)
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
      <header className="app-card flex flex-wrap items-end justify-between gap-4 p-5">
        <div>
          <div className="text-xs font-medium uppercase tracking-[0.22em] text-[var(--brand)]">Daily diary</div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">Work Log</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Review shifts by week, filter fast, and keep every expense under control.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="rounded-xl bg-white/5 p-2 ring-1 ring-white/10">
            <div className="flex items-center gap-2">
              <label className="text-xs text-[var(--muted)]">Month</label>
              <input
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="rounded-md bg-transparent px-2 py-1 text-sm ring-1 ring-[var(--border)]"
              />
            </div>
          </div>
          <div className="rounded-xl bg-white/5 p-2 ring-1 ring-white/10">
            <div className="flex items-center gap-2">
              <label className="text-xs text-[var(--muted)]">Platform</label>
              <input
                value={platform}
                onChange={(e) => setPlatform(e.target.value)}
                placeholder="Uber / Wolt…"
                className="w-36 rounded-md bg-transparent px-2 py-1 text-sm ring-1 ring-[var(--border)] placeholder:text-[var(--muted2)]"
              />
            </div>
          </div>
          <button
            onClick={openCreate}
            className="btn-primary px-4 py-2 text-sm font-medium"
          >
            + Add entry
          </button>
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
          <div className="h-4 w-40 rounded bg-white/5" />
          <div className="mt-3 h-40 rounded-lg bg-white/5" />
        </div>
      ) : bootstrapError || workspaceNotReady ? null : buckets.length === 0 ? (
        <div className="app-card p-8 text-center">
          <div className="text-3xl">🧾</div>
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
                <div className="sticky top-0 z-10 border-b border-[var(--border)] bg-zinc-900/95 px-4 py-3 backdrop-blur">
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <div className="text-sm font-medium">{b.weekKey}</div>
                    <div className="text-xs text-[var(--muted)]">
                      Totals: {num(totals.hours)}h • {money(totals.wage)} • Tips{' '}
                      {money(totals.tips)} • Expenses {money(totals.expenses)}
                    </div>
                  </div>
                </div>

                <div className="grid gap-3 p-3 md:hidden">
                  {b.items.map((e) => (
                    <div key={e.id} className="rounded-2xl bg-white/[0.04] p-4 ring-1 ring-white/10">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="font-medium">{format(parseISO(e.date), 'yyyy-MM-dd')}</div>
                          <div className="mt-1 text-sm text-[var(--muted)]">{e.platform ?? 'No platform'}</div>
                        </div>
                        <div className="text-right">
                          <div className="font-semibold">{money((e.daily_wage ?? 0) + (e.tips ?? 0) - expenses(e))}</div>
                          <div className="text-xs text-[var(--muted2)]">net</div>
                        </div>
                      </div>
                      <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
                        <div className="rounded-xl bg-white/5 p-2"><div className="text-[var(--fg)]">{num(e.hours ?? 0)}</div><div className="text-[var(--muted2)]">hours</div></div>
                        <div className="rounded-xl bg-white/5 p-2"><div className="text-[var(--fg)]">{num(e.orders ?? 0)}</div><div className="text-[var(--muted2)]">orders</div></div>
                        <div className="rounded-xl bg-white/5 p-2"><div className="text-[var(--fg)]">{num(e.km ?? 0)}</div><div className="text-[var(--muted2)]">km</div></div>
                      </div>
                      <div className="mt-4 flex justify-end gap-2">
                        <button onClick={() => openEdit(e)} className="btn-secondary px-3 py-1.5 text-xs hover:bg-white/10">Edit</button>
                        <button onClick={() => remove(e)} className="rounded-xl bg-red-500/10 px-3 py-1.5 text-xs text-red-200 ring-1 ring-red-500/20 hover:bg-red-500/20">Delete</button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="hidden overflow-auto md:block">
                  <table className="w-full min-w-[980px] text-left text-sm">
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
                            className="border-b border-[var(--border)] px-4 py-2 font-medium"
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {b.items.map((e) => (
                        <tr key={e.id} className="hover:bg-white/3">
                          <td className="border-b border-[var(--border)] px-4 py-2">
                            {format(parseISO(e.date), 'yyyy-MM-dd')}
                          </td>
                          <td className="border-b border-[var(--border)] px-4 py-2">
                            {e.platform ?? '—'}
                          </td>
                          <td className="border-b border-[var(--border)] px-4 py-2">
                            {money(e.daily_wage ?? 0)}
                          </td>
                          <td className="border-b border-[var(--border)] px-4 py-2">
                            {money(e.tips ?? 0)}
                          </td>
                          <td className="border-b border-[var(--border)] px-4 py-2">
                            {num(e.hours ?? 0)}
                          </td>
                          <td className="border-b border-[var(--border)] px-4 py-2">
                            {num(e.km ?? 0)}
                          </td>
                          <td className="border-b border-[var(--border)] px-4 py-2">
                            {num(e.orders ?? 0)}
                          </td>
                          <td className="border-b border-[var(--border)] px-4 py-2">
                            {money(expenses(e))}
                          </td>
                          <td className="border-b border-[var(--border)] px-4 py-2">
                            <div className="flex justify-end gap-2">
                              <button
                                onClick={() => openEdit(e)}
                                className="rounded-md bg-white/5 px-2 py-1 text-xs ring-1 ring-[var(--border)] hover:bg-white/10"
                              >
                                Edit
                              </button>
                              <button
                                onClick={() => remove(e)}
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



      {entryPendingDelete ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 px-4">
          <div className="app-card w-full max-w-md p-5">
            <div className="text-lg font-semibold">Delete this entry?</div>
            <p className="mt-2 text-sm text-[var(--muted)]">
              {format(parseISO(entryPendingDelete.date), 'yyyy-MM-dd')} • {entryPendingDelete.platform ?? 'No platform'} will be permanently removed.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setEntryPendingDelete(null)}
                className="btn-secondary px-4 py-2 text-sm hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                onClick={confirmDelete}
                disabled={deleteMutation.isPending}
                className="rounded-xl bg-red-500 px-4 py-2 text-sm font-medium text-white hover:bg-red-400 disabled:opacity-60"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {isModalOpen ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 px-4">
          <div className="app-card w-full max-w-2xl p-4">
            <div className="flex items-center justify-between">
              <div className="text-sm font-medium">
                {editing ? 'Edit entry' : 'New entry'}
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="rounded-md bg-white/5 px-2 py-1 text-xs ring-1 ring-[var(--border)] hover:bg-white/10"
              >
                Close
              </button>
            </div>

            <div className="mt-4 max-h-[70vh] space-y-4 overflow-auto pr-1">
              {([
                { title: 'Shift basics', fields: [['date', 'Date', 'date'], ['platform', 'Platform', 'text'], ['hours', 'Hours', 'number'], ['orders', 'Orders', 'number']] },
                { title: 'Earnings', fields: [['daily_wage', 'Daily wage', 'number'], ['tips', 'Tips', 'number']] },
                { title: 'Vehicle & expenses', fields: [['km', 'Km', 'number'], ['fuel_liters', 'Fuel liters', 'number'], ['fuel_price_per_liter', 'Fuel €/L', 'number'], ['service_cost', 'Service cost', 'number'], ['fixed_cost', 'Fixed cost', 'number']] },
              ] as const).map((group) => (
                <div key={group.title} className="rounded-2xl bg-white/[0.03] p-3 ring-1 ring-white/10">
                  <div className="mb-3 text-xs font-medium uppercase tracking-[0.16em] text-[var(--muted)]">{group.title}</div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {group.fields.map(([key, label, type]) => (
                      <label key={key} className="grid gap-1 text-xs text-[var(--muted)]">
                        <span>{label}</span>
                        <input
                          type={type}
                          value={draft[key]}
                          min={type === 'number' ? 0 : undefined}
                          step={
                            type === 'number'
                              ? key === 'orders'
                                ? '1'
                                : 'any'
                              : undefined
                          }
                          onChange={(e) =>
                            setDraft((d) => ({ ...d, [key]: e.target.value }))
                          }
                          className="rounded-xl bg-black/10 px-3 py-2 text-sm text-[var(--fg)] ring-1 ring-[var(--border)] placeholder:text-[var(--muted2)] focus:bg-black/20"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                onClick={() => setIsModalOpen(false)}
                className="rounded-lg bg-white/5 px-3 py-2 text-sm ring-1 ring-[var(--border)] hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                onClick={submitDraft}
                disabled={
                  createMutation.isPending ||
                  updateMutation.isPending ||
                  dbUserId.isLoading
                }
                className="btn-primary px-4 py-2 text-sm font-medium disabled:opacity-60"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  )
}

