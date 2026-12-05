import { useCallback, useState } from 'react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import type { EntryDraft } from '../components/ShiftEntryForm'
import type { WorkEntryRow } from '../lib/types'
import { useDbUserId } from './useDbUserId'
import { useWorkEntries } from './useWorkEntries'
import { useWorkspaceSettings, type WorkspaceSettings } from './useWorkspaceSettings'

type EntryPayload = Omit<WorkEntryRow, 'id' | 'created_at' | 'updated_at'>

const numericDraftFields: { key: keyof EntryDraft; label: string }[] = [
  { key: 'daily_wage', label: 'Ημερομίσθιο' },
  { key: 'tips', label: 'Tips' },
  { key: 'hours', label: 'Ώρες' },
  { key: 'km', label: 'Χιλιόμετρα' },
  { key: 'orders', label: 'Παραγγελίες' },
  { key: 'fuel_liters', label: 'Λίτρα' },
  { key: 'fuel_price_per_liter', label: 'Τιμή λίτρου' },
  { key: 'service_cost', label: 'Έξοδα service' },
  { key: 'fixed_cost', label: 'Πάγια έξοδα' },
]

function draftAmount(value: number | null | undefined) {
  const n = Number(value ?? 0)
  if (!Number.isFinite(n) || n === 0) return '0'
  return String(n)
}

function createEmptyDraft(): EntryDraft {
  return {
    date: format(new Date(), 'yyyy-MM-dd'),
    platform: '',
    daily_wage: '0',
    tips: '0',
    hours: '0',
    km: '0',
    orders: '0',
    fuel_liters: '0',
    fuel_price_per_liter: '0',
    fuel_cost: '',
    service_cost: '0',
    fixed_cost: '0',
  }
}

function settingNumber(value: number | string | null | undefined) {
  const n = Number(value ?? 0)
  return Number.isFinite(n) ? n : 0
}

function wageFromHours(
  hoursRaw: string,
  isHoliday: boolean,
  settings: WorkspaceSettings | null | undefined,
) {
  const hours = Number(hoursRaw.trim() === '' ? 0 : hoursRaw)
  if (!Number.isFinite(hours) || hours <= 0) return '0'
  const base = settingNumber(settings?.default_hourly_rate)
  const holiday = settingNumber(settings?.holiday_hourly_rate)
  const allowance = settingNumber(settings?.default_fuel_allowance)
  const rate = isHoliday && holiday > 0 ? holiday : base
  if (!(rate > 0 || allowance > 0)) return null
  return String(Math.round((hours * rate + allowance) * 100) / 100)
}

function litersFromFuelCost(costRaw: string, priceRaw: string) {
  const cost = Number(costRaw)
  const price = Number(priceRaw)
  if (!Number.isFinite(cost) || !Number.isFinite(price) || price <= 0 || cost <= 0 || costRaw.trim() === '') {
    return null
  }
  return String(Math.round((cost / price) * 1000) / 1000)
}

function parseNonNegative(raw: string, label: string): number {
  const trimmed = raw.trim()
  const n = trimmed === '' ? 0 : Number(trimmed)
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`${label} πρέπει να είναι αριθμός μεγαλύτερος ή ίσος με 0`)
  }
  return n
}

