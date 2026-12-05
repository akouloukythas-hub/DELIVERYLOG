import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { format, parseISO, startOfISOWeek } from 'date-fns'
import { QueryErrorBanner } from '../components/QueryErrorBanner'
import { useActiveWorkspaceId } from '../hooks/useActiveWorkspaceId'
import { useAnalytics } from '../hooks/useAnalytics'
import { useDbUserId } from '../hooks/useDbUserId'
import {
  getDefaultCustomRange,
  resolveDashboardPeriod,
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

function revenue(e: WorkEntryRow) {
  return (e.daily_wage ?? 0) + (e.tips ?? 0)
}

function asNumber(value: unknown) {
  const n = Number(value ?? 0)
  return Number.isFinite(n) ? n : 0
}

const COLORS = ['#c084fc', '#60a5fa', '#34d399', '#fbbf24', '#fb7185', '#a78bfa']

function KpiCard({
  icon,
  label,
  value,
  detail,
  accent = 'from-fuchsia-400 to-indigo-400',
}: {
  icon: string
  label: string
  value: string
  detail: string
  accent?: string
}) {
  return (
    <div className="app-card p-4 transition hover:-translate-y-0.5 hover:ring-white/15">
      <div className="flex items-center justify-between gap-3">
        <div className="text-xs font-medium uppercase tracking-[0.18em] text-[var(--muted)]">
          {label}
        </div>
        <div className={`grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br ${accent} text-base shadow-lg shadow-black/20`}>
          {icon}
        </div>
      </div>
      <div className="mt-4 text-2xl font-semibold tracking-tight">{value}</div>
      <div className="mt-2 text-xs leading-5 text-[var(--muted2)]">{detail}</div>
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
  children: React.ReactNode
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
        <div className="rounded-full bg-white/5 px-2.5 py-1 text-xs text-[var(--muted2)] ring-1 ring-white/10">
          {isLoading ? 'Loading' : empty ? 'No data' : rangeLabel}
        </div>
      </div>
      <div className="mt-4 h-64">
        {isLoading ? (
          <div className="h-full w-full animate-pulse rounded-xl bg-white/5" />
        ) : empty ? (
          <div className="grid h-full place-items-center rounded-xl bg-white/5 p-6 text-center text-sm text-[var(--muted)]">
            <div>
              <div className="text-2xl">🗂️</div>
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
  const [committedPeriod, setCommittedPeriod] = useState<ResolvedDashboardPeriod>(() => {
    const resolved = resolveDashboardPeriod('month')
    if (!resolved) throw new Error('Month period failed to resolve')
    return resolved
  })

  useEffect(() => {
    const next = resolveDashboardPeriod(period, customRange)
    if (!next) return
    setCommittedPeriod((current) =>
      current.startDate === next.startDate &&
      current.endDate === next.endDate &&
      current.label === next.label &&
      current.shortLabel === next.shortLabel
        ? current
        : next,
    )
  }, [period, customRange])

  const analytics = useAnalytics({
    startDate: committedPeriod.startDate,
    endDate: committedPeriod.endDate,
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

  // Missing user/workspace after fetch = sync still racing, not a hard failure.
  const workspaceNotReady =
    !bootstrapError &&
    !workspaceQuery.isLoading &&
    !dbUserId.isLoading &&
    dbUserId.isFetched &&
    (!dbUserId.data || !workspaceId)

  const dailySeries = useMemo(() => {
    const map = new Map<string, { date: string; total: number; tips: number }>()
    for (const e of entries) {
      const key = e.date
      const cur = map.get(key) ?? { date: key, total: 0, tips: 0 }
      cur.total += revenue(e)
      cur.tips += e.tips ?? 0
      map.set(key, cur)
    }
    return [...map.values()].sort((a, b) => a.date.localeCompare(b.date))
  }, [entries])

  const weekdaySeries = useMemo(() => {
    const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
    const buckets = new Array(7).fill(0).map((_, i) => ({ day: names[i], hours: 0 }))
    for (const e of entries) {
      const d = parseISO(e.date)
      const idx = (d.getDay() + 6) % 7 // Mon=0 ... Sun=6
      buckets[idx].hours += e.hours ?? 0
    }
    return buckets
  }, [entries])

  const platformSeries = useMemo(() => {
    const map = new Map<string, number>()
    for (const e of entries) {
      const p = (e.platform ?? 'Unknown').trim() || 'Unknown'
      map.set(p, (map.get(p) ?? 0) + revenue(e))
    }
    return [...map.entries()]
      .map(([platform, value]) => ({ platform, value }))
      .sort((a, b) => b.value - a.value)
  }, [entries])

  const fuelWeeklySeries = useMemo(() => {
    const map = new Map<
      string,
      { week: string; fuelPriceSum: number; fuelPriceN: number; liters: number; km: number }
    >()

    for (const e of entries) {
      const d = startOfISOWeek(parseISO(e.date))
      const key = format(d, 'yyyy-MM-dd')
      const cur =
        map.get(key) ??
        { week: key, fuelPriceSum: 0, fuelPriceN: 0, liters: 0, km: 0 }

      if ((e.fuel_price_per_liter ?? 0) > 0) {
        cur.fuelPriceSum += e.fuel_price_per_liter ?? 0
        cur.fuelPriceN += 1
      }

      cur.liters += e.fuel_liters ?? 0
      cur.km += e.km ?? 0

      map.set(key, cur)
    }

    return [...map.values()]
      .sort((a, b) => a.week.localeCompare(b.week))
      .map((w) => ({
        week: w.week,
        fuelPrice: w.fuelPriceN > 0 ? w.fuelPriceSum / w.fuelPriceN : 0,
        consumption: w.km > 0 ? (w.liters / w.km) * 100 : 0,
      }))
  }, [entries])

  const isLoading = entriesQuery.isLoading
  const isEmpty = entries.length === 0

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
                      className="rounded-md bg-transparent px-2 py-1 text-sm ring-1 ring-[var(--border)]"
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
                      className="rounded-md bg-transparent px-2 py-1 text-sm ring-1 ring-[var(--border)]"
                    />
                  </label>
                </div>
                {customError ? (
                  <p className="mt-2 text-xs text-[var(--danger)]">{customError}</p>
                ) : null}
              </div>
            ) : null}
            <div className="mt-4 text-xs font-medium tracking-[0.04em] text-[var(--brand)]">
              {committedPeriod.label}
            </div>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight">Dashboard</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
              See what you earned, how efficiently you drove, and where your best delivery days came from.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/work-log" className="btn-primary px-4 py-2 text-sm font-medium">
              + Add entry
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
                : `You made ${money(analytics.totalComp)} net from ${num(analytics.totalOrders)} orders. ${committedPeriod.label}.`}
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
          icon="💶"
          label="Total Pay"
          value={isLoading ? '—' : money(analytics.totalComp)}
          detail={`Revenue ${isLoading ? '—' : money(analytics.totalRevenue)} • Expenses ${isLoading ? '—' : money(analytics.totalExpenses)}`}
        />
        <KpiCard
          icon="⏱️"
          label="Avg Hourly"
          value={isLoading ? '—' : `${money(analytics.avgHourly)}/h`}
          detail="Net pay divided by total logged hours."
          accent="from-sky-400 to-cyan-400"
        />
        <KpiCard
          icon="🛣️"
          label="Route Efficiency"
          value={isLoading ? '—' : `${num(analytics.avgConsumptionPer100)} L/100km`}
          detail={isLoading ? '—' : `${money(analytics.costPerKm)}/km average cost`}
          accent="from-emerald-400 to-teal-400"
        />
        <KpiCard
          icon="📦"
          label="Orders"
          value={isLoading ? '—' : num(analytics.totalOrders)}
          detail={`Avg/day ${isLoading ? '—' : num(analytics.avgOrdersPerDay)}`}
          accent="from-amber-300 to-orange-400"
        />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <ChartCard
          title="Daily revenue (Total vs Tips)"
          subtitle="Track gross earnings and tips over time."
          isLoading={isLoading}
          empty={isEmpty}
          rangeLabel={committedPeriod.shortLabel}
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={dailySeries}>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis
                dataKey="date"
                minTickGap={24}
                interval="preserveStartEnd"
                tick={{ fill: '#a1a1aa', fontSize: 12 }}
              />
              <YAxis tick={{ fill: '#a1a1aa', fontSize: 12 }} />
              <Tooltip
                contentStyle={{
                  background: '#18181b',
                  border: '1px solid #27272a',
                  borderRadius: 12,
                }}
                formatter={(value, name) => [name === 'hours' ? `${num(asNumber(value))}h` : money(asNumber(value)), name]}
              />
              <Legend />
              <Area
                type="monotone"
                dataKey="total"
                name="Total"
                stroke="#c084fc"
                fill="rgba(192,132,252,0.18)"
                dot={dailySeries.length === 1 ? { r: 4 } : false}
              />
              <Area
                type="monotone"
                dataKey="tips"
                name="Tips"
                stroke="#60a5fa"
                fill="rgba(96,165,250,0.14)"
                dot={dailySeries.length === 1 ? { r: 4 } : false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Hours by weekday"
          subtitle="Spot your busiest delivery days."
          isLoading={isLoading}
          empty={isEmpty}
          rangeLabel={committedPeriod.shortLabel}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={weekdaySeries}>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis
                dataKey="day"
                minTickGap={24}
                interval="preserveStartEnd"
                tick={{ fill: '#a1a1aa', fontSize: 12 }}
              />
              <YAxis tick={{ fill: '#a1a1aa', fontSize: 12 }} />
              <Tooltip
                contentStyle={{
                  background: '#18181b',
                  border: '1px solid #27272a',
                  borderRadius: 12,
                }}
                formatter={(value) => `${num(asNumber(value))}h`}
              />
              <Bar dataKey="hours" fill="rgba(192,132,252,0.5)" stroke="#c084fc" />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Revenue by platform"
          subtitle="Understand which platforms drive your income."
          isLoading={isLoading}
          empty={isEmpty}
          rangeLabel={committedPeriod.shortLabel}
        >
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Tooltip
                contentStyle={{
                  background: '#18181b',
                  border: '1px solid #27272a',
                  borderRadius: 12,
                }}
                formatter={(value) => money(asNumber(value))}
              />
              <Legend />
              <Pie
                data={platformSeries}
                dataKey="value"
                nameKey="platform"
                outerRadius={90}
              >
                {platformSeries.map((_, i) => (
                  <Cell key={i} fill={COLORS[i % COLORS.length]} />
                ))}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Fuel price & consumption trend (weekly)"
          subtitle="Compare fuel price with vehicle consumption."
          isLoading={isLoading}
          empty={isEmpty}
          rangeLabel={committedPeriod.shortLabel}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={fuelWeeklySeries}>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis
                dataKey="week"
                minTickGap={24}
                interval="preserveStartEnd"
                tick={{ fill: '#a1a1aa', fontSize: 12 }}
              />
              <YAxis tick={{ fill: '#a1a1aa', fontSize: 12 }} />
              <Tooltip
                contentStyle={{
                  background: '#18181b',
                  border: '1px solid #27272a',
                  borderRadius: 12,
                }}
                formatter={(value, name) => [name === 'Fuel €/L' ? money(asNumber(value)) : `${num(asNumber(value))} L/100km`, name]}
              />
              <Legend />
              <Line
                type="monotone"
                dataKey="fuelPrice"
                name="Fuel €/L"
                stroke="#60a5fa"
                dot={fuelWeeklySeries.length === 1 ? { r: 4 } : false}
              />
              <Line
                type="monotone"
                dataKey="consumption"
                name="L/100km"
                stroke="#c084fc"
                dot={fuelWeeklySeries.length === 1 ? { r: 4 } : false}
              />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>
    </section>
  )
}

