import { useState } from 'react'
import { toast } from 'sonner'
import { QueryErrorBanner } from '../components/QueryErrorBanner'
import { ShiftPresetsSection } from '../components/ShiftPresetsSection'
import { useWorkspaceSettings } from '../hooks/useWorkspaceSettings'
import { asNumber } from '../lib/number'

function settingsDraft(settings: {
  default_hourly_rate?: unknown
  holiday_hourly_rate?: unknown
  default_fuel_allowance?: unknown
  default_platform?: string | null
} | null | undefined) {
  return {
    default_hourly_rate: String(asNumber(settings?.default_hourly_rate)),
    holiday_hourly_rate: String(asNumber(settings?.holiday_hourly_rate)),
    default_fuel_allowance: String(asNumber(settings?.default_fuel_allowance)),
    default_platform: settings?.default_platform ?? '',
  }
}

function parseNonNegative(raw: string, label: string) {
  const trimmed = raw.trim()
  const n = trimmed === '' ? 0 : Number(trimmed)
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`${label} πρέπει να είναι αριθμός μεγαλύτερος ή ίσος με 0`)
  }
  return n
}

export function SettingsPage() {
  const { query, saveMutation } = useWorkspaceSettings()
  const settings = query.data
  const [draft, setDraft] = useState(() => settingsDraft(settings))
  const [dirty, setDirty] = useState(false)
  const [syncedSettings, setSyncedSettings] = useState(settings)
  if (settings !== syncedSettings) {
    setSyncedSettings(settings)
    if (!dirty) setDraft(settingsDraft(settings))
  }

  async function save() {
    try {
      await saveMutation.mutateAsync({
        default_hourly_rate: parseNonNegative(draft.default_hourly_rate, 'Ωρομίσθιο'),
        holiday_hourly_rate: parseNonNegative(draft.holiday_hourly_rate, 'Ωρομίσθιο αργίας'),
        default_fuel_allowance: parseNonNegative(draft.default_fuel_allowance, 'Επίδομα καυσίμου'),
        default_platform: draft.default_platform.trim() || null,
      })
      setDirty(false)
      toast.success('Οι ρυθμίσεις αποθηκεύτηκαν')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Αποτυχία αποθήκευσης')
    }
  }

  return (
    <section className="mx-auto w-full max-w-xl space-y-4">
      {query.isError ? (
        <QueryErrorBanner
          title="Δεν φορτώθηκαν οι ρυθμίσεις"
          message={query.error instanceof Error ? query.error.message : 'Settings lookup failed'}
        />
      ) : null}
      <form
        className="app-card corner-shell grid gap-4 p-5"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <div>
          <h2 className="text-base font-semibold leading-[1.3]">Βάρδια</h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Τα ποσά χρησιμοποιούνται στις νέες καταχωρήσεις.
          </p>
        </div>
        {(
          [
            ['default_hourly_rate', 'Βασικό ωρομίσθιο €/h'],
            ['holiday_hourly_rate', 'Ωρομίσθιο αργίας €/h'],
            ['default_fuel_allowance', 'Ημερήσιο επίδομα καυσίμου €'],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="grid gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
            {label}
            <input
              type="number"
              min={0}
              step="any"
              value={draft[key]}
              onChange={(event) => {
                setDirty(true)
                setDraft((current) => ({ ...current, [key]: event.target.value }))
              }}
              className="rounded-xl bg-[var(--bg-subtle)] px-3 py-2 text-base text-[var(--text-primary)] tabular-nums ring-1 ring-[var(--border-default)] md:text-sm"
            />
          </label>
        ))}
        <label className="grid gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
          Προεπιλεγμένη πλατφόρμα
          <input
            value={draft.default_platform}
            onChange={(event) => {
              setDirty(true)
              setDraft((current) => ({ ...current, default_platform: event.target.value }))
            }}
            placeholder="Wolt"
            className="rounded-xl bg-[var(--bg-subtle)] px-3 py-2 text-base text-[var(--text-primary)] ring-1 ring-[var(--border-default)] placeholder:text-[var(--text-muted)] md:text-sm"
          />
        </label>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saveMutation.isPending || query.isLoading}
            className="btn-primary px-4 py-2 text-sm font-medium disabled:opacity-60"
          >
            Αποθήκευση
          </button>
        </div>
      </form>
      <ShiftPresetsSection />
    </section>
  )
}
