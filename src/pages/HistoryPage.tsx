import { useEffect, useMemo, useRef, useState } from 'react'
import { format, getISOWeek, getISOWeekYear, parseISO, startOfISOWeek } from 'date-fns'
import { el } from 'date-fns/locale'
import {
  CalendarBlank,
  CaretDown,
  ClockCounterClockwise,
  Funnel,
  X,
} from '@phosphor-icons/react'
import { Popover } from 'radix-ui'
import { toast } from 'sonner'
import { EntryActionsMenu } from '../components/EntryActionsMenu'
import { EntryMobileRow } from '../components/EntryMobileRow'
import { MonthWheel } from '../components/MonthWheel'
import { QueryErrorBanner } from '../components/QueryErrorBanner'
import { ShiftEntryForm } from '../components/ShiftEntryForm'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import { entryNet } from '../hooks/useAnalytics'
import { useShiftEntryForm } from '../hooks/useShiftEntryForm'
import { useShiftPresets } from '../hooks/useShiftPresets'
import { useWorkEntries } from '../hooks/useWorkEntries'
import { asNumber } from '../lib/number'
import { isOffEntry } from '../lib/workEntry'
import { cn } from '../lib/utils'
import type { WorkEntryRow } from '../lib/types'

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

type SortKey = 'date' | 'platform' | 'net' | 'hours' | 'orders'
type SortDir = 'desc' | 'asc'

const COLUMNS: { key: SortKey; label: string; align: 'left' | 'right'; width: string }[] = [
  { key: 'date', label: 'Ημερομηνία', align: 'left', width: 'w-[18%]' },
  { key: 'platform', label: 'Πλατφόρμα', align: 'left', width: 'w-[22%]' },
  { key: 'net', label: 'Καθαρά', align: 'right', width: 'w-[18%]' },
  { key: 'hours', label: 'Ώρες', align: 'right', width: 'w-[15%]' },
  { key: 'orders', label: 'Παραγγελίες', align: 'right', width: 'w-[17%]' },
]

const SORT_LABEL: Record<SortKey, string> = {
  date: 'Ημ/νία',
  platform: 'Α–Ω',
  net: 'Καθαρά',
  hours: 'Ώρες',
  orders: 'Παρ.',
}

const HISTORY_PILL =
  'bg-[#111318] text-white shadow-lg dark:border dark:border-white/15 dark:bg-[#222226]/95 dark:text-[#F4F4F5] dark:backdrop-blur-md'

type PillChoice =
  | { kind: 'all' }
  | { kind: 'month' }
  | { kind: 'platform' }
  | { kind: 'off' }
  | { kind: 'sort'; key: SortKey }

const PILL_OPTIONS: { id: string; label: string; choice: PillChoice }[] = [
  { id: 'all', label: 'Όλες', choice: { kind: 'all' } },
  { id: 'month', label: 'Μήνας', choice: { kind: 'month' } },
  { id: 'platform', label: 'Πλατφ.', choice: { kind: 'platform' } },
  { id: 'off', label: 'Ρεπό', choice: { kind: 'off' } },
  { id: 'sort-date', label: 'Ημ/νία', choice: { kind: 'sort', key: 'date' } },
  { id: 'sort-platform', label: 'Α–Ω', choice: { kind: 'sort', key: 'platform' } },
  { id: 'sort-net', label: 'Καθαρά', choice: { kind: 'sort', key: 'net' } },
  { id: 'sort-hours', label: 'Ώρες', choice: { kind: 'sort', key: 'hours' } },
  { id: 'sort-orders', label: 'Παρ.', choice: { kind: 'sort', key: 'orders' } },
]

function defaultOrder(a: WorkEntryRow, b: WorkEntryRow) {
  return b.date.localeCompare(a.date) || b.id.localeCompare(a.id)
}

function sortValue(entry: WorkEntryRow, key: SortKey) {
  if (key === 'date') return entry.date
  if (key === 'platform') return (entry.platform ?? '').trim().toLocaleLowerCase('el')
  if (key === 'net') return asNumber(entryNet(entry))
  if (key === 'hours') return asNumber(entry.hours)
  return asNumber(entry.orders)
}

