import {
  endOfISOWeek,
  endOfMonth,
  endOfYear,
  format,
  isValid,
  parseISO,
  startOfISOWeek,
  startOfMonth,
  startOfYear,
  subDays,
} from 'date-fns'
import { el } from 'date-fns/locale'

export type DashboardPeriod = 'day' | 'week' | 'month' | 'year' | 'custom'

export interface CustomDateRange {
  from: string
  to: string
}

export interface ResolvedDashboardPeriod {
  startDate: string
  endDate: string
  label: string
  shortLabel: string
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function toLocalISODate(date: Date) {
  return format(date, 'yyyy-MM-dd')
}

function parseLocalISODate(value: string) {
  if (!ISO_DATE.test(value)) return null
  const parsed = parseISO(value)
  if (!isValid(parsed) || toLocalISODate(parsed) !== value) return null
  return parsed
}

function formatSpan(start: Date, end: Date) {
  const startKey = toLocalISODate(start)
  const endKey = toLocalISODate(end)

  if (startKey === endKey) {
    return {
      full: format(start, 'd MMM yyyy', { locale: el }),
      short: format(start, 'd MMM', { locale: el }),
    }
  }

  const sameMonth = format(start, 'yyyy-MM') === format(end, 'yyyy-MM')
  if (sameMonth) {
    return {
      full: `${format(start, 'd')}–${format(end, 'd MMM yyyy', { locale: el })}`,
      short: `${format(start, 'd')}–${format(end, 'd MMM', { locale: el })}`,
    }
  }

  const sameYear = format(start, 'yyyy') === format(end, 'yyyy')
  if (sameYear) {
    return {
      full: `${format(start, 'd MMM', { locale: el })} – ${format(end, 'd MMM yyyy', { locale: el })}`,
      short: `${format(start, 'd MMM', { locale: el })} – ${format(end, 'd MMM', { locale: el })}`,
    }
  }

  const full = `${format(start, 'd MMM yyyy', { locale: el })} – ${format(end, 'd MMM yyyy', { locale: el })}`
  return { full, short: full }
}

export function getDefaultCustomRange(now: Date = new Date()): CustomDateRange {
  return {
    from: toLocalISODate(subDays(now, 29)),
    to: toLocalISODate(now),
  }
}

export function resolveDashboardPeriod(
  period: DashboardPeriod,
  custom?: CustomDateRange,
  now: Date = new Date(),
): ResolvedDashboardPeriod | null {
  if (period === 'custom') {
    if (!custom?.from || !custom?.to || custom.from > custom.to) return null
    const start = parseLocalISODate(custom.from)
    const end = parseLocalISODate(custom.to)
    if (!start || !end) return null
    const span = formatSpan(start, end)
    return {
      startDate: custom.from,
      endDate: custom.to,
      label: `Προσαρμογή · ${span.full}`,
      shortLabel: span.short,
    }
  }

  if (period === 'day') {
    const day = toLocalISODate(now)
    return {
      startDate: day,
      endDate: day,
      label: `Ημερήσια · ${format(now, 'd MMM yyyy', { locale: el })}`,
      shortLabel: 'Ημέρα',
    }
  }

  if (period === 'week') {
    const start = startOfISOWeek(now)
    const end = endOfISOWeek(now)
    return {
      startDate: toLocalISODate(start),
      endDate: toLocalISODate(end),
      label: `Εβδομαδιαία · ${formatSpan(start, end).full}`,
      shortLabel: 'Εβδομάδα',
    }
  }

  if (period === 'month') {
    const start = startOfMonth(now)
    const end = endOfMonth(now)
    return {
      startDate: toLocalISODate(start),
      endDate: toLocalISODate(end),
      label: `Μηνιαία · ${formatSpan(start, end).full}`,
      shortLabel: 'Μήνας',
    }
  }

  const start = startOfYear(now)
  const end = endOfYear(now)
  return {
    startDate: toLocalISODate(start),
    endDate: toLocalISODate(end),
    label: `Ετήσια · ${format(now, 'yyyy')}`,
    shortLabel: 'Έτος',
  }
}
