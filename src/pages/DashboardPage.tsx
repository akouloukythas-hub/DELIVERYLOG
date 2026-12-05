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
import { usePageChrome } from '../components/PageChrome'
import { cn } from '../lib/utils'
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
  background: 'var(--bg-surface)',
  border: 'none',
  borderRadius: 12,
  boxShadow: 'var(--shadow)',
  color: 'var(--text-primary)',
  fontVariantNumeric: 'tabular-nums',
}

const AXIS_TICK = { fill: 'var(--text-muted)', fontSize: 12 }
const GRID_STROKE = 'var(--border-default)'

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

function splitAmount(amount: number) {
  const formatted = new Intl.NumberFormat('el-GR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(amount))
  const [whole, fraction = '00'] = formatted.split(',')
  return { sign: amount < 0 ? '−' : '', whole, fraction }
}

function HeroNumber({
  amount,
  currency = false,
  suffix,
}: {
  amount: number
  currency?: boolean
  suffix?: string
}) {
  const parts = splitAmount(amount)
  return (
    <span className="tabular-nums">
      <span className="text-3xl font-semibold leading-[1.1] text-[var(--text-primary)]">
        {parts.sign}
        {parts.whole}
      </span>
      <span className="text-lg font-medium text-[var(--text-muted)]">
        ,{parts.fraction}
        {currency ? ' €' : ''}
        {suffix ?? ''}
      </span>
    </span>
  )
}

function DeltaPill({
  delta,
  pending,
  lowerIsBetter = false,
}: {
  delta: number | null
  pending: boolean
  lowerIsBetter?: boolean
}) {
  if (pending) {
    return (
      <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--text-muted)]">
        …
      </span>
    )
  }
  if (delta == null) {
    return (
      <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--text-muted)]">
        —
      </span>
    )
  }
  const rising = delta > 0
  const favorable = delta === 0 ? null : lowerIsBetter ? !rising : rising
  const tone =
    favorable == null
      ? 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
      : favorable
        ? 'bg-[var(--positive-bg)] text-[var(--positive)]'
        : 'bg-[var(--negative-bg)] text-[var(--negative)]'
  const formatted = new Intl.NumberFormat('el-GR', {
    maximumFractionDigits: 1,
    signDisplay: 'exceptZero',
  }).format(delta)
  const arrow = delta === 0 ? '' : rising ? '↗ ' : '↘ '
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium tabular-nums ${tone}`}>
      {arrow}
      {formatted}%
    </span>
  )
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
  lowerIsBetter = false,
}: {
  icon: ReactNode
  label: string
  value: ReactNode
  delta: number | null
  deltaPending: boolean
  lowerIsBetter?: boolean
}) {
  return (
    <div className="app-card p-4 md:p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 truncate text-xs font-medium leading-[1.4] text-[var(--text-secondary)]">
          {label}
        </div>
        <span className="text-[var(--text-muted)]">{icon}</span>
      </div>
      <div className="mt-3">{value}</div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <DeltaPill delta={delta} pending={deltaPending} lowerIsBetter={lowerIsBetter} />
        <span className="hidden text-[11px] text-[var(--text-muted)] min-[420px]:inline">
          vs προηγ. περίοδο
        </span>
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
    <div className="app-card p-4 md:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-base font-semibold leading-[1.3]">{title}</div>
          <div className="mt-1 text-xs text-[var(--text-muted)]">{subtitle}</div>
        </div>
        <div className="text-xs tabular-nums text-[var(--text-muted)]">
          {isLoading ? '…' : empty ? 'Χωρίς δεδομένα' : rangeLabel}
        </div>
      </div>
      <div className="mt-4 h-64">
        {isLoading ? (
          <div className="h-full w-full animate-pulse rounded-xl bg-[var(--bg-subtle)]" />
        ) : empty ? (
          <div className="grid h-full place-items-center rounded-xl bg-[var(--bg-subtle)] p-6 text-center text-sm text-[var(--text-secondary)]">
            <div>
              <ChartBar weight="regular" size={28} className="mx-auto text-[var(--text-muted)]" aria-hidden />
              <div className="mt-2 font-medium text-[var(--text-primary)]">Δεν υπάρχουν εγγραφές</div>
              <div className="mt-1">Πρόσθεσε βάρδια ή κάνε εισαγωγή για να ανοίξει το γράφημα.</div>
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
  const { setChrome } = usePageChrome()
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

  const periodControls = (
    <PeriodControls
      period={period}
      customRange={customRange}
      customError={customError}
      onPeriod={setPeriod}
      onRange={setCustomRange}
    />
  )

  useEffect(() => {
    setChrome({
      extra: periodControls,
      actions: (
        <Link
          to="/work-log"
          state={{ create: true }}
          className="btn-primary inline-flex h-7 items-center gap-1.5 px-3 text-sm font-medium leading-none"
        >
          <Plus weight="regular" size={16} aria-hidden />
          Νέα Βάρδια
        </Link>
      ),
    })
    return () => setChrome({})
  }, [period, customRange, customError, setChrome])

  return (
    <section className="space-y-4">
      <div className="lg:hidden">
        <PeriodControls
          period={period}
          customRange={customRange}
          customError={customError}
          onPeriod={setPeriod}
          onRange={setCustomRange}
        />
      </div>
      <p className="text-xs tabular-nums text-[var(--text-muted)]">{committedPeriod.label}</p>

      {bootstrapError ? (
        <QueryErrorBanner title="Could not load data" message={bootstrapError} />
      ) : null}
      {workspaceNotReady ? (
        <QueryErrorBanner
          title="Workspace not ready"
          message="Δεν βρέθηκε workspace για τον λογαριασμό σου. Έλεγξε το Account sync (και Retry) πριν συνεχίσεις."
        />
      ) : null}

      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        <KpiCard
          icon={<CurrencyEur weight="regular" size={16} aria-hidden />}
          label="Καθαρά Έσοδα"
          value={isLoading ? <HeroPlaceholder /> : <HeroNumber amount={analytics.totalComp} currency />}
          delta={delta(analytics.totalComp, previousAnalytics.totalComp)}
          deltaPending={deltaPending}
        />
        <KpiCard
          icon={<Timer weight="regular" size={16} aria-hidden />}
          label="Καθαρό Ωρομίσθιο"
          value={isLoading ? <HeroPlaceholder /> : <HeroNumber amount={analytics.avgHourly} currency suffix="/h" />}
          delta={delta(analytics.avgHourly, previousAnalytics.avgHourly)}
          deltaPending={deltaPending}
        />
        <KpiCard
          icon={<Package weight="regular" size={16} aria-hidden />}
          label="Παραγγελίες / Ώρα"
          value={isLoading ? <HeroPlaceholder /> : <HeroNumber amount={analytics.ordersPerHour} />}
          delta={delta(analytics.ordersPerHour, previousAnalytics.ordersPerHour)}
          deltaPending={deltaPending}
        />
        <KpiCard
          icon={<HandCoins weight="regular" size={16} aria-hidden />}
          label="Μέσο Tip / Παρ."
          value={isLoading ? <HeroPlaceholder /> : <HeroNumber amount={analytics.avgTipPerOrder} currency />}
          delta={delta(analytics.avgTipPerOrder, previousAnalytics.avgTipPerOrder)}
          deltaPending={deltaPending}
        />
      </div>

      <div className="grid gap-3 md:gap-4 lg:grid-cols-2">
        <ChartCard
          title="Έσοδα και καύσιμα"
          subtitle="Μεροκάματο και tips απέναντι στο κόστος καυσίμου."
          isLoading={isLoading}
          empty={isEmpty}
          rangeLabel={committedPeriod.shortLabel}
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={flowSeries}>
              <CartesianGrid stroke={GRID_STROKE} vertical={false} />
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
                stroke="var(--text-primary)"
                fill="color-mix(in oklab, var(--text-primary) 16%, transparent)"
                dot={flowSeries.length === 1 ? { r: 4 } : false}
              />
              <Area
                type="monotone"
                dataKey="fuel"
                name="Καύσιμα"
                stroke="var(--warning)"
                fill="var(--warning-bg)"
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
              <CartesianGrid stroke={GRID_STROKE} vertical={false} />
              <XAxis dataKey="day" tick={AXIS_TICK} />
              <YAxis tick={AXIS_TICK} />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                formatter={(value) => [`${money(asNumber(value))}/h`, 'Καθαρή ωριαία']}
              />
              <Bar dataKey="hourly" name="Καθαρή ωριαία" fill="var(--text-primary)" />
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
              <CartesianGrid stroke={GRID_STROKE} vertical={false} />
              <XAxis dataKey="label" minTickGap={24} interval="preserveStartEnd" tick={AXIS_TICK} />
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
                stroke="var(--text-primary)"
                dot={months.length === 1 ? { r: 4 } : false}
              />
              <Line
                yAxisId="orders"
                type="monotone"
                dataKey="ordersPerHour"
                name="Παραγγελίες/ώρα"
                stroke="var(--text-secondary)"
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
              <CartesianGrid stroke={GRID_STROKE} vertical={false} />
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
                stroke="var(--text-primary)"
                dot={flowSeries.length === 1 ? { r: 4 } : false}
              />
              <Line
                yAxisId="euros"
                type="monotone"
                dataKey="eurPer100"
                name="€/100km"
                stroke="var(--warning)"
                dot={flowSeries.length === 1 ? { r: 4 } : false}
              />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>
    </section>
  )
}

function PeriodControls({
  period,
  customRange,
  customError,
  onPeriod,
  onRange,
}: {
  period: DashboardPeriod
  customRange: CustomDateRange
  customError: string | null
  onPeriod: (period: DashboardPeriod) => void
  onRange: (range: CustomDateRange) => void
}) {
  const [pinned, setPinned] = useState(false)
  const [hovering, setHovering] = useState(false)
  const [suppressHover, setSuppressHover] = useState(false)
  const open = pinned || (hovering && !suppressHover)

  return (
    <div
      className="inline-flex max-w-full items-center gap-2"
      onMouseEnter={() => {
        setHovering(true)
        setSuppressHover(false)
      }}
      onMouseLeave={() => {
        setHovering(false)
        setSuppressHover(false)
      }}
    >
      <div
        role="group"
        aria-label="Περίοδος"
        className="inline-flex min-w-0 items-center rounded-full bg-[var(--bg-subtle)] p-1"
      >
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            setPinned((current) => {
              if (current) {
                setSuppressHover(true)
                return false
              }
              return true
            })
          }}
          className="h-7 shrink-0 rounded-full bg-transparent px-3 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          Range
        </button>
        <div
          inert={!open}
          className={cn(
            'min-w-0 overflow-hidden transition-[max-width] duration-200 ease-out motion-reduce:transition-none',
            open ? 'max-w-[80rem]' : 'max-w-0',
          )}
        >
          <div className="flex items-center gap-1 pl-1">
            {PERIODS.map((item) => {
              const selected = period === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onPeriod(item.id)}
                  className={cn(
                    'h-7 shrink-0 rounded-full px-3 text-sm whitespace-nowrap',
                    selected
                      ? 'bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] shadow-[var(--shadow)]'
                      : 'bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  {item.label}
                </button>
              )
            })}
          </div>
        </div>
      </div>
      {open && period === 'custom' ? (
        <>
          <label className="flex h-7 shrink-0 items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            Από
            <input
              type="date"
              value={customRange.from}
              aria-invalid={customError != null}
              onChange={(event) => onRange({ ...customRange, from: event.target.value })}
              className="h-7 rounded-full bg-[var(--bg-surface)] px-3 text-sm tabular-nums text-[var(--text-primary)] shadow-[var(--shadow)]"
            />
          </label>
          <label className="flex h-7 shrink-0 items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            Έως
            <input
              type="date"
              value={customRange.to}
              aria-invalid={customError != null}
              onChange={(event) => onRange({ ...customRange, to: event.target.value })}
              className="h-7 rounded-full bg-[var(--bg-surface)] px-3 text-sm tabular-nums text-[var(--text-primary)] shadow-[var(--shadow)]"
            />
          </label>
          {customError ? <p className="shrink-0 text-xs text-[var(--negative)]">{customError}</p> : null}
        </>
      ) : null}
    </div>
  )
}

function HeroPlaceholder() {
  return <div className="h-9 w-28 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
}
