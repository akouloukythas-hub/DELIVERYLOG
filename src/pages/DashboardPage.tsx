import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  ChartBar,
  CurrencyEur,
  HandCoins,
  Package,
  Plus,
  Timer,
} from '@phosphor-icons/react'
import { Numeric } from '../components/Numeric'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { addMonths, differenceInCalendarDays, format, parseISO, startOfMonth } from 'date-fns'
import { el } from 'date-fns/locale'
import { QueryErrorBanner } from '../components/QueryErrorBanner'
import { useActiveWorkspaceId } from '../hooks/useActiveWorkspaceId'
import {
  entryFuelCost,
  entryNet,
  entryRevenue,
  percentDelta,
  useAnalytics,
} from '../hooks/useAnalytics'
import { useDbUserId } from '../hooks/useDbUserId'
import {
  getDefaultCustomRange,
  previousDashboardPeriod,
  resolveDashboardPeriod,
  trailingTwelveMonths,
  type CustomDateRange,
  type DashboardPeriod,
  type ResolvedDashboardPeriod,
} from '../lib/dashboardPeriod'
import type { WorkEntryRow } from '../lib/types'

const PERIODS: { id: DashboardPeriod; label: string }[] = [
  { id: 'day', label: 'Ημερήσια' },
  { id: 'week', label: 'Εβδομαδιαία' },
  { id: 'month', label: 'Μηνιαία' },
  { id: 'year', label: 'Ετήσια' },
  { id: 'custom', label: 'Προσαρμογή' },
]

const WEEKDAYS = ['Δευ', 'Τρι', 'Τετ', 'Πεμ', 'Παρ', 'Σαβ', 'Κυρ']

const TOOLTIP_STYLE = {
  background: '#18181b',
  border: '1px solid #27272a',
  borderRadius: 12,
  fontVariantNumeric: 'tabular-nums',
}

const AXIS_TICK = { fill: '#a1a1aa', fontSize: 12 }

type CommittedPeriod = ResolvedDashboardPeriod & { kind: DashboardPeriod }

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

function asNumber(value: unknown) {
  const n = Number(value ?? 0)
  return Number.isFinite(n) ? n : 0
}

function deltaLabel(delta: number | null, pending: boolean) {
  if (pending) return '…'
  if (delta == null) return '—'
  const formatted = new Intl.NumberFormat('el-GR', {
    maximumFractionDigits: 1,
    signDisplay: 'exceptZero',
  }).format(delta)
  return `${formatted}% έναντι προηγ. περιόδου`
}

function deltaClass(delta: number | null, pending: boolean) {
  if (pending || delta == null || delta === 0) return 'text-[var(--muted2)]'
  return delta > 0 ? 'text-emerald-400' : 'text-rose-400'
}

function bucketLabel(key: string) {
  const parsed = parseISO(key.length === 7 ? `${key}-01` : key)
  return format(parsed, key.length === 7 ? 'MMM yy' : 'd MMM', { locale: el })
}

function chartGrain(period: CommittedPeriod): 'day' | 'month' {
  if (period.kind === 'year') return 'month'
  const days = differenceInCalendarDays(parseISO(period.endDate), parseISO(period.startDate)) + 1
  return days > 62 ? 'month' : 'day'
}

function timeSeries(entries: WorkEntryRow[], grain: 'day' | 'month') {
  const map = new Map<string, { key: string; revenue: number; fuel: number; liters: number; km: number }>()
  for (const e of entries) {
    const day = e.date.slice(0, 10)
    const key = grain === 'month' ? day.slice(0, 7) : day
    const cur = map.get(key) ?? { key, revenue: 0, fuel: 0, liters: 0, km: 0 }
    cur.revenue += entryRevenue(e)
    cur.fuel += entryFuelCost(e)
    cur.liters += e.fuel_liters ?? 0
    cur.km += e.km ?? 0
    map.set(key, cur)
  }
  return [...map.values()]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((row) => ({
      label: bucketLabel(row.key),
      revenue: row.revenue,
      fuel: row.fuel,
      litersPer100: row.km > 0 ? (row.liters / row.km) * 100 : 0,
      eurPer100: row.km > 0 ? (row.fuel / row.km) * 100 : 0,
    }))
}

