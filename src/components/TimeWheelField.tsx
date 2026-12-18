import { useState } from 'react'
import { Clock } from '@phosphor-icons/react'
import { CylinderWheel } from './CylinderWheel'
import { formatClock } from '../lib/shiftDuration'

const HOURS = Array.from({ length: 24 }, (_, hour) => {
  const value = String(hour).padStart(2, '0')
  return { value, label: value }
})

const MINUTES = Array.from({ length: 60 }, (_, minute) => {
  const value = String(minute).padStart(2, '0')
  return { value, label: value }
})

function parts(value: string) {
  const clock = formatClock(value)
  if (!clock) return { hour: '07', minute: '00', shown: '' }
  const [hour = '07', minute = '00'] = clock.split(':')
  return { hour, minute, shown: clock }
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
  const { hour, minute, shown } = parts(value)

  function commit(nextHour: string, nextMinute: string) {
    onChange(`${nextHour}:${nextMinute}`)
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
        <div className="overflow-hidden rounded-xl bg-[var(--bg-surface)] shadow-[var(--shadow)]">
          <div className="grid grid-cols-2 px-3 pt-2 text-center text-xs font-medium text-[var(--text-secondary)]">
            <span>Ώρες</span>
            <span>Λεπτά</span>
          </div>
          <div className="relative grid grid-cols-2">
            <CylinderWheel
              items={HOURS}
              value={hour}
              ariaLabel={`${label}, ώρες`}
              onChange={(nextHour) => commit(nextHour, minute)}
              onPick={(nextHour) => commit(nextHour, minute)}
            />
            <CylinderWheel
              items={MINUTES}
              value={minute}
              ariaLabel={`${label}, λεπτά`}
              onChange={(nextMinute) => commit(hour, nextMinute)}
              onPick={(nextMinute) => commit(hour, nextMinute)}
            />
            <span className="pointer-events-none absolute top-1/2 left-1/2 z-20 -translate-x-1/2 -translate-y-1/2 text-sm font-medium text-[var(--text-primary)]">
              :
            </span>
          </div>
        </div>
      ) : null}
    </div>
  )
}
