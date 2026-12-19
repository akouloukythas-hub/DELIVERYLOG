import { useCallback, useRef, useState } from 'react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import type { ReceiptApplyOptions } from '../components/ReceiptScanModal'
import type { EntryDraft } from '../components/ShiftEntryForm'
import { durationHours, formatClock, toDbTime } from '../lib/shiftDuration'
import { asNumber } from '../lib/number'
import { combineFuelTotals, subtractFuelReceipt } from '../lib/receiptDedup'
import type { PendingFuelReceipt, ShiftPreset, WorkEntryRow } from '../lib/types'
import { isOffEntry } from '../lib/workEntry'
import { useDbUserId } from './useDbUserId'
import { useFuelReceipts } from './useFuelReceipts'
import { useWorkEntries } from './useWorkEntries'
import { useWorkspaceSettings, type WorkspaceSettings } from './useWorkspaceSettings'

type EntryPayload = Omit<WorkEntryRow, 'id' | 'created_at' | 'updated_at'>

const numericDraftFields: { key: keyof EntryDraft; label: string }[] = [
  { key: 'daily_wage', label: 'Ημερομίσθιο' },
  { key: 'tips', label: 'Tips' },
  { key: 'hours', label: 'Ώρες' },
  { key: 'km', label: 'Χιλιόμετρα' },
  { key: 'liters_per_100km', label: 'Λίτρα / 100 km' },
  { key: 'orders', label: 'Παραγγελίες' },
  { key: 'fuel_liters', label: 'Λίτρα' },
  { key: 'fuel_price_per_liter', label: 'Τιμή λίτρου' },
  { key: 'service_cost', label: 'Έξοδα service' },
  { key: 'fixed_cost', label: 'Πάγια έξοδα' },
]

const FUEL_PRICE_REQUIRED =
  'Συμπλήρωσε και την τιμή λίτρου (€/L) στα επιπλέον έξοδα για να αποθηκευτεί το κόστος καυσίμου'

class ShiftValidationError extends Error {}

function errorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code
    return typeof code === 'string' ? code : undefined
  }
  return undefined
}

function draftAmount(value: unknown) {
  const n = asNumber(value)
  if (n === 0) return '0'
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
    liters_per_100km: '0',
    orders: '0',
    fuel_liters: '0',
    fuel_price_per_liter: '0',
    fuel_cost: '',
    service_cost: '0',
    fixed_cost: '0',
    start_time: '',
    end_time: '',
    preset_id: '',
  }
}

