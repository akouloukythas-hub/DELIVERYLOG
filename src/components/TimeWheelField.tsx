import { useState } from 'react'
import { Clock } from '@phosphor-icons/react'
import { CylinderWheel } from './CylinderWheel'
import { formatClock } from '../lib/shiftDuration'

const ROW = 32

const HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((hour) => ({
  value: String(hour),
  label: String(hour),
}))

const MINUTES = Array.from({ length: 60 }, (_, minute) => {
  const value = String(minute).padStart(2, '0')
  return { value, label: value }
})

const PERIODS: { value: 'AM' | 'PM'; label: string }[] = [
  { value: 'AM', label: 'AM' },
  { value: 'PM', label: 'PM' },
]

type Period = (typeof PERIODS)[number]['value']

function readTime(value: string) {
  const clock = formatClock(value)
  if (!clock) return { hour: '7', minute: '00', period: 'AM' as Period, shown: '' }
  const [hh = '0', minute = '00'] = clock.split(':')
  const hour24 = Number(hh)
  const period: Period = hour24 >= 12 ? 'PM' : 'AM'
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12
  return {
    hour: String(hour12),
    minute,
    period,
    shown: `${hour12} ${minute} ${period}`,
  }
}

function to24(hour: string, minute: string, period: Period) {
  let hour24 = Number(hour)
  if (period === 'AM') hour24 = hour24 === 12 ? 0 : hour24
  else hour24 = hour24 === 12 ? 12 : hour24 + 12
  return `${String(hour24).padStart(2, '0')}:${minute}`
}

export function TimeWheelField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const { hour, minute, period, shown } = readTime(value)

  function commit(nextHour: string, nextMinute: string, nextPeriod: Period, close: boolean) {
    onChange(to24(nextHour, nextMinute, nextPeriod))
    if (close) setOpen(false)
  }

  return (
    <div className="grid gap-2">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="flex min-h-9 w-full items-center justify-between rounded-xl bg-[var(--bg-subtle)] px-3 py-2 text-left text-sm text-[var(--text-primary)] tabular-nums"
      >
        <span>{shown || '—'}</span>
        <Clock weight="regular" size={16} className="text-[var(--text-muted)]" aria-hidden />
      </button>
      {open ? (
        <div className="relative overflow-hidden rounded-2xl bg-[var(--bg-surface)] px-2 shadow-[var(--shadow)]">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-2 top-1/2 z-0 -translate-y-1/2 bg-[var(--bg-subtle)] ring-1 ring-[var(--border-default)]"
            style={{ height: ROW, borderRadius: 10 }}
          />
          <div className="relative z-10 mx-auto grid w-fit grid-cols-[2.25rem_2.25rem_2.75rem]">
              <CylinderWheel
                items={HOURS}
                value={hour}
                row={ROW}
                showBand={false}
                notchRows={2}
                loop
                ariaLabel={`${label}, ώρες`}
                onChange={(nextHour) => commit(nextHour, minute, period, false)}
                onPick={(nextHour) => commit(nextHour, minute, period, true)}
              />
              <CylinderWheel
                items={MINUTES}
                value={minute}
                row={ROW}
                showBand={false}
                notchRows={2}
                loop
                ariaLabel={`${label}, λεπτά`}
                onChange={(nextMinute) => commit(hour, nextMinute, period, false)}
                onPick={(nextMinute) => commit(hour, nextMinute, period, true)}
              />
              <CylinderWheel
                items={PERIODS}
                value={period}
                row={ROW}
                showBand={false}
                notchRows={1}
                cssSnap={false}
                ariaLabel={`${label}, AM ή PM`}
                onChange={(nextPeriod) => commit(hour, minute, nextPeriod as Period, false)}
                onPick={(nextPeriod) => commit(hour, minute, nextPeriod as Period, true)}
              />
          </div>
        </div>
      ) : null}
    </div>
  )
}
