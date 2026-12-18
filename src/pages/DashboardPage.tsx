import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  CalendarBlank,
  ChartBar,
  CaretLeft,
  CaretRight,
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
import { differenceInCalendarDays, format, parseISO } from 'date-fns'
import { el } from 'date-fns/locale'
import { usePageChrome } from '../components/page-chrome-context'
import { cn } from '../lib/utils'
import { QueryErrorBanner } from '../components/QueryErrorBanner'
import { ShiftPerformanceCard } from '../components/ShiftPerformanceCard'
import { DeltaPill } from '../components/ui/DeltaPill'
import { MetricValue } from '../components/ui/MetricValue'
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
  shiftCustomRange,
  shiftPeriodAnchor,
  type CustomDateRange,
  type DashboardPeriod,
  type ResolvedDashboardPeriod,
} from '../lib/dashboardPeriod'
import { asNumber } from '../lib/number'
import type { WorkEntryRow } from '../lib/types'

const PERIODS: { id: DashboardPeriod; label: string }[] = [
  { id: 'day', label: 'Ημερήσια' },
  { id: 'week', label: 'Εβδομαδιαία' },
  { id: 'month', label: 'Μηνιαία' },
  { id: 'year', label: 'Ετήσια' },
  { id: 'custom', label: 'Προσαρμογή' },
]

const MOBILE_PERIODS: { id: DashboardPeriod; label: string }[] = [
  { id: 'day', label: 'Ημέρα' },
  { id: 'week', label: 'Εβδ.' },
  { id: 'month', label: 'Μήνας' },
  { id: 'year', label: 'Έτος' },
  { id: 'custom', label: 'Custom' },
]

const MOBILE_PILL =
  'bg-[#111318] text-white shadow-lg dark:border dark:border-white/15 dark:bg-[#222226]/95 dark:text-[#F4F4F5] dark:backdrop-blur-md'

const AXIS_TICK = { fill: 'var(--text-muted)', fontSize: 12 }
const SMALL_TICK = { fill: 'var(--text-muted)', fontSize: 10 }
const TOOLTIP_STYLE = {
  background: 'var(--bg-surface)',
  border: 'none',
  borderRadius: 12,
  boxShadow: 'var(--shadow)',
  color: 'var(--text-primary)',
  fontVariantNumeric: 'tabular-nums',
}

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

function bucketLabel(key: string) {
  const parsed = parseISO(key.length === 7 ? `${key}-01` : key)
  return format(parsed, key.length === 7 ? 'MMM yy' : 'd MMM', { locale: el })
}

function chartGrain(period: CommittedPeriod): 'day' | 'month' {
  if (period.kind === 'year') return 'month'
  const days = differenceInCalendarDays(parseISO(period.endDate), parseISO(period.startDate)) + 1
  return days > 62 ? 'month' : 'day'
}

function entryKeys(entries: WorkEntryRow[], grain: 'day' | 'month') {
  const size = grain === 'month' ? 7 : 10
  return [...new Set(entries.map((entry) => entry.date.slice(0, size)))].sort()
}

function timeSeries(entries: WorkEntryRow[], grain: 'day' | 'month', startDate: string, endDate: string) {
  const keys = entryKeys(entries, grain)
  const buckets = new Map(
    keys.map((key) => [key, { revenue: 0, fuel: 0, km: 0, consumption: 0, consumptionWeight: 0 }]),
  )
  for (const entry of entries) {
    const bucket = buckets.get(grain === 'month' ? entry.date.slice(0, 7) : entry.date.slice(0, 10))
    if (!bucket) continue
    bucket.revenue += entryRevenue(entry)
    bucket.fuel += entryFuelCost(entry)
    const km = asNumber(entry.km)
    bucket.km += km
    const reading = asNumber(entry.liters_per_100km)
    if (reading > 0) {
      const weight = km > 0 ? km : 1
      bucket.consumption += reading * weight
      bucket.consumptionWeight += weight
    }
  }
  const sameMonth = startDate.slice(0, 7) === endDate.slice(0, 7)
  return keys.map((key) => {
    const row = buckets.get(key)!
    return {
      label: grain === 'month' ? bucketLabel(key) : dayLabel(parseISO(key), sameMonth),
      revenue: row.revenue,
      fuel: row.fuel,
      litersPer100: row.consumptionWeight > 0 ? row.consumption / row.consumptionWeight : 0,
      eurPer100: row.km > 0 ? (row.fuel / row.km) * 100 : 0,
    }
  })
}