export function useShiftEntryForm() {
  const [isOpen, setIsOpen] = useState(false)
  const [editing, setEditing] = useState<WorkEntryRow | null>(null)
  const [draft, setDraft] = useState<EntryDraft>(createEmptyDraft)
  const [isHoliday, setIsHoliday] = useState(false)
  const [dayKind, setDayKind] = useState<'normal' | 'holiday' | 'off'>('normal')
  const [wageTouched, setWageTouched] = useState(false)

  const { workspaceId, createMutation, updateMutation, deleteMutation } = useWorkEntries({ list: false })
  const dbUserId = useDbUserId()
  const { query: settingsQuery } = useWorkspaceSettings()
  const settings = settingsQuery.data

  const openCreate = useCallback(() => {
    setEditing(null)
    setIsHoliday(false)
    setDayKind('normal')
    setWageTouched(false)
    setDraft({
      ...createEmptyDraft(),
      platform: settings?.default_platform ?? '',
    })
  }, [settings?.default_platform])

  function openEdit(entry: WorkEntryRow) {
    setEditing(entry)
    setIsHoliday(false)
    setDayKind('normal')
    setWageTouched(true)
    setDraft({
      date: entry.date,
      platform: entry.platform ?? '',
      daily_wage: draftAmount(entry.daily_wage),
      tips: draftAmount(entry.tips),
      hours: draftAmount(entry.hours),
      km: draftAmount(entry.km),
      orders: draftAmount(entry.orders),
      fuel_liters: draftAmount(entry.fuel_liters),
      fuel_price_per_liter: draftAmount(entry.fuel_price_per_liter),
      fuel_cost:
        (entry.fuel_liters ?? 0) > 0 && (entry.fuel_price_per_liter ?? 0) > 0
          ? String(Math.round(entry.fuel_liters * entry.fuel_price_per_liter * 100) / 100)
          : '',
      service_cost: draftAmount(entry.service_cost),
      fixed_cost: draftAmount(entry.fixed_cost),
    })
    setIsOpen(true)
  }

  function applyRepo() {
    setIsHoliday(false)
    setWageTouched(false)
    setDraft((current) => ({
      ...current,
      daily_wage: '0',
      tips: '0',
      hours: '0',
      km: '0',
      orders: '0',
      fuel_liters: '0',
      fuel_price_per_liter: '0',
      fuel_cost: '',
      service_cost: '0',
      fixed_cost: '0',
    }))
  }

  function updateDraft(key: keyof EntryDraft, value: string) {
    setDraft((current) => {
      if (current[key] === value) return current
      if (key === 'daily_wage') setWageTouched(true)
      const next = { ...current, [key]: value }
      if (key === 'hours' && !editing && !wageTouched) {
        const wage = wageFromHours(value, isHoliday, settings)
        if (wage != null) next.daily_wage = wage
      }
      if (key === 'fuel_cost' || key === 'fuel_price_per_liter') {
        const liters = litersFromFuelCost(next.fuel_cost, next.fuel_price_per_liter)
        if (liters != null) next.fuel_liters = liters
      }
      return next
    })
  }

  function onShiftMode(mode: 'shift' | 'off') {
    if (mode === 'off') {
      selectDayKind('off')
      return
    }
    if (dayKind === 'off') selectDayKind('normal')
  }

  function selectDayKind(kind: 'normal' | 'holiday' | 'off') {
    if (kind === 'off') {
      setDayKind('off')
      applyRepo()
      return
    }
    const leavingOff = dayKind === 'off'
    setDayKind(kind)
    setIsHoliday(kind === 'holiday')
    if (leavingOff) setWageTouched(false)
    setDraft((current) => {
      const base = leavingOff
        ? {
            ...createEmptyDraft(),
            date: current.date,
            platform: current.platform || settings?.default_platform || '',
          }
        : current
      if ((wageTouched && !leavingOff) || editing) return base
      const wage = wageFromHours(base.hours, kind === 'holiday', settings)
      return wage == null ? base : { ...base, daily_wage: wage }
    })
  }

  async function submit() {
    try {
      if (!workspaceId) throw new Error('Workspace not ready')
      const userId = dbUserId.data
      if (!userId) throw new Error('User not synced yet')
      if (!draft.date.trim()) throw new Error('Η ημερομηνία είναι υποχρεωτική')

      const numbers = Object.fromEntries(
        numericDraftFields.map(({ key, label }) => [key, parseNonNegative(draft[key], label)]),
      ) as Record<(typeof numericDraftFields)[number]['key'], number>

      const payload: EntryPayload = {
        workspace_id: workspaceId,
        user_id: userId,
        date: draft.date,
        platform: draft.platform.trim() || null,
        daily_wage: numbers.daily_wage,
        tips: numbers.tips,
        hours: numbers.hours,
        km: numbers.km,
        orders: Math.trunc(numbers.orders),
        fuel_liters: numbers.fuel_liters,
        fuel_price_per_liter: numbers.fuel_price_per_liter,
        service_cost: numbers.service_cost,
        fixed_cost: numbers.fixed_cost,
      }

      if (editing) {
        await updateMutation.mutateAsync({ id: editing.id, patch: payload })
        toast.success('Η βάρδια ενημερώθηκε')
        setIsOpen(false)
        return 'updated' as const
      }

      await createMutation.mutateAsync(payload)
      return 'created' as const
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Η αποθήκευση απέτυχε')
      return null
    }
  }

  return {
    isOpen,
    setIsOpen,
    editing,
    draft,
    dayKind,
    wageTouched,
    settings,
    settingsQuery,
    workspaceId,
    dbUserId,
    createMutation,
    updateMutation,
    deleteMutation,
    saving: createMutation.isPending || updateMutation.isPending || dbUserId.isLoading,
    openCreate,
    openEdit,
    updateDraft,
    onShiftMode,
    selectDayKind,
    submit,
  }
}
