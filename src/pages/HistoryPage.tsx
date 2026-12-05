import { format, parseISO } from 'date-fns'
import { el } from 'date-fns/locale'
import { ClockCounterClockwise } from '@phosphor-icons/react'
import { Numeric } from '../components/Numeric'
import { QueryErrorBanner } from '../components/QueryErrorBanner'
import { entryNet } from '../hooks/useAnalytics'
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

export function HistoryPage() {
  const { listQuery } = useWorkEntries()
  const entries = [...(listQuery.data ?? [])].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))

  return (
    <section className="space-y-4">
      {listQuery.isError ? (
        <QueryErrorBanner
          title="Δεν φορτώθηκε το ιστορικό"
          message={listQuery.error instanceof Error ? listQuery.error.message : 'Failed to load entries'}
        />
      ) : null}
      {listQuery.isLoading ? (
        <div className="app-card h-40 animate-pulse bg-[var(--bg-subtle)]" />
      ) : entries.length === 0 ? (
        <div className="app-card grid place-items-center p-10 text-center">
          <ClockCounterClockwise weight="regular" size={28} className="text-[var(--text-muted)]" aria-hidden />
          <div className="mt-2 text-sm font-medium">Δεν υπάρχουν βάρδιες</div>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Οι καταχωρήσεις εμφανίζονται εδώ μόλις αποθηκευτούν.
          </p>
        </div>
      ) : (
        <div className="app-card overflow-hidden">
          <div className="hidden grid-cols-[1.2fr_1fr_1fr_0.7fr_0.7fr] gap-3 border-b border-[var(--border-default)] px-4 py-3 text-xs font-medium text-[var(--text-secondary)] sm:grid md:px-5">
            <div>Ημερομηνία</div>
            <div>Πλατφόρμα</div>
            <div>Καθαρά</div>
            <div>Ώρες</div>
            <div>Παραγγελίες</div>
          </div>
          <ul className="px-4 md:px-5">
            {entries.map((entry) => (
              <HistoryRow key={entry.id} entry={entry} />
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function HistoryRow({ entry }: { entry: WorkEntryRow }) {
  const dateLabel = format(parseISO(entry.date.slice(0, 10)), 'd MMM yyyy', { locale: el })
  return (
    <li className="grid gap-1 border-b border-[var(--border-default)] py-3 text-sm last:border-b-0 sm:grid-cols-[1.2fr_1fr_1fr_0.7fr_0.7fr] sm:items-center sm:gap-3">
      <div className="font-medium">{dateLabel}</div>
      <div className="text-[var(--text-secondary)]">{entry.platform?.trim() || '—'}</div>
      <Numeric className="font-medium">{money(entryNet(entry))}</Numeric>
      <Numeric className="text-[var(--text-secondary)]">{num(entry.hours ?? 0)}</Numeric>
      <Numeric className="text-[var(--text-secondary)]">{num(entry.orders ?? 0)}</Numeric>
    </li>
  )
}