function weekdaySeries(entries: WorkEntryRow[]) {
  const buckets = WEEKDAYS.map((day) => ({ day, net: 0, hours: 0 }))
  for (const e of entries) {
    const idx = (parseISO(e.date.slice(0, 10)).getDay() + 6) % 7
    buckets[idx].net += entryNet(e)
    buckets[idx].hours += e.hours ?? 0
  }
  return buckets.map((bucket) => ({
    day: bucket.day,
    hourly: bucket.hours > 0 ? bucket.net / bucket.hours : 0,
  }))
}

function seasonalSeries(entries: WorkEntryRow[], startDate: string, endDate: string) {
  const keys: string[] = []
  let cursor = startOfMonth(parseISO(startDate))
  const last = startOfMonth(parseISO(endDate))
  while (cursor <= last) {
    keys.push(format(cursor, 'yyyy-MM'))
    cursor = addMonths(cursor, 1)
  }
  const buckets = new Map(keys.map((key) => [key, { net: 0, hours: 0, orders: 0 }]))
  for (const e of entries) {
    const cur = buckets.get(e.date.slice(0, 7))
    if (!cur) continue
    cur.net += entryNet(e)
    cur.hours += e.hours ?? 0
    cur.orders += e.orders ?? 0
  }
  return keys.map((key) => {
    const cur = buckets.get(key)!
    return {
      label: bucketLabel(key),
      hourly: cur.hours > 0 ? cur.net / cur.hours : 0,
      ordersPerHour: cur.hours > 0 ? cur.orders / cur.hours : 0,
    }
  })
}

function KpiCard({
  icon,
  label,
  value,
  delta,
  deltaPending,
  accent = 'from-fuchsia-400 to-indigo-400',
}: {
  icon: ReactNode
  label: string
  value: string
  delta: number | null
  deltaPending: boolean
  accent?: string
}) {
  return (
    <div className="app-card p-4 transition hover:-translate-y-0.5 hover:ring-white/15">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 text-xs font-medium uppercase leading-4 tracking-[0.12em] text-[var(--muted)]">
          {label}
        </div>
        <div className={`grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br ${accent} text-white shadow-lg shadow-black/20`}>
          {icon}
        </div>
      </div>
      <div className="mt-4 text-2xl font-semibold tracking-tight tabular-nums">{value}</div>
      <div className={`mt-2 text-xs leading-5 tabular-nums ${deltaClass(delta, deltaPending)}`}>
        {deltaLabel(delta, deltaPending)}
      </div>
    </div>
  )
}

