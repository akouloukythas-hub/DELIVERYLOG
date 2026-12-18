import { useEffect, useState, type FormEvent } from 'react'
import { useLocation } from 'react-router-dom'
import { toast } from 'sonner'
import { useShiftPresets, type ShiftPresetInput } from '../hooks/useShiftPresets'
import { QueryErrorBanner } from './QueryErrorBanner'
import { clockRangeLabel, durationHours, formatClock } from '../lib/shiftDuration'
import type { ShiftPreset } from '../lib/types'

const PRESET_COLORS = ['#64748B', '#D97706', '#0284C7', '#7C3AED', '#E11D48'] as const

type EditorDraft = {
  id: string | null
  name: string
  start_time: string
  end_time: string
  color: string | null
}

function emptyEditor(): EditorDraft {
  return { id: null, name: '', start_time: '', end_time: '', color: null }
}

function editorFromPreset(preset: ShiftPreset): EditorDraft {
  return {
    id: preset.id,
    name: preset.name,
    start_time: formatClock(preset.start_time),
    end_time: formatClock(preset.end_time),
    color: preset.color,
  }
}

function hoursLabel(hours: number) {
  return new Intl.NumberFormat('el-GR', { maximumFractionDigits: 2 }).format(hours)
}

export function ShiftPresetsSection() {
  const location = useLocation()
  const { query, presets, isLoading, createMutation, updateMutation, deleteMutation, seedMutation } =
    useShiftPresets()
  const [editor, setEditor] = useState<EditorDraft | null>(null)
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const preview = editor ? durationHours(editor.start_time, editor.end_time) : null
  const busy =
    createMutation.isPending || updateMutation.isPending || deleteMutation.isPending || seedMutation.isPending

  useEffect(() => {
    if (location.hash !== '#shift-presets') return
    document.getElementById('shift-presets')?.scrollIntoView({ block: 'start' })
  }, [location.hash])

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!editor) return
    try {
      const name = editor.name.trim()
      if (!name) throw new Error('Το όνομα βάρδιας είναι υποχρεωτικό')
      if (preview == null) throw new Error('Η ώρα έναρξης και λήξης πρέπει να διαφέρουν')
      const input: ShiftPresetInput = {
        name,
        start_time: editor.start_time,
        end_time: editor.end_time,
        color: editor.color,
      }
      if (editor.id) {
        await updateMutation.mutateAsync({ id: editor.id, patch: input })
        toast.success('Η βάρδια ενημερώθηκε')
      } else {
        const sortOrder = presets.reduce((max, preset) => Math.max(max, preset.sort_order), -1) + 1
        await createMutation.mutateAsync({ ...input, sort_order: sortOrder })
        toast.success('Η βάρδια αποθηκεύτηκε')
      }
      setEditor(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Αποτυχία αποθήκευσης')
    }
  }

  async function remove(id: string) {
    try {
      await deleteMutation.mutateAsync(id)
      if (editor?.id === id) setEditor(null)
      setPendingDelete(null)
      toast.success('Η βάρδια διαγράφηκε')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Αποτυχία διαγραφής')
    }
  }

  async function seed() {
    try {
      await seedMutation.mutateAsync()
      toast.success('Φορτώθηκαν οι προεπιλεγμένες βάρδιες')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Αποτυχία φόρτωσης')
    }
  }

  return (
    <section id="shift-presets" className="app-card max-w-xl scroll-mt-24 space-y-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold leading-[1.3]">Προαποθηκευμένες Βάρδιες</h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Οι τύποι βάρδιας συμπληρώνουν ώρες με ένα πάτημα.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setEditor(emptyEditor())}
          disabled={busy}
          className="btn-primary shrink-0 px-3 py-2 text-sm font-medium disabled:opacity-60"
        >
          Νέα
        </button>
      </div>

      {query.isError ? (
        <QueryErrorBanner
          title="Δεν φορτώθηκαν οι βάρδιες"
          message={query.error instanceof Error ? query.error.message : 'Preset lookup failed'}
        />
      ) : null}

      {isLoading ? (
        <div className="h-16 animate-pulse rounded-xl bg-[var(--bg-subtle)]" aria-hidden />
      ) : null}

      {!isLoading && !query.isError && presets.length === 0 ? (
        <div className="rounded-xl bg-[var(--bg-subtle)] px-4 py-3">
          <p className="text-sm text-[var(--text-secondary)]">Δεν έχεις αποθηκευμένες βάρδιες.</p>
          <button
            type="button"
            onClick={() => void seed()}
            disabled={busy}
            className="btn-primary mt-3 px-4 py-2 text-sm font-medium disabled:opacity-60"
          >
            Φόρτωση προεπιλεγμένων βαρδιών
          </button>
        </div>
      ) : null}

      {presets.length > 0 ? (
        <ul className="divide-y divide-[var(--border-default)]">
          {presets.map((preset) => {
            const range = clockRangeLabel(preset.start_time, preset.end_time)
            const confirming = pendingDelete === preset.id
            return (
              <li key={preset.id} className="flex items-center gap-3 py-3">
                {preset.color ? (
                  <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: preset.color }} aria-hidden />
                ) : (
                  <span className="size-2.5 shrink-0 rounded-full bg-[var(--bg-subtle)]" aria-hidden />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-[var(--text-primary)]">{preset.name}</div>
                  <div className="text-xs tabular-nums text-[var(--text-secondary)]">
                    {range} · {hoursLabel(preset.duration_hours)} ώρες
                  </div>
                </div>
                {confirming ? (
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPendingDelete(null)}
                      className="text-xs text-[var(--text-secondary)]"
                    >
                      Ακύρωση
                    </button>
                    <button
                      type="button"
                      onClick={() => void remove(preset.id)}
                      disabled={busy}
                      className="text-xs font-medium text-[var(--negative)] disabled:opacity-60"
                    >
                      Διαγραφή
                    </button>
                  </div>
                ) : (
                  <div className="flex shrink-0 items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setPendingDelete(null)
                        setEditor(editorFromPreset(preset))
                      }}
                      className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      Επεξεργασία
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDelete(preset.id)}
                      className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      Διαγραφή
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      ) : null}

      {editor ? (
        <form className="grid gap-4 border-t border-[var(--border-default)] pt-4" onSubmit={(event) => void save(event)}>
          <label className="grid gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
            Όνομα βάρδιας
            <input
              value={editor.name}
              onChange={(event) => setEditor((current) => (current ? { ...current, name: event.target.value } : current))}
              className="rounded-xl bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] ring-1 ring-[var(--border-default)]"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
              Ώρα έναρξης
              <input
                type="time"
                required
                value={editor.start_time}
                onChange={(event) =>
                  setEditor((current) => (current ? { ...current, start_time: event.target.value } : current))
                }
                className="rounded-xl bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] tabular-nums ring-1 ring-[var(--border-default)]"
              />
            </label>
            <label className="grid gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
              Ώρα λήξης
              <input
                type="time"
                required
                value={editor.end_time}
                onChange={(event) =>
                  setEditor((current) => (current ? { ...current, end_time: event.target.value } : current))
                }
                className="rounded-xl bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] tabular-nums ring-1 ring-[var(--border-default)]"
              />
            </label>
          </div>
          <p className="text-sm tabular-nums text-[var(--text-secondary)]">
            {preview == null ? 'Σύνολο ωρών: —' : `Σύνολο ωρών: ${hoursLabel(preview)}`}
            {editor.start_time && editor.end_time && editor.end_time < editor.start_time
              ? ' · διανυκτέρευση'
              : ''}
          </p>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Χρώμα">
            <button
              type="button"
              aria-pressed={editor.color == null}
              onClick={() => setEditor((current) => (current ? { ...current, color: null } : current))}
              className={
                editor.color == null
                  ? 'rounded-full bg-[var(--bg-subtle)] px-3 py-1 text-xs font-medium text-[var(--text-primary)] ring-1 ring-[var(--accent-primary)]'
                  : 'rounded-full px-3 py-1 text-xs text-[var(--text-secondary)] ring-1 ring-[var(--border-default)]'
              }
            >
              Χωρίς
            </button>
            {PRESET_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={color}
                aria-pressed={editor.color === color}
                onClick={() => setEditor((current) => (current ? { ...current, color } : current))}
                className={
                  editor.color === color
                    ? 'size-7 rounded-full ring-2 ring-[var(--accent-primary)] ring-offset-2 ring-offset-[var(--bg-surface)]'
                    : 'size-7 rounded-full'
                }
                style={{ backgroundColor: color }}
              />
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditor(null)}
              className="rounded-xl bg-[var(--bg-subtle)] px-4 py-2 text-sm"
            >
              Ακύρωση
            </button>
            <button
              type="submit"
              disabled={busy}
              className="btn-primary px-4 py-2 text-sm font-medium disabled:opacity-60"
            >
              Αποθήκευση
            </button>
          </div>
        </form>
      ) : null}
    </section>
  )
}
