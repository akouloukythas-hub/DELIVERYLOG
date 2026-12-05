import { useMemo, useState } from 'react'
import { CaretLeft, CaretRight } from '@phosphor-icons/react'
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  isToday,
  parseISO,
  startOfMonth,
  startOfWeek,
  subMonths,
} from 'date-fns'
import { el } from 'date-fns/locale'

const WEEKDAYS = ['ΔΕΥ', 'ΤΡΙ', 'ΤΕΤ', 'ΠΕΜ', 'ΠΑΡ', 'ΣΑΒ', 'ΚΥΡ'] as const

export function InlineCalendar({
  value,
  onSelect,
}: {
  value: string
  onSelect: (iso: string) => void
}) {
  const selected = parseISO(value)
  const valid = !Number.isNaN(selected.getTime())
  const [cursor, setCursor] = useState(() => startOfMonth(valid ? selected : new Date()))
  const days = useMemo(() => {
    const start = startOfWeek(startOfMonth(cursor), { weekStartsOn: 1 })
    const end = endOfWeek(endOfMonth(cursor), { weekStartsOn: 1 })
    return eachDayOfInterval({ start, end })
  }, [cursor])

  return (
    <div className="bg-[var(--bg-surface)] px-3 py-3">
      <div className="mb-2 flex items-center justify-between">
        <button
          type="button"
          aria-label="Προηγούμενος μήνας"
          onClick={() => setCursor((current) => subMonths(current, 1))}
          className="grid size-11 cursor-pointer place-items-center rounded-full text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
        >
          <CaretLeft weight="regular" size={18} aria-hidden />
        </button>
        <div className="text-sm font-medium text-[var(--text-primary)] capitalize">
          {format(cursor, 'LLLL yyyy', { locale: el })}
        </div>
        <button
          type="button"
          aria-label="Επόμενος μήνας"
          onClick={() => setCursor((current) => addMonths(current, 1))}
          className="grid size-11 cursor-pointer place-items-center rounded-full text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
        >
          <CaretRight weight="regular" size={18} aria-hidden />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1">
        {WEEKDAYS.map((day) => (
          <div
            key={day}
            className="grid h-8 place-items-center text-[10px] font-medium tracking-wide text-[var(--text-muted)]"
          >
            {day}
          </div>
        ))}
        {days.map((day) => {
          const inMonth = isSameMonth(day, cursor)
          const active = valid && isSameDay(day, selected)
          return (
            <button
              key={day.toISOString()}
              type="button"
              onClick={() => onSelect(format(day, 'yyyy-MM-dd'))}
              className={
                active
                  ? 'grid min-h-11 cursor-pointer place-items-center rounded-full bg-[var(--accent-primary)] text-sm text-[var(--bg-surface)] tabular-nums'
                  : `grid min-h-11 cursor-pointer place-items-center rounded-full text-sm tabular-nums hover:bg-[var(--bg-subtle)] ${
                      inMonth ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                    } ${!active && isToday(day) ? 'font-semibold' : ''}`
              }
            >
              {format(day, 'd')}
            </button>
          )
        })}
      </div>
    </div>
  )
}