function wageFromHours(
  hoursRaw: string,
  isHoliday: boolean,
  settings: WorkspaceSettings | null | undefined,
) {
  const hours = Number(hoursRaw.trim() === '' ? 0 : hoursRaw)
  if (!Number.isFinite(hours) || hours <= 0) return '0'
  const base = asNumber(settings?.default_hourly_rate)
  const holiday = asNumber(settings?.holiday_hourly_rate)
  const allowance = asNumber(settings?.default_fuel_allowance)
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

function costFromFuelLiters(litersRaw: string, priceRaw: string) {
  const liters = Number(litersRaw)
  const price = Number(priceRaw)
  if (!Number.isFinite(liters) || !Number.isFinite(price) || price <= 0 || liters <= 0 || litersRaw.trim() === '') {
    return ''
  }
  return String(Math.round(liters * price * 100) / 100)
}

function parseNonNegative(raw: string, label: string): number {
  const trimmed = raw.trim()
  const n = trimmed === '' ? 0 : Number(trimmed)
  if (!Number.isFinite(n) || n < 0) {
    throw new ShiftValidationError(`${label} πρέπει να είναι αριθμός μεγαλύτερος ή ίσος με 0`)
  }
  return n
}

export function useShiftEntryForm() {
  const [isOpen, setIsOpenState] = useState(false)
  const [editing, setEditing] = useState<WorkEntryRow | null>(null)
  const [draft, setDraft] = useState<EntryDraft>(createEmptyDraft)
  const [pendingReceipts, setPendingReceipts] = useState<PendingFuelReceipt[]>([])
  const [isHoliday, setIsHoliday] = useState(false)
  const [dayKind, setDayKind] = useState<'normal' | 'holiday' | 'off'>('normal')
  const [wageTouched, setWageTouched] = useState(false)
  const [fuelPriceRequest, setFuelPriceRequest] = useState(0)
  const submitLockRef = useRef(false)
  const platformTouchedRef = useRef(false)

  const { workspaceId, createMutation, updateMutation, deleteMutation } = useWorkEntries({ list: false })
  const { insertManyMutation: insertFuelReceiptsMutation } = useFuelReceipts()
  const dbUserId = useDbUserId()
  const { query: settingsQuery } = useWorkspaceSettings()
  const settings = settingsQuery.data

  const setIsOpen = useCallback((open: boolean) => {
    setIsOpenState(open)
    if (!open) setPendingReceipts([])
  }, [])

  const openCreate = useCallback(() => {
    platformTouchedRef.current = false
    setEditing(null)
    setPendingReceipts([])
    setIsHoliday(false)
    setDayKind('normal')
    setWageTouched(false)
    setDraft({
      ...createEmptyDraft(),
      platform: settings?.default_platform ?? '',
    })
  }, [settings?.default_platform])

  const seedDefaultPlatform = useCallback(() => {
    const defaultPlatform = settings?.default_platform ?? ''
    if (!defaultPlatform || platformTouchedRef.current) return
    setDraft((current) => {
      if (current.platform.trim() !== '') return current
      return { ...current, platform: defaultPlatform }
    })
  }, [settings?.default_platform])

  function openEdit(entry: WorkEntryRow) {
    platformTouchedRef.current = true
    const off = isOffEntry(entry)
    setEditing(entry)
    setPendingReceipts([])
    setIsHoliday(false)
    setDayKind(off ? 'off' : 'normal')
    setWageTouched(true)
    setFuelPriceRequest(0)
    setDraft({
      date: entry.date,
      platform: entry.platform ?? '',
      daily_wage: draftAmount(entry.daily_wage),
      tips: draftAmount(entry.tips),
      hours: draftAmount(entry.hours),
      km: draftAmount(entry.km),
      liters_per_100km: draftAmount(entry.liters_per_100km),
      orders: draftAmount(entry.orders),
      fuel_liters: draftAmount(entry.fuel_liters),
      fuel_price_per_liter: draftAmount(entry.fuel_price_per_liter),
      fuel_cost: (() => {
        const liters = asNumber(entry.fuel_liters)
        const price = asNumber(entry.fuel_price_per_liter)
        return liters > 0 && price > 0 ? String(Math.round(liters * price * 100) / 100) : ''
      })(),
      service_cost: draftAmount(entry.service_cost),
      fixed_cost: draftAmount(entry.fixed_cost),
      start_time: formatClock(entry.start_time),
      end_time: formatClock(entry.end_time),
      preset_id: entry.preset_id ?? '',
    })
    setIsOpen(true)
  }

  function applyRepo() {
    setIsHoliday(false)
    setWageTouched(false)
    setPendingReceipts([])
    setDraft((current) => ({
      ...current,
      daily_wage: '0',
      tips: '0',
      hours: '0',
      km: '0',
      liters_per_100km: '0',
      orders: '0',
      fuel_liters: '0',
      fuel_price_per_liter: '0',
      fuel_cost: '',
      service_cost: '0',
      fixed_cost: '0',
      start_time: '',
      end_time: '',
      preset_id: '',
    }))
  }

  function updateDraft(key: keyof EntryDraft, value: string) {
    if (draft[key] === value) return
    if (key === 'daily_wage') setWageTouched(true)
    if (key === 'platform') platformTouchedRef.current = true
    setDraft((current) => {
      if (current[key] === value) return current
      const next = { ...current, [key]: value }
      let hoursChanged = key === 'hours'
      if ((key === 'start_time' || key === 'end_time') && next.start_time && next.end_time) {
        const hours = durationHours(next.start_time, next.end_time)
        if (hours != null) {
          const hoursText = String(hours)
          hoursChanged = next.hours !== hoursText
          next.hours = hoursText
        }
      }
      if (hoursChanged && !editing && !wageTouched) {
        const wage = wageFromHours(next.hours, isHoliday, settings)
        if (wage != null) next.daily_wage = wage
      }
      if (key === 'fuel_cost') {
        if (next.fuel_cost.trim() === '' || asNumber(next.fuel_cost) <= 0) {
          next.fuel_liters = '0'
        } else {
          const liters = litersFromFuelCost(next.fuel_cost, next.fuel_price_per_liter)
          if (liters != null) next.fuel_liters = liters
        }
      } else if (key === 'fuel_price_per_liter') {
        if (next.fuel_cost.trim() !== '') {
          const liters = litersFromFuelCost(next.fuel_cost, next.fuel_price_per_liter)
          next.fuel_liters = liters ?? '0'
        }
      } else if (key === 'fuel_liters') {
        next.fuel_cost = costFromFuelLiters(next.fuel_liters, next.fuel_price_per_liter)
      }
      return next
    })
  }

  function applyPreset(preset: ShiftPreset) {
    const hours = String(asNumber(preset.duration_hours))
    setDraft((current) => {
      const next = {
        ...current,
        preset_id: preset.id,
        start_time: formatClock(preset.start_time),
        end_time: formatClock(preset.end_time),
        hours,
      }
      if (!editing && !wageTouched) {
        const wage = wageFromHours(hours, isHoliday, settings)
        if (wage != null) next.daily_wage = wage
      }
      return next
    })
  }

  function clearPreset() {
    setDraft((current) => ({ ...current, preset_id: '' }))
  }

  function applyScannedReceipt(
    receipt: PendingFuelReceipt,
    options: ReceiptApplyOptions,
  ) {
    setDraft((current) => {
      const combined = combineFuelTotals(
        {
          fuel_liters: asNumber(current.fuel_liters),
          fuel_price_per_liter: asNumber(current.fuel_price_per_liter),
          fuel_cost: asNumber(current.fuel_cost),
        },
        receipt,
        options.mode,
      )
      return {
        ...current,
        date: options.updateShiftDate ? receipt.receipt_date : current.date,
        fuel_liters: combined.fuel_liters > 0 ? String(combined.fuel_liters) : '0',
        fuel_price_per_liter:
          combined.fuel_price_per_liter > 0 ? String(combined.fuel_price_per_liter) : '0',
        fuel_cost: combined.fuel_cost > 0 ? String(combined.fuel_cost) : '',
      }
    })
    setPendingReceipts((current) =>
      options.mode === 'replace' ? [receipt] : [...current, receipt],
    )
    toast.success(
      options.mode === 'append'
        ? 'Η απόδειξη προστέθηκε στα καύσιμα'
        : 'Τα στοιχεία της απόδειξης συμπληρώθηκαν',
    )
  }

  function removePendingReceipt(clientId: string) {
    const target = pendingReceipts.find((item) => item.clientId === clientId)
    if (!target) return
    setPendingReceipts((current) => current.filter((item) => item.clientId !== clientId))
    setDraft((current) => {
      const reduced = subtractFuelReceipt(
        {
          fuel_liters: asNumber(current.fuel_liters),
          fuel_price_per_liter: asNumber(current.fuel_price_per_liter),
          fuel_cost: asNumber(current.fuel_cost),
        },
        target,
      )
      return {
        ...current,
        fuel_liters: reduced.fuel_liters > 0 ? String(reduced.fuel_liters) : '0',
        fuel_price_per_liter:
          reduced.fuel_price_per_liter > 0 ? String(reduced.fuel_price_per_liter) : '0',
        fuel_cost: reduced.fuel_cost > 0 ? String(reduced.fuel_cost) : '',
      }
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
      setFuelPriceRequest(0)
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
    if (submitLockRef.current) return null
    submitLockRef.current = true
    try {
      if (!workspaceId) {
        throw new ShiftValidationError('Το workspace δεν είναι έτοιμο ακόμα. Δοκίμασε ξανά σε λίγο.')
      }
      const userId = dbUserId.data
      if (!userId) {
        throw new ShiftValidationError('Ο λογαριασμός δεν έχει συγχρονιστεί ακόμα. Δοκίμασε ξανά σε λίγο.')
      }
      if (!draft.date.trim()) throw new ShiftValidationError('Η ημερομηνία είναι υποχρεωτική')
      const off = dayKind === 'off'
      if (!off && asNumber(draft.fuel_cost) > 0 && asNumber(draft.fuel_price_per_liter) <= 0) {
        setFuelPriceRequest((current) => current + 1)
        throw new ShiftValidationError(FUEL_PRICE_REQUIRED)
      }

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
        liters_per_100km: numbers.liters_per_100km,
        orders: Math.trunc(numbers.orders),
        fuel_liters: numbers.fuel_liters,
        fuel_price_per_liter: numbers.fuel_price_per_liter,
        service_cost: off ? 0 : numbers.service_cost,
        fixed_cost: off ? 0 : numbers.fixed_cost,
        preset_id: off ? null : draft.preset_id.trim() || null,
        start_time: off ? null : toDbTime(draft.start_time),
        end_time: off ? null : toDbTime(draft.end_time),
      }
      if (off) {
        payload.daily_wage = 0
        payload.tips = 0
        payload.hours = 0
        payload.km = 0
        payload.liters_per_100km = 0
        payload.orders = 0
        payload.fuel_liters = 0
        payload.fuel_price_per_liter = 0
        payload.platform = null
      }

      const receiptsToSave = off ? [] : pendingReceipts

      if (editing) {
        const saved = await updateMutation.mutateAsync({ id: editing.id, patch: payload })
        if (receiptsToSave.length > 0) {
          try {
            await insertFuelReceiptsMutation.mutateAsync({
              workspaceId,
              userId,
              workEntryId: saved.id,
              receipts: receiptsToSave,
            })
          } catch (receiptError) {
            console.error('[useShiftEntryForm] Failed to save fuel receipts:', receiptError)
            toast.warning('Η βάρδια ενημερώθηκε, αλλά δεν αποθηκεύτηκαν τα στοιχεία της απόδειξης.')
            setPendingReceipts([])
            setIsOpen(false)
            return 'updated' as const
          }
        }
        setPendingReceipts([])
        toast.success('Οι αλλαγές αποθηκεύτηκαν')
        setIsOpen(false)
        return 'updated' as const
      }

      const created = await createMutation.mutateAsync(payload)
      if (receiptsToSave.length > 0) {
        try {
          await insertFuelReceiptsMutation.mutateAsync({
            workspaceId,
            userId,
            workEntryId: created.id,
            receipts: receiptsToSave,
          })
        } catch (receiptError) {
          console.error('[useShiftEntryForm] Failed to save fuel receipts:', receiptError)
          toast.warning('Η βάρδια καταχωρήθηκε, αλλά δεν αποθηκεύτηκαν τα στοιχεία της απόδειξης.')
          setPendingReceipts([])
          return 'created' as const
        }
      }
      setPendingReceipts([])
      toast.success(off ? 'Το ρεπό καταχωρήθηκε' : 'Η βάρδια καταχωρήθηκε')
      return 'created' as const
    } catch (error) {
      if (error instanceof ShiftValidationError) {
        toast.error(error.message)
      } else if (errorCode(error) === '23505') {
        toast.error(
          dayKind === 'off'
            ? 'Υπάρχει ήδη ρεπό καταχωρημένο για αυτή την ημερομηνία.'
            : 'Υπάρχει ήδη βάρδια για αυτή την ημερομηνία και πλατφόρμα.',
        )
      } else {
        toast.error('Αποτυχία αποθήκευσης. Δοκίμασε ξανά.')
      }
      return null
    } finally {
      submitLockRef.current = false
    }
  }

  return {
    isOpen,
    setIsOpen,
    editing,
    draft,
    pendingReceipts,
    dayKind,
    wageTouched,
    fuelPriceRequest,
    settings,
    settingsQuery,
    workspaceId,
    dbUserId,
    createMutation,
    updateMutation,
    deleteMutation,
    saving:
      createMutation.isPending ||
      updateMutation.isPending ||
      insertFuelReceiptsMutation.isPending ||
      dbUserId.isLoading,
    openCreate,
    seedDefaultPlatform,
    openEdit,
    updateDraft,
    applyPreset,
    clearPreset,
    applyScannedReceipt,
    removePendingReceipt,
    onShiftMode,
    selectDayKind,
    submit,
  }
}
