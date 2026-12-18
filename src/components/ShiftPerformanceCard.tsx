import { useMemo } from 'react'
import { ChartBar } from '@phosphor-icons/react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useShiftPresets } from '../hooks/useShiftPresets'
import { shiftPerformance, shiftPerformanceInsight } from '../lib/shiftPerformance'
import type { WorkEntryRow } from '../lib/types'
import { MetricValue } from './ui/MetricValue'

const AXIS_TICK = { fill: 'var(--text-muted)', fontSize: 12 }
const GRID_STROKE = 'var(--border-default)'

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

export function ShiftPerformanceCard({
  entries,
  entriesLoading,
  rangeLabel,
}: {
  entries: WorkEntryRow[]
  entriesLoading: boolean
  rangeLabel: string
}) {
  const { query, presets, isLoading: presetsLoading } = useShiftPresets()
  const isLoading = entriesLoading || presetsLoading
  const canGroup = !isLoading && !query.isError
  const groups = useMemo(
    () => (canGroup ? shiftPerformance(entries, presets) : []),
    [entries, presets, canGroup],
  )
  const insight = useMemo(() => shiftPerformanceInsight(groups), [groups])
  const empty = canGroup && groups.length === 0

  return (
    <section className="app-card p-4 md:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold leading-[1.3]">Στατιστικά ανά Βάρδια</h2>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            €/ώρα = (μεροκάματο + tips − καύσιμα) / ώρες. Χωρίς service και πάγια.
          </p>
        </div>
        <div className="text-xs tabular-nums text-[var(--text-muted)]">
          {isLoading ? '…' : empty ? 'Χωρίς δεδομένα' : rangeLabel}
        </div>
      </div>

      {insight ? (
        <p className="mt-4 text-sm text-[var(--text-secondary)]">
          Η <strong className="font-semibold text-[var(--text-primary)]">{insight.highName}</strong> αποδίδει{' '}
          <strong className="font-semibold text-[var(--text-primary)] tabular-nums">
            +{num(insight.diffPerHour)} €/ώρα
          </strong>{' '}
          παραπάνω από την <strong className="font-semibold text-[var(--text-primary)]">{insight.lowName}</strong>.
        </p>
      ) : null}

      {query.isError ? (
        <p className="mt-4 text-sm text-[var(--text-secondary)]">Δεν φορτώθηκαν οι τύποι βάρδιας.</p>
      ) : (
      <div className="mt-4">
        {isLoading ? (
          <div className="h-40 animate-pulse rounded-xl bg-[var(--bg-subtle)]" />
        ) : empty ? (
          <div className="grid place-items-center rounded-xl bg-[var(--bg-subtle)] px-6 py-8 text-center text-sm text-[var(--text-secondary)]">
            <ChartBar weight="regular" size={28} className="text-[var(--text-muted)]" aria-hidden />
            <div className="mt-2 font-medium text-[var(--text-primary)]">Δεν υπάρχουν βάρδιες σε αυτή την περίοδο</div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={groups} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={GRID_STROKE} vertical={false} />
                  <XAxis dataKey="name" interval={0} tick={AXIS_TICK} />
                  <YAxis tick={AXIS_TICK} />
                  <Tooltip
                    cursor={{ fill: 'var(--bg-subtle)' }}
                    content={({ active, payload, label }) => {
                      if (!active || !payload?.length) return null
                      const value = Number(payload[0]?.value ?? 0)
                      return (
                        <div
                          className="rounded-xl bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] shadow-[var(--shadow)] tabular-nums"
                        >
                          <div className="text-[var(--text-secondary)]">{label}</div>
                          <div className="mt-1 font-medium">{money(value)}/ώρα</div>
                        </div>
                      )
                    }}
                  />
                  <Bar dataKey="hourly" name="€/ώρα" fill="var(--text-primary)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <ul className="divide-y divide-[var(--border-default)]">
              {groups.map((group) => (
                <li key={group.id} className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1.2fr)_repeat(4,minmax(0,1fr))] sm:items-end">
                  <div className="flex min-w-0 items-center gap-2">
                    {group.color ? (
                      <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: group.color }} aria-hidden />
                    ) : null}
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-[var(--text-primary)]">{group.name}</div>
                      <div className="text-xs text-[var(--text-secondary)]">
                        <span className="tabular-nums">{group.shifts}</span> βάρδιες
                      </div>
                    </div>
                  </div>
                  <Stat label="€/ώρα" value={group.hours > 0 ? group.hourly : null} suffix="€/ώρα" />
                  <Stat label="Tips/βάρδια" value={group.tipsPerShift} suffix="€" />
                  <Stat label="Tips/ώρα" value={group.hours > 0 ? group.tipsPerHour : null} suffix="€" />
                  <Stat label="km/βάρδια" value={group.kmPerShift} suffix="km" />
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      )}
    </section>
  )
}

function Stat({ label, value, suffix }: { label: string; value: number | null; suffix: string }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-[var(--text-secondary)]">{label}</div>
      <div className="mt-0.5">
        {value == null ? (
          <span className="text-sm text-[var(--text-muted)]">—</span>
        ) : (
          <MetricValue value={value} suffix={suffix} size="sm" />
        )}
      </div>
    </div>
  )
}