function dayLabel(day: Date, sameMonth: boolean) {
  return format(day, sameMonth ? 'd' : 'd/M', { locale: el })
}

function dailyPerformance(entries: WorkEntryRow[], startDate: string, endDate: string) {
  const keys = entryKeys(entries, 'day')
  const buckets = new Map(keys.map((key) => [key, { net: 0, hours: 0 }]))
  for (const entry of entries) {
    const bucket = buckets.get(entry.date.slice(0, 10))
    if (!bucket) continue
    bucket.net += entryNet(entry)
    bucket.hours += asNumber(entry.hours)
  }
  const sameMonth = startDate.slice(0, 7) === endDate.slice(0, 7)
  return keys.map((key) => {
    const bucket = buckets.get(key)!
    return {
      label: dayLabel(parseISO(key), sameMonth),
      hourly: bucket.hours > 0 ? bucket.net / bucket.hours : 0,
    }
  })
}

function seasonalSeries(entries: WorkEntryRow[], startDate: string, endDate: string) {
  const span = differenceInCalendarDays(parseISO(endDate), parseISO(startDate)) + 1
  const grain = span <= 62 ? 'day' : 'month'
  const keys = entryKeys(entries, grain)
  const buckets = new Map(keys.map((key) => [key, { net: 0, hours: 0, orders: 0 }]))
  for (const entry of entries) {
    const bucket = buckets.get(grain === 'month' ? entry.date.slice(0, 7) : entry.date.slice(0, 10))
    if (!bucket) continue
    bucket.net += entryNet(entry)
    bucket.hours += asNumber(entry.hours)
    bucket.orders += asNumber(entry.orders)
  }
  const sameMonth = startDate.slice(0, 7) === endDate.slice(0, 7)
  return keys.map((key) => {
    const bucket = buckets.get(key)!
    return {
      label: grain === 'month' ? bucketLabel(key) : dayLabel(parseISO(key), sameMonth),
      hourly: bucket.hours > 0 ? bucket.net / bucket.hours : 0,
      ordersPerHour: bucket.hours > 0 ? bucket.orders / bucket.hours : 0,
    }
  })
}

function percentText(value: number, total: number) {
  if (!(total > 0)) return '0%'
  return `${new Intl.NumberFormat('el-GR', { maximumFractionDigits: 1 }).format((value / total) * 100)}%`
}

function seriesTotals(rows: Array<Record<string, unknown>>, keys: string[]) {
  return Object.fromEntries(
    keys.map((key) => [key, rows.reduce((sum, row) => sum + asNumber(row[key]), 0)]),
  )
}