function ChartCard({
  title,
  subtitle,
  children,
  isLoading,
  empty,
  rangeLabel,
}: {
  title: string
  subtitle: string
  children: ReactNode
  isLoading: boolean
  empty: boolean
  rangeLabel: string
}) {
  return (
    <div className="app-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-sm font-medium">{title}</div>
          <div className="mt-1 text-xs text-[var(--muted2)]">{subtitle}</div>
        </div>
        <div className="rounded-full bg-white/5 px-2.5 py-1 text-xs text-[var(--muted2)] tabular-nums ring-1 ring-white/10">
          {isLoading ? 'Loading' : empty ? 'No data' : rangeLabel}
        </div>
      </div>
      <div className="mt-4 h-64">
        {isLoading ? (
          <div className="h-full w-full animate-pulse rounded-xl bg-white/5" />
        ) : empty ? (
          <div className="grid h-full place-items-center rounded-xl bg-white/5 p-6 text-center text-sm text-[var(--muted)]">
            <div>
              <ChartBar weight="regular" size={28} className="mx-auto text-[var(--muted2)]" aria-hidden />
              <div className="mt-2 font-medium text-[var(--fg)]">No entries yet</div>
              <div className="mt-1">Add a shift or import a CSV to unlock this chart.</div>
            </div>
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  )
}

export function DashboardPage() {
  const [period, setPeriod] = useState<DashboardPeriod>('month')
  const [customRange, setCustomRange] = useState<CustomDateRange>(getDefaultCustomRange)
  const [committedPeriod, setCommittedPeriod] = useState<CommittedPeriod>(() => {
    const resolved = resolveDashboardPeriod('month')
    if (!resolved) throw new Error('Month period failed to resolve')
    return { ...resolved, kind: 'month' }
  })

  useEffect(() => {
    const next = resolveDashboardPeriod(period, customRange)
    if (!next) return
    setCommittedPeriod((current) =>
      current.startDate === next.startDate &&
      current.endDate === next.endDate &&
      current.label === next.label &&
      current.shortLabel === next.shortLabel &&
      current.kind === period
        ? current
        : { ...next, kind: period },
    )
  }, [period, customRange])

  const previousPeriod = previousDashboardPeriod(committedPeriod.kind, committedPeriod)
  const seasonalRange = trailingTwelveMonths(committedPeriod.endDate)

  const analytics = useAnalytics({
    startDate: committedPeriod.startDate,
    endDate: committedPeriod.endDate,
  })
  const previousAnalytics = useAnalytics({
    startDate: previousPeriod?.startDate ?? committedPeriod.startDate,
    endDate: previousPeriod?.endDate ?? committedPeriod.endDate,
  })
  const seasonal = useAnalytics({
    startDate: seasonalRange?.startDate ?? committedPeriod.startDate,
    endDate: seasonalRange?.endDate ?? committedPeriod.endDate,
  })
  const workspaceQuery = useActiveWorkspaceId()
  const dbUserId = useDbUserId()
  const workspaceId = workspaceQuery.workspaceId
  const entriesQuery = analytics.query

  const entries = analytics.entries

  const customError =
    period !== 'custom'
      ? null
      : !customRange.from || !customRange.to
        ? 'Επιλέξτε και τις δύο ημερομηνίες'
        : customRange.from > customRange.to
          ? 'Η έναρξη πρέπει να είναι πριν ή ίση με τη λήξη'
          : null

  const bootstrapError =
    (dbUserId.isError &&
      (dbUserId.error instanceof Error
        ? dbUserId.error.message
        : 'User lookup failed')) ||
    (workspaceQuery.isError &&
      (workspaceQuery.error instanceof Error
        ? workspaceQuery.error.message
        : 'Workspace lookup failed')) ||
    (entriesQuery.isError &&
      (entriesQuery.error instanceof Error
        ? entriesQuery.error.message
        : 'Failed to load entries')) ||
    null

  const workspaceNotReady =
    !bootstrapError &&
    !workspaceQuery.isLoading &&
    !dbUserId.isLoading &&
    dbUserId.isFetched &&
    (!dbUserId.data || !workspaceId)

  const grain = useMemo(() => chartGrain(committedPeriod), [committedPeriod])

  const flowSeries = useMemo(() => timeSeries(entries, grain), [entries, grain])
  const weekday = useMemo(() => weekdaySeries(entries), [entries])
  const months = useMemo(
    () =>
      seasonalSeries(
        seasonal.entries,
        seasonalRange?.startDate ?? committedPeriod.startDate,
        seasonalRange?.endDate ?? committedPeriod.endDate,
      ),
    [seasonal.entries, seasonalRange, committedPeriod.startDate, committedPeriod.endDate],
  )

  const isLoading = entriesQuery.isLoading
  const isEmpty = entries.length === 0
  const deltaPending = isLoading || previousAnalytics.query.isLoading
  const canCompare = previousPeriod != null

  function delta(current: number, previous: number) {
    if (!canCompare || deltaPending) return null
    return percentDelta(current, previous)
  }

  return (
    <section className="space-y-6">
      <header className="app-card overflow-hidden p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div role="group" aria-label="Περίοδος" className="flex flex-wrap gap-2">
              {PERIODS.map((item) => {
                const selected = period === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setPeriod(item.id)}
                    className={
                      selected
                        ? 'btn-primary px-3 py-2 text-sm font-medium'
                        : 'btn-secondary px-3 py-2 text-sm text-[var(--muted)] hover:bg-white/10 hover:text-[var(--fg)]'
                    }
                  >
                    {item.label}
                  </button>
                )
              })}
            </div>
            {period === 'custom' ? (
              <div className="mt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2 text-xs text-[var(--muted)]">
                    Από
                    <input
                      type="date"
                      value={customRange.from}
                      onChange={(event) =>
                        setCustomRange((current) => ({ ...current, from: event.target.value }))
                      }
                      className="rounded-md bg-transparent px-2 py-1 text-sm tabular-nums ring-1 ring-[var(--border)]"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-xs text-[var(--muted)]">
                    Έως
                    <input
                      type="date"
                      value={customRange.to}
                      onChange={(event) =>
                        setCustomRange((current) => ({ ...current, to: event.target.value }))
                      }
                      className="rounded-md bg-transparent px-2 py-1 text-sm tabular-nums ring-1 ring-[var(--border)]"
                    />
                  </label>
                </div>
                {customError ? (
                  <p className="mt-2 text-xs text-[var(--danger)]">{customError}</p>
                ) : null}
              </div>
            ) : null}
            <div className="mt-4 text-xs font-medium tracking-[0.04em] text-[var(--brand)] tabular-nums">
              {committedPeriod.label}
            </div>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight">Dashboard</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
              See what you earned, how efficiently you drove, and where your best delivery days came from.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/work-log" className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium">
              <Plus weight="regular" size={16} aria-hidden />
              Add entry
            </Link>
            <Link to="/import" className="btn-secondary px-4 py-2 text-sm text-[var(--muted)] hover:bg-white/10 hover:text-[var(--fg)]">
              Import CSV
            </Link>
          </div>
        </div>
        <div className="mt-5 rounded-2xl bg-white/[0.04] p-4 ring-1 ring-white/10">
          <div className="text-sm text-[var(--muted)]">
            {isLoading
              ? 'Loading your delivery performance…'
              : isEmpty
                ? 'Start by adding your first shift or importing a CSV.'
                : (
                    <>
                      You made <Numeric>{money(analytics.totalComp)}</Numeric> net from{' '}
                      <Numeric>{num(analytics.totalOrders)}</Numeric> orders.{' '}
                      <Numeric>{committedPeriod.label}</Numeric>.
                    </>
                  )}
          </div>
        </div>
      </header>

      {bootstrapError ? (
        <QueryErrorBanner title="Could not load data" message={bootstrapError} />
      ) : null}
      {workspaceNotReady ? (
        <QueryErrorBanner
          title="Workspace not ready"
          message="Δεν βρέθηκε workspace για τον λογαριασμό σου. Έλεγξε το Account sync (και Retry) πριν συνεχίσεις."
        />
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          icon={<CurrencyEur weight="regular" size={18} aria-hidden />}
          label="Καθαρά έσοδα"
          value={isLoading ? '—' : money(analytics.totalComp)}
          delta={delta(analytics.totalComp, previousAnalytics.totalComp)}
          deltaPending={deltaPending}
        />
        <KpiCard
          icon={<Timer weight="regular" size={18} aria-hidden />}
          label="Καθαρή ωριαία"
          value={isLoading ? '—' : `${money(analytics.avgHourly)}/h`}
          delta={delta(analytics.avgHourly, previousAnalytics.avgHourly)}
          deltaPending={deltaPending}
          accent="from-sky-400 to-cyan-400"
        />
        <KpiCard
          icon={<Package weight="regular" size={18} aria-hidden />}
          label="Παραγγελίες / ώρα"
          value={isLoading ? '—' : num(analytics.ordersPerHour)}
          delta={delta(analytics.ordersPerHour, previousAnalytics.ordersPerHour)}
          deltaPending={deltaPending}
          accent="from-amber-300 to-orange-400"
        />
        <KpiCard
          icon={<HandCoins weight="regular" size={18} aria-hidden />}
          label="Μέσο tip / παραγγελία"
          value={isLoading ? '—' : money(analytics.avgTipPerOrder)}
          delta={delta(analytics.avgTipPerOrder, previousAnalytics.avgTipPerOrder)}
          deltaPending={deltaPending}
          accent="from-emerald-400 to-teal-400"
        />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <ChartCard
          title="Έσοδα και καύσιμα"
          subtitle="Μεροκάματο και tips απέναντι στο κόστος καυσίμου."
          isLoading={isLoading}
          empty={isEmpty}
          rangeLabel={committedPeriod.shortLabel}
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={flowSeries}>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis dataKey="label" minTickGap={24} interval="preserveStartEnd" tick={AXIS_TICK} />
              <YAxis tick={AXIS_TICK} />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                formatter={(value, name) => [money(asNumber(value)), name]}
              />
              <Legend />
              <Area
                type="monotone"
                dataKey="revenue"
                name="Έσοδα"
                stroke="#c084fc"
                fill="rgba(192,132,252,0.18)"
                dot={flowSeries.length === 1 ? { r: 4 } : false}
              />
              <Area
                type="monotone"
                dataKey="fuel"
                name="Καύσιμα"
                stroke="#fbbf24"
                fill="rgba(251,191,36,0.14)"
                dot={flowSeries.length === 1 ? { r: 4 } : false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Απόδοση ανά ημέρα"
          subtitle="Καθαρά €/h από Δευτέρα έως Κυριακή."
          isLoading={isLoading}
          empty={isEmpty}
          rangeLabel={committedPeriod.shortLabel}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={weekday}>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis dataKey="day" tick={AXIS_TICK} />
              <YAxis tick={AXIS_TICK} />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                formatter={(value) => [`${money(asNumber(value))}/h`, 'Καθαρή ωριαία']}
              />
              <Bar dataKey="hourly" name="Καθαρή ωριαία" fill="rgba(192,132,252,0.5)" stroke="#c084fc" />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Εποχική τάση"
          subtitle="Μηνιαία καθαρή ωριαία και παραγγελίες ανά ώρα."
          isLoading={seasonal.query.isLoading}
          empty={seasonal.entries.length === 0}
          rangeLabel="12 μήνες"
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={months} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis dataKey="label" minTickGap={16} interval="preserveStartEnd" tick={AXIS_TICK} />
              <YAxis yAxisId="hourly" tick={AXIS_TICK} />
              <YAxis yAxisId="orders" orientation="right" tick={AXIS_TICK} />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                formatter={(value, name) => [
                  name === 'Παραγγελίες/ώρα' ? num(asNumber(value)) : `${money(asNumber(value))}/h`,
                  name,
                ]}
              />
              <Legend />
              <Line
                yAxisId="hourly"
                type="monotone"
                dataKey="hourly"
                name="€/h"
                stroke="#c084fc"
                dot={months.length === 1 ? { r: 4 } : false}
              />
              <Line
                yAxisId="orders"
                type="monotone"
                dataKey="ordersPerHour"
                name="Παραγγελίες/ώρα"
                stroke="#60a5fa"
                dot={months.length === 1 ? { r: 4 } : false}
              />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Κατανάλωση"
          subtitle="Λίτρα και κόστος καυσίμου ανά 100 km."
          isLoading={isLoading}
          empty={isEmpty}
          rangeLabel={committedPeriod.shortLabel}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={flowSeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis dataKey="label" minTickGap={24} interval="preserveStartEnd" tick={AXIS_TICK} />
              <YAxis yAxisId="liters" tick={AXIS_TICK} />
              <YAxis yAxisId="euros" orientation="right" tick={AXIS_TICK} />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                formatter={(value, name) => [
                  name === 'L/100km' ? `${num(asNumber(value))} L` : money(asNumber(value)),
                  name,
                ]}
              />
              <Legend />
              <Line
                yAxisId="liters"
                type="monotone"
                dataKey="litersPer100"
                name="L/100km"
                stroke="#c084fc"
                dot={flowSeries.length === 1 ? { r: 4 } : false}
              />
              <Line
                yAxisId="euros"
                type="monotone"
                dataKey="eurPer100"
                name="€/100km"
                stroke="#34d399"
                dot={flowSeries.length === 1 ? { r: 4 } : false}
              />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>
    </section>
  )
}
