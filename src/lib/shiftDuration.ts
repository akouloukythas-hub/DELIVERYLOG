/** Clock math shared by the preset form and the shift entry form. Overnight when end is earlier than start. */

function parseMinutes(value: string) {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})/)
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return null
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null
  return hours * 60 + minutes
}

export function formatClock(value: string | null | undefined) {
  const minutes = parseMinutes(value ?? '')
  if (minutes == null) return ''
  const hours = Math.floor(minutes / 60)
  const mins = minutes % 60
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`
}

export function clockRangeLabel(start: string | null | undefined, end: string | null | undefined) {
  const from = formatClock(start)
  const to = formatClock(end)
  if (!from || !to) return ''
  return `${from}–${to}`
}

/** Hours between two clock times. Null when either clock is missing or they are equal. */
export function durationHours(start: string, end: string): number | null {
  const from = parseMinutes(start)
  const to = parseMinutes(end)
  if (from == null || to == null || from === to) return null
  const minutes = to > from ? to - from : to + 24 * 60 - from
  return Math.round((minutes / 60) * 100) / 100
}

export function toDbTime(value: string) {
  const clock = formatClock(value)
  return clock ? `${clock}:00` : null
}
