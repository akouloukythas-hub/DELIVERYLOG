import { useMemo, useState } from 'react'
import {
  endOfMonth,
  format,
  getISOWeek,
  parseISO,
  startOfISOWeek,
  startOfMonth,
} from 'date-fns'
import { toast } from 'sonner'
import type { WorkEntryRow } from '../lib/types'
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

const emptyDraft: EntryDraft = {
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

export function WorkLogPage() {
  const [month, setMonth] = useState<string>('')
  const [platform, setPlatform] = useState<string>('')
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editing, setEditing] = useState<WorkEntryRow | null>(null)
  const [draft, setDraft] = useState<EntryDraft>(emptyDraft)

  const startDate = month ? startOfMonth(new Date(`${month}-01`)) : undefined
  const endDate = month ? endOfMonth(new Date(`${month}-01`)) : undefined

  const { workspaceId, listQuery, createMutation, updateMutation, deleteMutation } =
    useWorkEntries({
      startDate,
      endDate,
      platform: platform || undefined,
    })

  const dbUserId = useDbUserId()

  const buckets = useMemo(() => {
    const entries = listQuery.data ?? []
    const map = new Map<string, { weekKey: string; start: Date; items: WorkEntryRow[] }>()

    for (const e of entries) {
      const d = parseISO(e.date)
      const week = getISOWeek(d)
      const year = d.getUTCFullYear()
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
    setDraft(emptyDraft)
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

      const payload = {
        workspace_id: workspaceId,
        user_id: userId,
        date: draft.date,
        platform: draft.platform.trim() || null,
        daily_wage: Number(draft.daily_wage || 0),
        tips: Number(draft.tips || 0),
        hours: Number(draft.hours || 0),
        km: Number(draft.km || 0),
        orders: Math.trunc(Number(draft.orders || 0)),
        fuel_liters: Number(draft.fuel_liters || 0),
        fuel_price_per_liter: Number(draft.fuel_price_per_liter || 0),
        service_cost: Number(draft.service_cost || 0),
        fixed_cost: Number(draft.fixed_cost || 0),
      }

      if (editing) {
        await updateMutation.mutateAsync({ id: editing.id, patch: payload })
        toast.success('Entry updated')
      } else {
        await createMutation.mutateAsync(payload as any)
        toast.success('Entry added')
      }

      setIsModalOpen(false)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Save failed')
    }
  }

  async function remove(id: string) {
    try {
      await deleteMutation.mutateAsync(id)
      toast.success('Entry deleted')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Delete failed')
    }
  }

  return (
    <section className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Work Log</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            High-density entries, grouped by ISO week.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="rounded-lg bg-[var(--card)] p-2 ring-1 ring-[var(--border)]">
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
          <div className="rounded-lg bg-[var(--card)] p-2 ring-1 ring-[var(--border)]">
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
            className="rounded-lg bg-white/5 px-3 py-2 text-sm ring-1 ring-[var(--border)] hover:bg-white/10"
          >
            Add entry
          </button>
        </div>
      </header>

      {listQuery.isLoading ? (
        <div className="rounded-xl bg-[var(--card)] p-4 ring-1 ring-[var(--border)]">
          <div className="h-4 w-40 rounded bg-white/5" />
          <div className="mt-3 h-40 rounded-lg bg-white/5" />
        </div>
      ) : buckets.length === 0 ? (
        <div className="rounded-xl bg-[var(--card)] p-6 text-sm text-[var(--muted)] ring-1 ring-[var(--border)]">
          No entries for this period.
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
                className="rounded-xl bg-[var(--card)] ring-1 ring-[var(--border)]"
              >
                <div className="sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--card)] px-4 py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <div className="text-sm font-medium">{b.weekKey}</div>
                    <div className="text-xs text-[var(--muted)]">
                      Totals: {num(totals.hours)}h • {money(totals.wage)} • Tips{' '}
                      {money(totals.tips)} • Expenses {money(totals.expenses)}
                    </div>
                  </div>
                </div>

                <div className="overflow-auto">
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
                                onClick={() => remove(e.id)}
                                className="rounded-md bg-white/5 px-2 py-1 text-xs ring-1 ring-[var(--border)] hover:bg-white/10"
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

      {isModalOpen ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 px-4">
          <div className="w-full max-w-xl rounded-2xl bg-[var(--card)] p-4 ring-1 ring-[var(--border)]">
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

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {(
                [
                  ['date', 'Date', 'date'],
                  ['platform', 'Platform', 'text'],
                  ['daily_wage', 'Daily wage', 'number'],
                  ['tips', 'Tips', 'number'],
                  ['hours', 'Hours', 'number'],
                  ['km', 'Km', 'number'],
                  ['orders', 'Orders', 'number'],
                  ['fuel_liters', 'Fuel liters', 'number'],
                  ['fuel_price_per_liter', 'Fuel €/L', 'number'],
                  ['service_cost', 'Service cost', 'number'],
                  ['fixed_cost', 'Fixed cost', 'number'],
                ] as const
              ).map(([key, label, type]) => (
                <label key={key} className="grid gap-1 text-xs text-[var(--muted)]">
                  <span>{label}</span>
                  <input
                    type={type}
                    value={draft[key]}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, [key]: e.target.value }))
                    }
                    className="rounded-lg bg-transparent px-3 py-2 text-sm text-[var(--fg)] ring-1 ring-[var(--border)]"
                  />
                </label>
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
                className="rounded-lg bg-white/10 px-3 py-2 text-sm font-medium ring-1 ring-[var(--border)] hover:bg-white/20 disabled:opacity-60"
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

