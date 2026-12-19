import { lazy, Suspense, useEffect, useRef } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { QueryErrorBanner } from '../components/QueryErrorBanner'
import { ShiftEntryForm } from '../components/ShiftEntryForm'
import { useActiveWorkspaceId } from '../hooks/useActiveWorkspaceId'
import { useShiftEntryForm } from '../hooks/useShiftEntryForm'
import { cn } from '../lib/utils'

const ImportPage = lazy(() =>
  import('./ImportPage').then((module) => ({ default: module.ImportPage })),
)

const ENTRY_TABS = [
  { id: 'manual', label: 'Χειροκίνητη' },
  { id: 'import', label: 'Import Αρχείου' },
] as const

export function WorkLogPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const importTab = searchParams.get('tab') === 'import'
  const createRequested = Boolean((location.state as { create?: boolean } | null)?.create)
  const form = useShiftEntryForm()
  const workspaceQuery = useActiveWorkspaceId()
  const seeded = useRef(false)

  const bootstrapError =
    (form.dbUserId.isError &&
      (form.dbUserId.error instanceof Error ? form.dbUserId.error.message : 'User lookup failed')) ||
    (workspaceQuery.isError &&
      (workspaceQuery.error instanceof Error
        ? workspaceQuery.error.message
        : 'Workspace lookup failed')) ||
    null

  const workspaceNotReady =
    !bootstrapError &&
    !workspaceQuery.isLoading &&
    !form.dbUserId.isLoading &&
    form.dbUserId.isFetched &&
    (!form.dbUserId.data || !form.workspaceId)

  useEffect(() => {
    if (!createRequested) return
    navigate('/work-log', { replace: true, state: null })
  }, [createRequested, navigate])

  const { seedDefaultPlatform } = form

  useEffect(() => {
    if (seeded.current || form.settingsQuery.isLoading) return
    seeded.current = true
    seedDefaultPlatform()
  }, [form.settingsQuery.isLoading, seedDefaultPlatform])

  function selectTab(next: (typeof ENTRY_TABS)[number]['id']) {
    const params = new URLSearchParams(searchParams)
    if (next === 'import') params.set('tab', 'import')
    else params.delete('tab')
    setSearchParams(params, { replace: true })
  }

  async function save() {
    const result = await form.submit()
    if (result !== 'created') return
    form.openCreate()
  }

  return (
    <section className="space-y-6">
      <div className="flex justify-center">
        <div
          role="group"
          aria-label="Τρόπος καταχώρησης"
          className="inline-flex rounded-full bg-[var(--bg-subtle)] p-1"
        >
          {ENTRY_TABS.map((tab) => {
            const selected = tab.id === 'import' ? importTab : !importTab
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={selected}
                onClick={() => selectTab(tab.id)}
                className={cn(
                  'h-9 rounded-full px-4 text-sm whitespace-nowrap',
                  selected
                    ? 'bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] shadow-[var(--shadow)]'
                    : 'bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
              >
                {tab.label}
              </button>
            )
          })}
        </div>
      </div>
      <div className="mx-auto w-full max-w-2xl">
        {importTab ? (
          <Suspense
            fallback={
              <div
                className="app-card h-40 animate-pulse bg-[var(--bg-subtle)]"
                role="status"
                aria-label="Φόρτωση"
              />
            }
          >
            <ImportPage embedded />
          </Suspense>
        ) : (
          <>
            {bootstrapError ? (
              <QueryErrorBanner title="Δεν φορτώθηκε η καταχώρηση" message={bootstrapError} />
            ) : null}
            {workspaceNotReady ? (
              <QueryErrorBanner
                title="Ο λογαριασμός δεν είναι έτοιμος"
                message="Δεν βρέθηκε workspace. Ολοκλήρωσε / κάνε Retry στο Account sync και ξαναφόρτωσε."
              />
            ) : null}
            <ShiftEntryForm
              editing={false}
              draft={form.draft}
              pendingReceipts={form.pendingReceipts}
              dayKind={form.dayKind}
              wageTouched={form.wageTouched}
              settings={form.settings}
              saving={form.saving}
              fuelPriceRequest={form.fuelPriceRequest}
              onClose={() => navigate('/dashboard')}
              onSave={() => void save()}
              onShiftMode={form.onShiftMode}
              onDayKind={form.selectDayKind}
              onHoliday={(holiday) => form.selectDayKind(holiday ? 'holiday' : 'normal')}
              onChange={form.updateDraft}
              onApplyPreset={form.applyPreset}
              onClearPreset={form.clearPreset}
              onApplyReceipt={form.applyScannedReceipt}
              onRemovePendingReceipt={form.removePendingReceipt}
            />
          </>
        )}
      </div>
    </section>
  )
}