function compareEntries(a: WorkEntryRow, b: WorkEntryRow, key: SortKey, dir: SortDir) {
  const left = sortValue(a, key)
  const right = sortValue(b, key)
  const order =
    typeof left === 'string' && typeof right === 'string'
      ? left.localeCompare(right, 'el')
      : asNumber(left) - asNumber(right)
  if (order !== 0) return dir === 'asc' ? order : -order
  return defaultOrder(a, b)
}

function weekBuckets(entries: WorkEntryRow[], sort: { key: SortKey; dir: SortDir }) {
  const sorted = [...entries].sort((a, b) => compareEntries(a, b, sort.key, sort.dir))
  const map = new Map<string, { weekKey: string; start: Date; items: WorkEntryRow[] }>()
  for (const entry of sorted) {
    const date = parseISO(entry.date.slice(0, 10))
    const key = `${getISOWeekYear(date)}-W${String(getISOWeek(date)).padStart(2, '0')}`
    const existing = map.get(key)
    if (existing) existing.items.push(entry)
    else map.set(key, { weekKey: key, start: startOfISOWeek(date), items: [entry] })
  }
  return [...map.values()]
}

export function HistoryPage() {
  const { listQuery, deleteMutation } = useWorkEntries()
  const { presets } = useShiftPresets()
  const form = useShiftEntryForm()
  const presetById = useMemo(
    () => new Map(presets.map((preset) => [preset.id, preset])),
    [presets],
  )
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'date', dir: 'desc' })
  const [month, setMonth] = useState<string | null>(null)
  const [monthOpen, setMonthOpen] = useState(false)
  const [platform, setPlatform] = useState('')
  const [offOnly, setOffOnly] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<WorkEntryRow | null>(null)
  const wheelMonth = month ?? format(new Date(), 'yyyy-MM')
  const activeFilterCount = (month ? 1 : 0) + (platform.trim() ? 1 : 0) + (offOnly ? 1 : 0)

  const entries = useMemo(() => {
    const needle = platform.trim().toLocaleLowerCase('el')
    return (listQuery.data ?? []).filter((entry) => {
      if (month && !entry.date.startsWith(month)) return false
      if (offOnly && !isOffEntry(entry)) return false
      if (!needle) return true
      return (entry.platform ?? '').toLocaleLowerCase('el').includes(needle)
    })
  }, [listQuery.data, month, offOnly, platform])

  const weeks = useMemo(() => weekBuckets(entries, sort), [entries, sort])

  function toggleSort(key: SortKey) {
    setSort((current) =>
      current.key === key ? { key, dir: current.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: 'desc' },
    )
  }

  async function confirmDelete() {
    if (!pendingDelete) return
    try {
      await deleteMutation.mutateAsync(pendingDelete.id)
      toast.success('Η καταχώρηση διαγράφηκε')
      setPendingDelete(null)
    } catch {
      toast.error('Αποτυχία διαγραφής. Δοκίμασε ξανά.')
    }
  }

  return (
    <section className="space-y-4 pb-28 lg:pb-6">
      <HistoryMobilePill
        sort={sort}
        month={month}
        platform={platform}
        offOnly={offOnly}
        onSort={setSort}
        onMonth={setMonth}
        onPlatform={setPlatform}
        onOffOnly={setOffOnly}
      />
      <div className="hidden justify-end lg:flex">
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
              align="end"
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
                      {month ? format(parseISO(`${month}-01`), 'LLLL yyyy', { locale: el }) : 'Όλοι οι μήνες'}
                    </span>
                    <CalendarBlank weight="regular" size={18} aria-hidden />
                  </button>
                  {monthOpen ? (
                    <MonthWheel
                      value={wheelMonth}
                      onChange={setMonth}
                      onPick={(next) => {
                        setMonth(next)
                        setMonthOpen(false)
                      }}
                    />
                  ) : null}
                </div>
                <label className="grid gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                  Πλατφόρμα
                  <input
                    value={platform}
                    onChange={(event) => setPlatform(event.target.value)}
                    placeholder="Wolt, efood…"
                    className="min-h-11 bg-[var(--bg-subtle)] px-3 py-2 text-base font-normal text-[var(--text-primary)] outline-none ring-1 ring-[var(--border-default)] placeholder:text-[var(--text-muted)] md:text-sm"
                    style={{ borderRadius: 8 }}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setMonth(null)
                    setPlatform('')
                    setOffOnly(false)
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
      </div>

      {listQuery.isError ? (
        <QueryErrorBanner
          title="Δεν φορτώθηκε το ιστορικό"
          message={listQuery.error instanceof Error ? listQuery.error.message : 'Failed to load entries'}
        />
      ) : null}
      {listQuery.isLoading ? (
        <div className="app-card h-40 animate-pulse bg-[var(--bg-subtle)]" />
      ) : entries.length === 0 ? (
        <div className="app-card grid place-items-center p-10 text-center">
          <ClockCounterClockwise weight="regular" size={28} className="text-[var(--text-muted)]" aria-hidden />
          <div className="mt-2 text-sm font-medium">Δεν υπάρχουν βάρδιες</div>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {activeFilterCount > 0
              ? 'Καμία βάρδια δεν ταιριάζει με το φίλτρο.'
              : 'Οι καταχωρήσεις εμφανίζονται εδώ μόλις αποθηκευτούν.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {weeks.map((week) => {
            const hours = week.items.reduce((sum, entry) => sum + asNumber(entry.hours), 0)
            const net = week.items.reduce((sum, entry) => sum + entryNet(entry), 0)
            return (
              <div key={week.weekKey} className="app-card overflow-hidden">
                <div className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-3 md:px-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <div className="text-sm font-medium text-[var(--text-primary)] tabular-nums">{week.weekKey}</div>
                    <div className="text-xs text-[var(--text-secondary)] tabular-nums">
                      {num(hours)}h · {money(net)}
                    </div>
                  </div>
                </div>
                <ul className="divide-y divide-[var(--border-default)] px-4 sm:hidden">
                  {week.items.map((entry) => {
                    const preset = entry.preset_id ? presetById.get(entry.preset_id) ?? null : null
                    return (
                      <li key={entry.id}>
                        <EntryMobileRow
                          entry={entry}
                          presetColor={preset?.color}
                          presetName={preset?.name}
                          onOpen={() => form.openEdit(entry)}
                          onDelete={() => setPendingDelete(entry)}
                        />
                      </li>
                    )
                  })}
                </ul>
                <div className="hidden px-4 sm:block md:px-5">
                  <table className="w-full table-fixed border-collapse text-left text-sm">
                    <thead>
                      <tr className="text-xs font-medium text-[var(--text-secondary)]">
                        {COLUMNS.map((column) => {
                          const active = sort.key === column.key
                          const ascending = active && sort.dir === 'asc'
                          const custom = active && !(sort.key === 'date' && sort.dir === 'desc')
                          const end = column.align === 'right'
                          return (
                            <th
                              key={column.key}
                              scope="col"
                              aria-sort={active ? (ascending ? 'ascending' : 'descending') : 'none'}
                              className={cn(
                                'border-b border-[var(--border-default)] px-4 py-3 font-medium first:pl-0 last:pr-0',
                                column.width,
                                end ? 'text-right' : 'text-left',
                              )}
                            >
                              <button
                                type="button"
                                onClick={() => toggleSort(column.key)}
                                className={cn(
                                  'inline-flex w-full items-center gap-1 hover:text-[var(--text-primary)]',
                                  end ? 'justify-end' : 'justify-start',
                                  active && 'text-[var(--text-primary)]',
                                )}
                              >
                                {end ? <SortCaret active={active} ascending={ascending} /> : null}
                                <span className="truncate">{column.label}</span>
                                {end ? null : <SortCaret active={active} ascending={ascending} />}
                              </button>
                              {custom ? (
                                <div
                                  className={cn(
                                    'mt-1 flex items-center gap-1 text-[11px] font-normal text-[var(--text-muted)]',
                                    end && 'justify-end',
                                  )}
                                >
                                  <span>{ascending ? 'Αύξουσα' : 'Φθίνουσα'}</span>
                                  <button
                                    type="button"
                                    aria-label="Προεπιλεγμένη σειρά"
                                    onClick={() => setSort({ key: 'date', dir: 'desc' })}
                                    className="grid size-4 place-items-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                                  >
                                    <X weight="regular" size={10} aria-hidden />
                                  </button>
                                </div>
                              ) : null}
                            </th>
                          )
                        })}
                        <th
                          scope="col"
                          className="w-[10%] border-b border-[var(--border-default)] px-4 py-3 text-right font-medium first:pl-0 last:pr-0"
                        >
                          <span className="sr-only">Ενέργειες</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {week.items.map((entry) => {
                        const preset = entry.preset_id ? presetById.get(entry.preset_id) ?? null : null
                        return (
                          <HistoryTableRow
                            key={entry.id}
                            entry={entry}
                            presetColor={preset?.color}
                            presetName={preset?.name}
                            onOpen={() => form.openEdit(entry)}
                            onDelete={() => setPendingDelete(entry)}
                          />
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <Dialog
        open={pendingDelete != null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Διαγραφή βάρδιας;</DialogTitle>
            <DialogDescription className="tabular-nums">
              {pendingDelete
                ? `${format(parseISO(pendingDelete.date.slice(0, 10)), 'd MMM yyyy', { locale: el })} · ${pendingDelete.platform ?? 'Χωρίς πλατφόρμα'}`
                : 'Η βάρδια θα αφαιρεθεί οριστικά.'}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPendingDelete(null)}
              className="btn-secondary px-4 py-2 text-sm"
            >
              Ακύρωση
            </button>
            <button
              type="button"
              onClick={() => void confirmDelete()}
              disabled={deleteMutation.isPending || !pendingDelete}
              className="rounded-xl bg-[var(--negative)] px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
            >
              Διαγραφή
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={form.isOpen} onOpenChange={form.setIsOpen}>
        <DialogContent className="flex max-h-[min(100dvh-2rem,860px)] flex-col gap-0 overflow-hidden bg-[var(--bg-canvas)] p-0 shadow-[var(--shadow)] max-md:[&_[data-slot=dialog-close]]:hidden sm:max-w-md md:max-w-2xl md:gap-4 md:bg-[var(--card)] md:p-5">
          <DialogHeader className="shrink-0 max-md:hidden">
            <DialogTitle>Επεξεργασία βάρδιας</DialogTitle>
            <DialogDescription>Ενημέρωση της βάρδιας.</DialogDescription>
          </DialogHeader>
          <DialogTitle className="sr-only md:hidden">Επεξεργασία βάρδιας</DialogTitle>
          <DialogDescription className="sr-only md:hidden">Ημερομηνία, τύπος βάρδιας και ποσά.</DialogDescription>
          <ShiftEntryForm
            key={form.editing?.id ?? 'edit'}
            editing
            draft={form.draft}
            pendingReceipts={form.pendingReceipts}
            dayKind={form.dayKind}
            wageTouched={form.wageTouched}
            settings={form.settings}
            saving={form.saving}
            fuelPriceRequest={form.fuelPriceRequest}
            onClose={() => form.setIsOpen(false)}
            onSave={() => void form.submit()}
            onShiftMode={form.onShiftMode}
            onDayKind={form.selectDayKind}
            onHoliday={(holiday) => form.selectDayKind(holiday ? 'holiday' : 'normal')}
            onChange={form.updateDraft}
            onApplyPreset={form.applyPreset}
            onClearPreset={form.clearPreset}
            onApplyReceipt={form.applyScannedReceipt}
            onRemovePendingReceipt={form.removePendingReceipt}
          />
        </DialogContent>
      </Dialog>
    </section>
  )
}

function isDefaultHistoryFilter(
  sort: { key: SortKey; dir: SortDir },
  month: string | null,
  platform: string,
  offOnly: boolean,
) {
  return !month && !platform.trim() && !offOnly && sort.key === 'date' && sort.dir === 'desc'
}

function historyPillLabel(
  sort: { key: SortKey; dir: SortDir },
  month: string | null,
  platform: string,
  offOnly: boolean,
) {
  const active: string[] = []
  if (month) active.push('Μήνας')
  if (platform.trim()) active.push('Πλατφόρμα')
  if (offOnly) active.push('Ρεπό')
  if (!(sort.key === 'date' && sort.dir === 'desc')) active.push(SORT_LABEL[sort.key])
  if (isDefaultHistoryFilter(sort, month, platform, offOnly)) return 'Όλες'
  if (active.length === 1) return active[0]
  return `Φίλτρα (${active.length})`
}

function HistoryMobilePill({
  sort,
  month,
  platform,
  offOnly,
  onSort,
  onMonth,
  onPlatform,
  onOffOnly,
}: {
  sort: { key: SortKey; dir: SortDir }
  month: string | null
  platform: string
  offOnly: boolean
  onSort: (sort: { key: SortKey; dir: SortDir }) => void
  onMonth: (month: string | null) => void
  onPlatform: (platform: string) => void
  onOffOnly: (offOnly: boolean) => void
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [panel, setPanel] = useState<'month' | 'platform' | null>(null)
  const [draftMonth, setDraftMonth] = useState(month ?? format(new Date(), 'yyyy-MM'))
  const [draftPlatform, setDraftPlatform] = useState(platform)

  function close() {
    setOpen(false)
    setPanel(null)
  }

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) close()
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  function clearFilters() {
    onMonth(null)
    onPlatform('')
    onOffOnly(false)
    onSort({ key: 'date', dir: 'desc' })
    close()
  }

  function choose(choice: PillChoice) {
    if (choice.kind === 'month') {
      setDraftMonth(month ?? format(new Date(), 'yyyy-MM'))
      setPanel('month')
      return
    }
    if (choice.kind === 'platform') {
      setDraftPlatform(platform)
      setPanel('platform')
      return
    }
    if (choice.kind === 'all') {
      clearFilters()
      return
    }
    if (choice.kind === 'off') {
      onOffOnly(!offOnly)
    } else if (sort.key === choice.key) {
      onSort({ key: choice.key, dir: sort.dir === 'desc' ? 'asc' : 'desc' })
    } else {
      onSort({ key: choice.key, dir: 'desc' })
    }
    close()
  }

  function optionPressed(choice: PillChoice) {
    if (choice.kind === 'all') {
      return !month && !platform.trim() && !offOnly && sort.key === 'date' && sort.dir === 'desc'
    }
    if (choice.kind === 'month') return month != null
    if (choice.kind === 'platform') return platform.trim().length > 0
    if (choice.kind === 'off') return offOnly
    return sort.key === choice.key && !(choice.key === 'date' && sort.dir === 'desc')
  }

  return (
    <div
      ref={rootRef}
      role="group"
      aria-label="Φίλτρο ιστορικού"
      className="fixed bottom-[calc(72px+env(safe-area-inset-bottom))] left-1/2 z-40 -translate-x-1/2 lg:hidden"
    >
      {panel === 'month' ? (
        <div className="absolute bottom-full left-1/2 mb-2 w-max max-w-[calc(100vw-24px)] -translate-x-1/2 rounded-2xl bg-[#111318] p-3 text-white shadow-lg dark:border dark:border-white/15 dark:bg-[#222226]/95 dark:text-[#F4F4F5] dark:backdrop-blur-md">
          <MonthWheel value={draftMonth} onChange={setDraftMonth} />
          <button
            type="button"
            onClick={() => {
              onMonth(draftMonth)
              close()
            }}
            className="mt-2 h-9 w-full rounded-full bg-white text-sm font-medium text-[#111318] dark:bg-[#F4F4F5] dark:text-[#0A0A0C]"
          >
            Εφαρμογή
          </button>
        </div>
      ) : null}
      {panel === 'platform' ? (
        <div className="absolute bottom-full left-1/2 mb-2 flex w-max max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-2 rounded-2xl bg-[#111318] p-3 text-white shadow-lg dark:border dark:border-white/15 dark:bg-[#222226]/95 dark:text-[#F4F4F5] dark:backdrop-blur-md">
          <input
            value={draftPlatform}
            onChange={(event) => setDraftPlatform(event.target.value)}
            placeholder="Wolt, efood…"
            aria-label="Πλατφόρμα"
            className="h-9 w-40 rounded-full bg-white/10 px-3 text-base text-white outline-none placeholder:text-white/50 md:text-sm"
          />
          <button
            type="button"
            onClick={() => {
              onPlatform(draftPlatform.trim())
              close()
            }}
            className="h-9 rounded-full bg-white px-3 text-sm font-medium text-[#111318] dark:bg-[#F4F4F5] dark:text-[#0A0A0C]"
          >
            Εφαρμογή
          </button>
        </div>
      ) : null}
      <div
        className={cn(
          'rounded-full transition-all duration-200 ease-out motion-reduce:transition-none',
          HISTORY_PILL,
          open
            ? 'flex max-w-[calc(100vw-24px)] items-center gap-0.5 overflow-x-auto p-1'
            : 'flex items-center',
        )}
      >
        {open ? (
          PILL_OPTIONS.map((option) => {
            const selected = optionPressed(option.choice)
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={selected}
                onClick={() => choose(option.choice)}
                className={cn(
                  'shrink-0 rounded-full px-3 py-2 text-sm whitespace-nowrap',
                  selected
                    ? 'bg-white font-medium text-[#111318] dark:bg-[#F4F4F5] dark:text-[#0A0A0C]'
                    : 'bg-transparent text-white/80 dark:text-[#F4F4F5]/80',
                )}
              >
                {option.label}
              </button>
            )
          })
        ) : (
          <div className="flex items-center">
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen(true)}
              className={cn(
                'flex items-center gap-2 py-2.5 pl-4 text-sm font-medium',
                isDefaultHistoryFilter(sort, month, platform, offOnly) ? 'pr-4' : 'pr-1',
              )}
            >
              <Funnel weight="regular" size={16} aria-hidden />
              {historyPillLabel(sort, month, platform, offOnly)}
            </button>
            {isDefaultHistoryFilter(sort, month, platform, offOnly) ? null : (
              <button
                type="button"
                aria-label="Καθαρισμός φίλτρου"
                onClick={clearFilters}
                className="mr-1.5 grid size-7 place-items-center rounded-full text-white/80 hover:bg-white/10 dark:text-[#F4F4F5]/80"
              >
                <X weight="regular" size={14} aria-hidden />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

const CELL = 'border-b border-[var(--border-default)] px-4 py-2 first:pl-0 last:pr-0'

function SortCaret({ active, ascending }: { active: boolean; ascending: boolean }) {
  return (
    <CaretDown
      weight="regular"
      size={12}
      aria-hidden
      className={cn(
        'shrink-0 text-[var(--text-muted)] transition-transform duration-200 ease-out motion-reduce:transition-none',
        active && 'text-[var(--text-secondary)]',
        ascending && 'rotate-180',
      )}
    />
  )
}

function HistoryTableRow({
  entry,
  presetColor,
  presetName,
  onOpen,
  onDelete,
}: {
  entry: WorkEntryRow
  presetColor?: string | null
  presetName?: string | null
  onOpen: () => void
  onDelete: () => void
}) {
  const off = isOffEntry(entry)
  const dateLabel = format(parseISO(entry.date.slice(0, 10)), 'd MMM yyyy', { locale: el })
  return (
    <tr onClick={onOpen} onDoubleClick={onOpen} className="cursor-pointer hover:bg-[var(--bg-subtle)] last:[&>td]:border-b-0">
      <td className={cn(CELL, 'text-left font-medium')}>
        <span className="inline-flex max-w-full items-center gap-2">
          <span className="truncate">{dateLabel}</span>
          {!off && presetColor ? (
            <span
              role="img"
              aria-label={presetName ? `Βάρδια: ${presetName}` : 'Προαποθηκευμένη βάρδια'}
              title={presetName ?? undefined}
              className="size-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: presetColor }}
            />
          ) : null}
        </span>
      </td>
      <td className={cn(CELL, 'text-left text-[var(--text-secondary)]')}>{entry.platform?.trim() || '—'}</td>
      <td className={cn(CELL, 'text-right font-medium tabular-nums')}>{money(entryNet(entry))}</td>
      <td className={cn(CELL, 'text-right text-[var(--text-secondary)] tabular-nums')}>{num(asNumber(entry.hours))}</td>
      <td className={cn(CELL, 'text-right text-[var(--text-secondary)] tabular-nums')}>{num(asNumber(entry.orders))}</td>
      <td className={cn(CELL, 'text-right')} onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}>
        <EntryActionsMenu onOpen={onOpen} onDelete={onDelete} />
      </td>
    </tr>
  )
}
