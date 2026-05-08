import { useMemo } from 'react'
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
import { format, parseISO, startOfISOWeek, subDays } from 'date-fns'
import { useAnalytics } from '../hooks/useAnalytics'
import { useWorkEntries } from '../hooks/useWorkEntries'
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

function revenue(e: WorkEntryRow) {
  return (e.daily_wage ?? 0) + (e.tips ?? 0)
}

const COLORS = ['#c084fc', '#60a5fa', '#34d399', '#fbbf24', '#fb7185', '#a78bfa']

function ChartCard({
  title,
  children,
  isLoading,
  empty,
}: {
  title: string
  children: React.ReactNode
  isLoading: boolean
  empty: boolean
}) {
  return (
    <div className="rounded-xl bg-[var(--card)] p-4 ring-1 ring-[var(--border)]">
      <div className="flex items-center justify-between">
        <div className="text-sm font-medium">{title}</div>
        <div className="text-xs text-[var(--muted2)]">
          {isLoading ? 'Loading' : empty ? 'No data' : 'Last 30d'}
        </div>
      </div>
      <div className="mt-3 h-64">
        {isLoading ? (
          <div className="h-full w-full rounded-lg bg-white/5" />
        ) : empty ? (
          <div className="grid h-full place-items-center rounded-lg bg-white/5 text-sm text-[var(--muted)]">
            No data for this period.
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  )
}

export function DashboardPage() {
  const analytics = useAnalytics()
  const since30 = subDays(new Date(), 30)
  const entriesQuery = useWorkEntries({ startDate: since30 }).listQuery

  const entries = entriesQuery.data ?? []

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

  const isLoading = analytics.query.isLoading || entriesQuery.isLoading
  const isEmpty = entries.length === 0

  return (
    <section className="space-y-6">
      <header className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            KPIs are computed client-side for instant UI.
          </p>
        </div>
        <div className="rounded-lg bg-[var(--card)] px-3 py-2 text-xs text-[var(--muted)] ring-1 ring-[var(--border)]">
          Last 30 days
        </div>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl bg-[var(--card)] p-4 ring-1 ring-[var(--border)]">
          <div className="text-xs text-[var(--muted)]">Total Pay</div>
          <div className="mt-2 text-2xl font-semibold tracking-tight">
            {isLoading ? '—' : money(analytics.totalComp)}
          </div>
          <div className="mt-2 text-xs text-[var(--muted2)]">
            Revenue {isLoading ? '—' : money(analytics.totalRevenue)} • Expenses{' '}
            {isLoading ? '—' : money(analytics.totalExpenses)}
          </div>
        </div>

        <div className="rounded-xl bg-[var(--card)] p-4 ring-1 ring-[var(--border)]">
          <div className="text-xs text-[var(--muted)]">Avg Hourly</div>
          <div className="mt-2 text-2xl font-semibold tracking-tight">
            {isLoading ? '—' : `${money(analytics.avgHourly)}/h`}
          </div>
          <div className="mt-2 text-xs text-[var(--muted2)]">Net / total hours</div>
        </div>

        <div className="rounded-xl bg-[var(--card)] p-4 ring-1 ring-[var(--border)]">
          <div className="text-xs text-[var(--muted)]">Route Efficiency</div>
          <div className="mt-2 text-2xl font-semibold tracking-tight">
            {isLoading ? '—' : `${num(analytics.avgConsumptionPer100)} L/100km`}
          </div>
          <div className="mt-2 text-xs text-[var(--muted2)]">
            {isLoading ? '—' : `${money(analytics.costPerKm)}/km`}
          </div>
        </div>

        <div className="rounded-xl bg-[var(--card)] p-4 ring-1 ring-[var(--border)]">
          <div className="text-xs text-[var(--muted)]">Orders</div>
          <div className="mt-2 text-2xl font-semibold tracking-tight">
            {isLoading ? '—' : num(analytics.totalOrders)}
          </div>
          <div className="mt-2 text-xs text-[var(--muted2)]">
            Avg/day {isLoading ? '—' : num(analytics.avgOrdersPerDay)}
          </div>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <ChartCard
          title="Daily revenue (Total vs Tips)"
          isLoading={isLoading}
          empty={isEmpty}
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={dailySeries}>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis dataKey="date" tick={{ fill: '#a1a1aa', fontSize: 12 }} />
              <YAxis tick={{ fill: '#a1a1aa', fontSize: 12 }} />
              <Tooltip
                contentStyle={{
                  background: '#18181b',
                  border: '1px solid #27272a',
                  borderRadius: 8,
                }}
              />
              <Legend />
              <Area
                type="monotone"
                dataKey="total"
                name="Total"
                stroke="#c084fc"
                fill="rgba(192,132,252,0.18)"
              />
              <Area
                type="monotone"
                dataKey="tips"
                name="Tips"
                stroke="#60a5fa"
                fill="rgba(96,165,250,0.14)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Hours by weekday" isLoading={isLoading} empty={isEmpty}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={weekdaySeries}>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis dataKey="day" tick={{ fill: '#a1a1aa', fontSize: 12 }} />
              <YAxis tick={{ fill: '#a1a1aa', fontSize: 12 }} />
              <Tooltip
                contentStyle={{
                  background: '#18181b',
                  border: '1px solid #27272a',
                  borderRadius: 8,
                }}
              />
              <Bar dataKey="hours" fill="rgba(192,132,252,0.5)" stroke="#c084fc" />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Revenue by platform"
          isLoading={isLoading}
          empty={isEmpty}
        >
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Tooltip
                contentStyle={{
                  background: '#18181b',
                  border: '1px solid #27272a',
                  borderRadius: 8,
                }}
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
          isLoading={isLoading}
          empty={isEmpty}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={fuelWeeklySeries}>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis dataKey="week" tick={{ fill: '#a1a1aa', fontSize: 12 }} />
              <YAxis tick={{ fill: '#a1a1aa', fontSize: 12 }} />
              <Tooltip
                contentStyle={{
                  background: '#18181b',
                  border: '1px solid #27272a',
                  borderRadius: 8,
                }}
              />
              <Legend />
              <Line
                type="monotone"
                dataKey="fuelPrice"
                name="Fuel €/L"
                stroke="#60a5fa"
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="consumption"
                name="L/100km"
                stroke="#c084fc"
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>
    </section>
  )
}

