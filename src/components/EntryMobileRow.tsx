import { format, parseISO } from 'date-fns'
import { el } from 'date-fns/locale'
import { entryNet } from '../hooks/useAnalytics'
import type { WorkEntryRow } from '../lib/types'
import { EntryActionsMenu } from './EntryActionsMenu'

function measure(value: number) {
  return new Intl.NumberFormat('el-GR', { maximumFractionDigits: 2 }).format(value)
}

function moneyParts(amount: number) {
  const formatted = new Intl.NumberFormat('el-GR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(amount))
  const [whole, fraction = '00'] = formatted.split(',')
  return { sign: amount < 0 ? '−' : '', whole, fraction }
}

export function isOffEntry(entry: WorkEntryRow) {
  return (
    (entry.daily_wage ?? 0) === 0 &&
    (entry.tips ?? 0) === 0 &&
    (entry.hours ?? 0) === 0 &&
    (entry.km ?? 0) === 0 &&
    (entry.orders ?? 0) === 0 &&
    (entry.fuel_liters ?? 0) === 0 &&
    (entry.fuel_price_per_liter ?? 0) === 0 &&
    (entry.service_cost ?? 0) === 0 &&
    (entry.fixed_cost ?? 0) === 0
  )
}

function metaLine(entry: WorkEntryRow) {
  const platform = entry.platform?.trim()
  const parts = [
    platform || null,
    `${measure(entry.hours ?? 0)}h`,
    `${measure(entry.orders ?? 0)} παρ.`,
  ].filter(Boolean)
  return parts.join(' · ')
}

export function EntryMobileRow({
  entry,
  onOpen,
  onDelete,
}: {
  entry: WorkEntryRow
  onOpen?: () => void
  onDelete?: () => void
}) {
  const off = isOffEntry(entry)
  const dateLabel = format(parseISO(entry.date.slice(0, 10)), 'd MMM yyyy', { locale: el })
  const amount = moneyParts(entryNet(entry))
  const detail = off ? null : metaLine(entry)

  return (
    <div className="flex items-center justify-between gap-3 py-3.5" onClick={onOpen} onDoubleClick={onOpen}>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium text-[var(--text-primary)]">{dateLabel}</span>
          {off ? (
            <span className="shrink-0 rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
              Ρεπό
            </span>
          ) : null}
        </div>
        {detail ? (
          <div className="mt-0.5 truncate text-xs text-[var(--text-secondary)] tabular-nums">{detail}</div>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {off ? (
          <span className="text-base font-semibold text-[var(--text-muted)]">—</span>
        ) : (
          <span className="text-base font-semibold text-[var(--text-primary)] tabular-nums">
            {amount.sign}
            {amount.whole}
            <span className="text-sm font-medium text-[var(--text-muted)]">,{amount.fraction} €</span>
          </span>
        )}
        {onOpen && onDelete ? <EntryActionsMenu onOpen={onOpen} onDelete={onDelete} /> : null}
      </div>
    </div>
  )
}