function ChartTooltip({
  active,
  payload,
  label,
  formatValue,
  totals,
  share,
}: {
  active?: boolean
  payload?: ReadonlyArray<{ name?: unknown; value?: unknown; dataKey?: unknown; color?: string }>
  label?: unknown
  formatValue: (value: number, name: string) => string
  totals: Record<string, number>
  share: 'point' | 'series'
}) {
  if (!active || !payload?.length) return null
  const rows = payload.map((item) => ({
    name: String(item.name ?? ''),
    value: asNumber(item.value),
    key: String(item.dataKey ?? ''),
    color: item.color,
  }))
  const pointTotal = rows.reduce((sum, row) => sum + row.value, 0)
  return (
    <div style={TOOLTIP_STYLE} className="px-3 py-2">
      <div className="mb-1 text-xs text-[var(--text-muted)]">{String(label ?? '')}</div>
      {rows.map((row) => {
        const total = share === 'point' ? pointTotal : (totals[row.key] ?? 0)
        return (
          <div key={row.key || row.name} className="flex items-center justify-between gap-4 text-sm">
            <span className="flex items-center gap-1.5">
              <span className="size-1.5 rounded-full" style={{ background: row.color }} />
              {row.name}
            </span>
            <span className="tabular-nums">
              {formatValue(row.value, row.name)}
              <span className="text-[var(--text-muted)]"> · {percentText(row.value, total)}</span>
            </span>
          </div>
        )
      })}
    </div>
  )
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
        <DeltaPill value={delta} pending={deltaPending} invertPolarity={lowerIsBetter} />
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
  const [cursor, setCursor] = useState(() => new Date())
  const [customRange, setCustomRange] = useState<CustomDateRange>(getDefaultCustomRange)
  const [committedPeriod, setCommittedPeriod] = useState<CommittedPeriod>(() => {
    const resolved = resolveDashboardPeriod('month')
    if (!resolved) throw new Error('Month period failed to resolve')
    return { ...resolved, kind: 'month' }
  })
  const nextPeriod = resolveDashboardPeriod(period, customRange, cursor)
  if (
    nextPeriod &&
    (committedPeriod.startDate !== nextPeriod.startDate ||
      committedPeriod.endDate !== nextPeriod.endDate ||
      committedPeriod.label !== nextPeriod.label ||
      committedPeriod.shortLabel !== nextPeriod.shortLabel ||
      committedPeriod.kind !== period)
  ) {
    setCommittedPeriod({ ...nextPeriod, kind: period })
  }

  function stepPeriod(direction: -1 | 1) {
    if (period === 'custom') {
      setCustomRange((current) => shiftCustomRange(current, direction) ?? current)
      return
    }
    setCursor((current) => shiftPeriodAnchor(period, current, direction))
  }

  const previousPeriod = previousDashboardPeriod(committedPeriod.kind, committedPeriod)

  const analytics = useAnalytics({
    startDate: committedPeriod.startDate,
    endDate: committedPeriod.endDate,
  })
  const previousAnalytics = useAnalytics({
    startDate: previousPeriod?.startDate ?? committedPeriod.startDate,
    endDate: previousPeriod?.endDate ?? committedPeriod.endDate,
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

  const flowSeries = useMemo(
    () => timeSeries(entries, grain, committedPeriod.startDate, committedPeriod.endDate),
    [entries, grain, committedPeriod.startDate, committedPeriod.endDate],
  )
  const daily = useMemo(
    () => dailyPerformance(entries, committedPeriod.startDate, committedPeriod.endDate),
    [entries, committedPeriod.startDate, committedPeriod.endDate],
  )
  const months = useMemo(
    () => seasonalSeries(entries, committedPeriod.startDate, committedPeriod.endDate),
    [entries, committedPeriod.startDate, committedPeriod.endDate],
  )
  const seasonalByDay =
    differenceInCalendarDays(parseISO(committedPeriod.endDate), parseISO(committedPeriod.startDate)) + 1 <= 62
  const flowTotals = useMemo(() => seriesTotals(flowSeries, ['revenue', 'fuel']), [flowSeries])
  const dailyTotals = useMemo(() => seriesTotals(daily, ['hourly']), [daily])
  const seasonalTotals = useMemo(() => seriesTotals(months, ['hourly', 'ordersPerHour']), [months])
  const consumptionTotals = useMemo(
    () => seriesTotals(flowSeries, ['litersPer100', 'eurPer100']),
    [flowSeries],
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
    <section className="space-y-4 pb-28 lg:pb-6">
      <MobilePeriodPill
        period={period}
        customRange={customRange}
        onPeriod={setPeriod}
        onRange={setCustomRange}
      />
      <div className="flex items-center justify-center gap-2">
        <button
          type="button"
          aria-label="Προηγούμενη περίοδος"
          onClick={() => stepPeriod(-1)}
          className="grid size-7 place-items-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
        >
          <CaretLeft weight="regular" size={14} aria-hidden />
        </button>
        <p className="text-xs tabular-nums text-[var(--text-muted)]">{committedPeriod.label}</p>
        <button
          type="button"
          aria-label="Επόμενη περίοδος"
          onClick={() => stepPeriod(1)}
          className="grid size-7 place-items-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
        >
          <CaretRight weight="regular" size={14} aria-hidden />
        </button>
      </div>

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
          value={isLoading ? <HeroPlaceholder /> : <MetricValue value={analytics.totalComp} suffix="€" size="lg" />}
          delta={delta(analytics.totalComp, previousAnalytics.totalComp)}
          deltaPending={deltaPending}
        />
        <KpiCard
          icon={<Timer weight="regular" size={16} aria-hidden />}
          label="Καθαρό Ωρομίσθιο"
          value={isLoading ? <HeroPlaceholder /> : <MetricValue value={analytics.avgHourly} suffix="€/h" size="lg" />}
          delta={delta(analytics.avgHourly, previousAnalytics.avgHourly)}
          deltaPending={deltaPending}
        />
        <KpiCard
          icon={<Package weight="regular" size={16} aria-hidden />}
          label="Παραγγελίες / Ώρα"
          value={isLoading ? <HeroPlaceholder /> : <MetricValue value={analytics.ordersPerHour} size="lg" />}
          delta={delta(analytics.ordersPerHour, previousAnalytics.ordersPerHour)}
          deltaPending={deltaPending}
        />
        <KpiCard
          icon={<HandCoins weight="regular" size={16} aria-hidden />}
          label="Μέσο Tip / Παρ."
          value={isLoading ? <HeroPlaceholder /> : <MetricValue value={analytics.avgTipPerOrder} suffix="€" size="lg" />}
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
              <XAxis
                dataKey="label"
                interval={grain === 'day' && flowSeries.length <= 31 ? 0 : 'preserveStartEnd'}
                minTickGap={grain === 'day' && flowSeries.length <= 31 ? 0 : 16}
                tick={grain === 'day' && flowSeries.length <= 31 ? SMALL_TICK : AXIS_TICK}
              />
              <YAxis tick={AXIS_TICK} />
              <Tooltip
                content={(props) => (
                  <ChartTooltip
                    active={props.active}
                    payload={props.payload}
                    label={props.label}
                    formatValue={(value) => money(value)}
                    totals={flowTotals}
                    share="point"
                  />
                )}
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
          subtitle="Καθαρά €/h στις ημέρες με εγγραφή."
          isLoading={isLoading}
          empty={isEmpty}
          rangeLabel={committedPeriod.shortLabel}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={daily}>
              <CartesianGrid stroke={GRID_STROKE} vertical={false} />
              <XAxis
                dataKey="label"
                interval={daily.length <= 31 ? 0 : 'preserveStartEnd'}
                minTickGap={daily.length <= 31 ? 0 : 16}
                tick={SMALL_TICK}
              />
              <YAxis tick={AXIS_TICK} />
              <Tooltip
                content={(props) => (
                  <ChartTooltip
                    active={props.active}
                    payload={props.payload}
                    label={props.label}
                    formatValue={(value) => `${money(value)}/h`}
                    totals={dailyTotals}
                    share="series"
                  />
                )}
              />
              <Bar dataKey="hourly" name="Καθαρή ωριαία" fill="var(--text-primary)" />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Εποχική τάση"
          subtitle={
            seasonalByDay
              ? 'Καθαρή ωριαία και παραγγελίες ανά ώρα, ανά ημέρα.'
              : 'Μηνιαία καθαρή ωριαία και παραγγελίες ανά ώρα.'
          }
          isLoading={isLoading}
          empty={isEmpty}
          rangeLabel={committedPeriod.shortLabel}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={months} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid stroke={GRID_STROKE} vertical={false} />
              <XAxis
                dataKey="label"
                interval={seasonalByDay && months.length <= 31 ? 0 : 'preserveStartEnd'}
                minTickGap={seasonalByDay && months.length <= 31 ? 0 : 24}
                tick={seasonalByDay ? SMALL_TICK : AXIS_TICK}
              />
              <YAxis yAxisId="hourly" tick={AXIS_TICK} />
              <YAxis yAxisId="orders" orientation="right" tick={AXIS_TICK} />
              <Tooltip
                content={(props) => (
                  <ChartTooltip
                    active={props.active}
                    payload={props.payload}
                    label={props.label}
                    formatValue={(value, name) =>
                      name === 'Παραγγελίες/ώρα' ? num(value) : `${money(value)}/h`
                    }
                    totals={seasonalTotals}
                    share="series"
                  />
                )}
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
          subtitle="Λίτρα/100 km όπως τα γράφεις στη βάρδια, και κόστος καυσίμου ανά 100 km."
          isLoading={isLoading}
          empty={isEmpty}
          rangeLabel={committedPeriod.shortLabel}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={flowSeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid stroke={GRID_STROKE} vertical={false} />
              <XAxis
                dataKey="label"
                interval={grain === 'day' && flowSeries.length <= 31 ? 0 : 'preserveStartEnd'}
                minTickGap={grain === 'day' && flowSeries.length <= 31 ? 0 : 16}
                tick={grain === 'day' && flowSeries.length <= 31 ? SMALL_TICK : AXIS_TICK}
              />
              <YAxis yAxisId="liters" tick={AXIS_TICK} />
              <YAxis yAxisId="euros" orientation="right" tick={AXIS_TICK} />
              <Tooltip
                content={(props) => (
                  <ChartTooltip
                    active={props.active}
                    payload={props.payload}
                    label={props.label}
                    formatValue={(value, name) => (name === 'L/100km' ? `${num(value)} L` : money(value))}
                    totals={consumptionTotals}
                    share="series"
                  />
                )}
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
      <ShiftPerformanceCard
        entries={entries}
        entriesLoading={isLoading}
        rangeLabel={committedPeriod.shortLabel}
      />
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

function mobilePeriodLabel(period: DashboardPeriod, customRange: CustomDateRange) {
  if (period !== 'custom') {
    return PERIODS.find((item) => item.id === period)?.label ?? 'Μηνιαία'
  }
  return resolveDashboardPeriod('custom', customRange)?.shortLabel ?? 'Custom'
}

function MobilePeriodPill({
  period,
  customRange,
  onPeriod,
  onRange,
}: {
  period: DashboardPeriod
  customRange: CustomDateRange
  onPeriod: (period: DashboardPeriod) => void
  onRange: (range: CustomDateRange) => void
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [customOpen, setCustomOpen] = useState(false)
  const [draft, setDraft] = useState(customRange)
  const [draftError, setDraftError] = useState<string | null>(null)

  function close() {
    setOpen(false)
    setCustomOpen(false)
    setDraftError(null)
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

  function choose(next: DashboardPeriod) {
    if (next === 'custom') {
      setDraft(customRange)
      setDraftError(null)
      setCustomOpen(true)
      return
    }
    onPeriod(next)
    close()
  }

  function applyCustom() {
    if (!draft.from || !draft.to) {
      setDraftError('Επιλέξτε και τις δύο ημερομηνίες')
      return
    }
    if (draft.from > draft.to) {
      setDraftError('Η έναρξη πρέπει να είναι πριν ή ίση με τη λήξη')
      return
    }
    if (!resolveDashboardPeriod('custom', draft)) {
      setDraftError('Επιλέξτε και τις δύο ημερομηνίες')
      return
    }
    onRange(draft)
    onPeriod('custom')
    close()
  }

  return (
    <div
      ref={rootRef}
      role="group"
      aria-label="Περίοδος"
      className="fixed bottom-[calc(72px+env(safe-area-inset-bottom))] left-1/2 z-40 -translate-x-1/2 lg:hidden"
    >
      {customOpen ? (
        <div className="absolute bottom-full left-1/2 mb-2 flex w-max max-w-[calc(100vw-24px)] -translate-x-1/2 flex-col gap-2 rounded-2xl bg-[#111318] p-3 text-white shadow-lg dark:border dark:border-white/15 dark:bg-[#222226]/95 dark:text-[#F4F4F5] dark:backdrop-blur-md">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs">
              Από
              <input
                type="date"
                value={draft.from}
                aria-invalid={draftError != null}
                onChange={(event) => {
                  setDraft((current) => ({ ...current, from: event.target.value }))
                  setDraftError(null)
                }}
                className="h-9 rounded-full bg-white/10 px-3 text-sm text-white tabular-nums scheme-dark"
              />
            </label>
            <label className="flex items-center gap-1.5 text-xs">
              Έως
              <input
                type="date"
                value={draft.to}
                aria-invalid={draftError != null}
                onChange={(event) => {
                  setDraft((current) => ({ ...current, to: event.target.value }))
                  setDraftError(null)
                }}
                className="h-9 rounded-full bg-white/10 px-3 text-sm text-white tabular-nums scheme-dark"
              />
            </label>
            <button
              type="button"
              onClick={applyCustom}
              className="h-9 rounded-full bg-white px-3 text-sm font-medium text-[#111318] dark:bg-[#F4F4F5] dark:text-[#0A0A0C]"
            >
              Εφαρμογή
            </button>
          </div>
          {draftError ? <p className="text-xs text-[#FB7185]">{draftError}</p> : null}
        </div>
      ) : null}
      <div
        className={cn(
          'rounded-full transition-all duration-200 ease-out motion-reduce:transition-none',
          MOBILE_PILL,
          open
            ? 'flex max-w-[calc(100vw-24px)] items-center gap-0.5 overflow-x-auto p-1'
            : 'flex items-center',
        )}
      >
        {open ? (
          MOBILE_PERIODS.map((item) => {
            const selected = period === item.id
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={selected}
                onClick={() => choose(item.id)}
                className={cn(
                  'shrink-0 rounded-full px-3 py-2 text-sm whitespace-nowrap',
                  selected
                    ? 'bg-white font-medium text-[#111318] dark:bg-[#F4F4F5] dark:text-[#0A0A0C]'
                    : 'bg-transparent text-white/80 dark:text-[#F4F4F5]/80',
                )}
              >
                {item.label}
              </button>
            )
          })
        ) : (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(true)}
            className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium"
          >
            <CalendarBlank weight="regular" size={16} aria-hidden />
            {mobilePeriodLabel(period, customRange)}
          </button>
        )}
      </div>
    </div>
  )
}

function HeroPlaceholder() {
  return <div className="h-9 w-28 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
}
