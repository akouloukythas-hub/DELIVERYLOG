import { useAuth } from '@clerk/clerk-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowCounterClockwise,
  Camera,
  Check,
  GasPump,
  Images,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  Receipt,
  SpinnerGap,
  Warning,
} from '@phosphor-icons/react'
import { format, parseISO } from 'date-fns'
import { el } from 'date-fns/locale'
import { useFuelReceipts } from '../hooks/useFuelReceipts'
import { asNumber } from '../lib/number'
import {
  computeReceiptDedupHash,
  findDuplicateFuelReceipt,
} from '../lib/receiptDedup'
import { prepareReceiptImage, ReceiptImageError } from '../lib/receiptImage'
import type {
  FuelReceiptPaymentMethod,
  PendingFuelReceipt,
} from '../lib/types'
import { cn } from '../lib/utils'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'

type ReceiptFieldKey =
  | 'receipt_date'
  | 'receipt_time'
  | 'station_name'
  | 'station_brand'
  | 'station_vat'
  | 'fuel_type'
  | 'liters'
  | 'price_per_liter'
  | 'total_amount'
  | 'payment_method'

type ApiReceiptPayload = {
  receipt_date: string | null
  receipt_time: string | null
  station_name: string | null
  station_brand: string | null
  station_vat: string | null
  fuel_type: string | null
  liters: number | null
  price_per_liter: number | null
  total_amount: number | null
  payment_method: FuelReceiptPaymentMethod | null
  dedup_hash: string | null
  confidence: Partial<Record<ReceiptFieldKey, number>>
  derived_fields: ('liters' | 'price_per_liter' | 'total_amount')[]
  math_mismatch: boolean
  notes?: string
}

type ReviewDraft = {
  receipt_date: string
  receipt_time: string
  station_name: string
  station_brand: string
  station_vat: string
  fuel_type: string
  liters: string
  price_per_liter: string
  total_amount: string
  payment_method: '' | FuelReceiptPaymentMethod
}

type DuplicateAlert = {
  source: 'pending' | 'saved'
  reason: 'hash' | 'date_amount'
  stationLabel: string | null
  amount: number
}

type Step = 'pick' | 'scanning' | 'review' | 'error'

const LOW_CONFIDENCE_THRESHOLD = 0.75
const MATH_TOLERANCE_EUR = 0.05

function formatIsoDateLabel(iso: string): string {
  const parsed = parseISO(iso)
  if (Number.isNaN(parsed.getTime())) return iso
  return format(parsed, 'd MMM yyyy', { locale: el })
}

function formatEur(amount: number): string {
  return new Intl.NumberFormat('el-GR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)
}

function parseDraftNumber(raw: string): number {
  const trimmed = raw.trim().replace(',', '.')
  if (!trimmed) return 0
  const n = Number(trimmed)
  return Number.isFinite(n) && n >= 0 ? n : 0
}

function mapApiErrorMessage(status: number): string {
  if (status === 422) {
    return 'Η εικόνα δεν φαίνεται να είναι απόδειξη πρατηρίου καυσίμων.'
  }
  if (status === 429) {
    return 'Έκανες πολλές σαρώσεις σε λίγο χρόνο. Δοκίμασε ξανά σε λίγα λεπτά.'
  }
  if (status === 413) {
    return 'Η φωτογραφία είναι πολύ μεγάλη. Δοκίμασε ξανά με πιο κοντινή λήψη.'
  }
  if (status === 504) {
    return 'Η ανάγνωση άργησε πολύ. Έλεγξε τη σύνδεσή σου και δοκίμασε ξανά.'
  }
  if (status === 401) {
    return 'Η συνεδρία έληξε. Κάνε ανανέωση και δοκίμασε ξανά.'
  }
  return 'Δεν ήταν δυνατή η ανάγνωση της απόδειξης. Δοκίμασε ξανά με πιο καθαρή φωτογραφία.'
}

function makeClientReceiptId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `rcpt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

export type ReceiptApplyOptions = {
  mode: 'replace' | 'append'
  updateShiftDate: boolean
}

export function ReceiptScanModal({
  open,
  onOpenChange,
  currentShiftDate,
  hasExistingFuel,
  pendingReceipts,
  onApply,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  currentShiftDate: string
  hasExistingFuel: boolean
  pendingReceipts: readonly PendingFuelReceipt[]
  onApply: (receipt: PendingFuelReceipt, options: ReceiptApplyOptions) => void
}) {
  const { getToken } = useAuth()
  const { checkDuplicate } = useFuelReceipts()

  const cameraInputRef = useRef<HTMLInputElement>(null)
  const galleryInputRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const previewUrlRef = useRef<string | null>(null)

  const [step, setStep] = useState<Step>('pick')
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [zoomed, setZoomed] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [confidence, setConfidence] = useState<Partial<Record<ReceiptFieldKey, number>>>({})
  const [derivedFields, setDerivedFields] = useState<string[]>([])
  const [aiNotes, setAiNotes] = useState<string | undefined>(undefined)
  const [touchedFields, setTouchedFields] = useState<Set<string>>(() => new Set())
  const [applyMode, setApplyMode] = useState<'replace' | 'append'>('append')
  const [updateShiftDate, setUpdateShiftDate] = useState(false)
  const [duplicateAlert, setDuplicateAlert] = useState<DuplicateAlert | null>(null)
  const [checkingDuplicate, setCheckingDuplicate] = useState(false)
  const [applying, setApplying] = useState(false)
  const [draft, setDraft] = useState<ReviewDraft>({
    receipt_date: currentShiftDate,
    receipt_time: '',
    station_name: '',
    station_brand: '',
    station_vat: '',
    fuel_type: '',
    liters: '',
    price_per_liter: '',
    total_amount: '',
    payment_method: '',
  })

  function revokePreview() {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current)
      previewUrlRef.current = null
    }
    setPreviewUrl(null)
  }

  function resetState() {
    abortRef.current?.abort()
    abortRef.current = null
    revokePreview()
    setStep('pick')
    setZoomed(false)
    setErrorMessage(null)
    setIsDragging(false)
    setConfidence({})
    setDerivedFields([])
    setAiNotes(undefined)
    setTouchedFields(new Set())
    setApplyMode(hasExistingFuel ? 'append' : 'replace')
    setUpdateShiftDate(false)
    setDuplicateAlert(null)
    setCheckingDuplicate(false)
    setApplying(false)
  }

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current)
        previewUrlRef.current = null
      }
    }
  }, [])

  function handleOpenChange(next: boolean) {
    if (!next) {
      resetState()
    } else {
      setApplyMode(hasExistingFuel ? 'append' : 'replace')
    }
    onOpenChange(next)
  }

  const parsedLiters = parseDraftNumber(draft.liters)
  const parsedPrice = parseDraftNumber(draft.price_per_liter)
  const parsedTotal = parseDraftNumber(draft.total_amount)

  const liveMathMismatch = useMemo(() => {
    if (!(parsedLiters > 0 && parsedPrice > 0 && parsedTotal > 0)) return false
    const expected = Math.round(parsedLiters * parsedPrice * 100) / 100
    return Math.abs(expected - parsedTotal) > MATH_TOLERANCE_EUR
  }, [parsedLiters, parsedPrice, parsedTotal])

  const dateDiffersFromShift =
    /^\d{4}-\d{2}-\d{2}$/.test(draft.receipt_date) &&
    draft.receipt_date !== currentShiftDate

  // Live duplicate check against both queued pending receipts and saved fuel_receipts
  useEffect(() => {
    if (step !== 'review') return
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.receipt_date) || !(parsedTotal > 0)) {
      return
    }

    let cancelled = false
    const timer = window.setTimeout(() => {
      void (async () => {
        setCheckingDuplicate(true)
        try {
          const freshHash = await computeReceiptDedupHash(
            draft.receipt_date,
            parsedTotal,
            parsedLiters,
          )
          if (cancelled) return

          const pendingMatch = findDuplicateFuelReceipt(
            {
              receipt_date: draft.receipt_date,
              total_amount: parsedTotal,
              dedup_hash: freshHash,
            },
            pendingReceipts,
          )

          if (pendingMatch) {
            setDuplicateAlert({
              source: 'pending',
              reason: pendingMatch.reason,
              stationLabel:
                pendingMatch.match.station_brand ||
                pendingMatch.match.station_name ||
                null,
              amount: asNumber(pendingMatch.match.total_amount),
            })
            return
          }

          const { duplicate } = await checkDuplicate({
            receipt_date: draft.receipt_date,
            total_amount: parsedTotal,
            liters: parsedLiters,
          })
          if (cancelled) return

          if (duplicate) {
            setDuplicateAlert({
              source: 'saved',
              reason: duplicate.reason,
              stationLabel:
                duplicate.match.station_brand ||
                duplicate.match.station_name ||
                null,
              amount: asNumber(duplicate.match.total_amount),
            })
          } else {
            setDuplicateAlert(null)
          }
        } finally {
          if (!cancelled) setCheckingDuplicate(false)
        }
      })()
    }, 250)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [step, draft.receipt_date, parsedTotal, parsedLiters, pendingReceipts, checkDuplicate])

  async function processFile(file: File | null | undefined) {
    if (!file) return
    abortRef.current?.abort()
    revokePreview()
    setErrorMessage(null)
    setDuplicateAlert(null)
    setZoomed(false)
    setStep('scanning')

    const controller = new AbortController()
    abortRef.current = controller

    try {
      const prepared = await prepareReceiptImage(file)
      if (controller.signal.aborted) {
        URL.revokeObjectURL(prepared.previewUrl)
        return
      }
      previewUrlRef.current = prepared.previewUrl
      setPreviewUrl(prepared.previewUrl)

      const token = await getToken()
      if (!token) {
        throw new ReceiptImageError('Δεν βρέθηκε ενεργή συνεδρία. Δοκίμασε ξανά.')
      }

      const response = await fetch('/api/receipt-scan', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          imageBase64: prepared.imageBase64,
          mimeType: prepared.mimeType,
        }),
        signal: controller.signal,
      })

      if (!response.ok) {
        setErrorMessage(mapApiErrorMessage(response.status))
        setStep('error')
        return
      }

      const payload = (await response.json()) as {
        ok?: boolean
        receipt?: ApiReceiptPayload
      }

      if (!payload.ok || !payload.receipt) {
        setErrorMessage(mapApiErrorMessage(500))
        setStep('error')
        return
      }

      const r = payload.receipt
      setConfidence(r.confidence ?? {})
      setDerivedFields(r.derived_fields ?? [])
      setAiNotes(r.notes)
      setTouchedFields(new Set())
      setApplyMode(hasExistingFuel ? 'append' : 'replace')
      setUpdateShiftDate(false)
      setDraft({
        receipt_date: r.receipt_date ?? currentShiftDate,
        receipt_time: r.receipt_time ?? '',
        station_name: r.station_name ?? '',
        station_brand: r.station_brand ?? '',
        station_vat: r.station_vat ?? '',
        fuel_type: r.fuel_type ?? '',
        liters: r.liters != null ? String(r.liters) : '',
        price_per_liter: r.price_per_liter != null ? String(r.price_per_liter) : '',
        total_amount: r.total_amount != null ? String(r.total_amount) : '',
        payment_method: r.payment_method ?? '',
      })
      setStep('review')
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof ReceiptImageError) {
        setErrorMessage(error.message)
      } else {
        setErrorMessage(
          'Αποτυχία σύνδεσης. Έλεγξε το σήμα σου και δοκίμασε ξανά.',
        )
      }
      setStep('error')
    }
  }

  function updateField<K extends keyof ReviewDraft>(key: K, value: ReviewDraft[K]) {
    setTouchedFields((prev) => {
      const next = new Set(prev)
      next.add(key)
      return next
    })
    setDraft((current) => ({ ...current, [key]: value }))
  }

  function isFieldWarned(key: ReceiptFieldKey): boolean {
    if (touchedFields.has(key)) return false
    const score = confidence[key]
    return typeof score === 'number' && score < LOW_CONFIDENCE_THRESHOLD
  }

  const canApply =
    !applying &&
    /^\d{4}-\d{2}-\d{2}$/.test(draft.receipt_date) &&
    ((parsedLiters > 0 && parsedPrice > 0) ||
      (parsedTotal > 0 && parsedLiters > 0) ||
      (parsedTotal > 0 && parsedPrice > 0))

  async function handleConfirm() {
    if (!canApply) return
    setApplying(true)
    try {
      let liters = parsedLiters
      let price = parsedPrice
      let total = parsedTotal

      if (liters > 0 && price > 0 && !(total > 0)) {
        total = Math.round(liters * price * 100) / 100
      } else if (total > 0 && liters > 0 && !(price > 0)) {
        price = Math.round((total / liters) * 1000) / 1000
      } else if (total > 0 && price > 0 && !(liters > 0)) {
        liters = Math.round((total / price) * 1000) / 1000
      }

      // Always recompute dedup_hash from the final reviewed/edited values right before applying.
      const dedupHash = await computeReceiptDedupHash(
        draft.receipt_date,
        total,
        liters,
      )

      const finalReceipt: PendingFuelReceipt = {
        clientId: makeClientReceiptId(),
        receipt_date: draft.receipt_date,
        receipt_time: draft.receipt_time.trim() || null,
        station_name: draft.station_name.trim() || null,
        station_brand: draft.station_brand.trim() || null,
        station_vat: draft.station_vat.replace(/\D+/g, '').slice(0, 9) || null,
        fuel_type: draft.fuel_type.trim() || null,
        liters: Math.round(liters * 1000) / 1000,
        price_per_liter: Math.round(price * 1000) / 1000,
        total_amount: Math.round(total * 100) / 100,
        payment_method: draft.payment_method || null,
        dedup_hash: dedupHash,
      }

      onApply(finalReceipt, {
        mode: hasExistingFuel ? applyMode : 'replace',
        updateShiftDate: dateDiffersFromShift && updateShiftDate,
      })
      handleOpenChange(false)
    } finally {
      setApplying(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex max-h-[min(100dvh-2rem,780px)] flex-col gap-4 overflow-hidden bg-[var(--bg-surface)] p-5 shadow-[var(--shadow)] sm:max-w-lg">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
            <Receipt weight="regular" size={20} className="text-[var(--text-secondary)]" aria-hidden />
            Σάρωση απόδειξης καυσίμων
          </DialogTitle>
          <DialogDescription className="text-xs text-[var(--text-secondary)]">
            {step === 'review'
              ? 'Έλεγξε τα στοιχεία πριν τα εφαρμόσεις στη βάρδια.'
              : 'Βγάλε φωτογραφία ή επίλεξε απόδειξη πρατηρίου για αυτόματη συμπλήρωση.'}
          </DialogDescription>
        </DialogHeader>

        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            void processFile(file)
          }}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/*"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            void processFile(file)
          }}
        />

        {step === 'pick' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4 text-center transition-colors hover:border-[var(--accent-primary)] hover:bg-[var(--bg-surface)]"
              >
                <span className="grid size-11 place-items-center rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]">
                  <Camera weight="regular" size={22} aria-hidden />
                </span>
                <span className="text-sm font-medium text-[var(--text-primary)]">Κάμερα</span>
                <span className="text-[11px] text-[var(--text-secondary)]">Άμεση λήψη απόδειξης</span>
              </button>

              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4 text-center transition-colors hover:border-[var(--accent-primary)] hover:bg-[var(--bg-surface)]"
              >
                <span className="grid size-11 place-items-center rounded-xl bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow)]">
                  <Images weight="regular" size={22} aria-hidden />
                </span>
                <span className="text-sm font-medium text-[var(--text-primary)]">Συλλογή</span>
                <span className="text-[11px] text-[var(--text-secondary)]">Επιλογή φωτογραφίας</span>
              </button>
            </div>

            <div
              onDragOver={(event) => {
                event.preventDefault()
                setIsDragging(true)
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(event) => {
                event.preventDefault()
                setIsDragging(false)
                const file = event.dataTransfer.files?.[0]
                void processFile(file)
              }}
              className={cn(
                'hidden items-center justify-center rounded-2xl border border-dashed px-4 py-6 text-center text-xs transition-colors md:flex',
                isDragging
                  ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                  : 'border-[var(--border-default)] text-[var(--text-muted)]',
              )}
            >
              Ή σύρε εδώ μια φωτογραφία απόδειξης (JPEG, PNG, WebP)
            </div>

            <p className="text-center text-[11px] text-[var(--text-muted)]">
              Η φωτογραφία αναλύεται προσωρινά και δεν αποθηκεύεται.
            </p>
          </div>
        ) : null}

        {step === 'scanning' ? (
          <div className="flex flex-col items-center gap-4 py-4">
            {previewUrl ? (
              <div className="relative h-44 w-36 overflow-hidden rounded-2xl bg-[var(--bg-subtle)] shadow-[var(--shadow)]">
                <img
                  src={previewUrl}
                  alt="Προεπισκόπηση απόδειξης"
                  className="h-full w-full object-cover opacity-80"
                />
              </div>
            ) : null}
            <div className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
              <SpinnerGap size={18} className="animate-spin text-[var(--text-secondary)]" aria-hidden />
              Ανάγνωση απόδειξης...
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Εξαγωγή λίτρων, τιμής, ποσού και πρατηρίου.
            </p>
            <button
              type="button"
              onClick={resetState}
              className="min-h-11 rounded-xl bg-[var(--bg-subtle)] px-4 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Ακύρωση
            </button>
          </div>
        ) : null}

        {step === 'error' ? (
          <div className="space-y-4 py-2">
            <div className="flex items-start gap-3 rounded-2xl bg-[var(--negative-bg)] p-4 text-[var(--negative)]">
              <Warning weight="fill" size={20} className="mt-0.5 shrink-0" aria-hidden />
              <div className="min-w-0 text-sm">{errorMessage}</div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => handleOpenChange(false)}
                className="min-h-11 rounded-xl bg-[var(--bg-subtle)] px-4 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Κλείσιμο
              </button>
              <button
                type="button"
                onClick={resetState}
                className="btn-primary inline-flex min-h-11 items-center gap-1.5 px-4 text-sm font-medium"
              >
                <ArrowCounterClockwise weight="regular" size={16} aria-hidden />
                Νέα προσπάθεια
              </button>
            </div>
          </div>
        ) : null}

        {step === 'review' ? (
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
              {previewUrl ? (
                <div className="overflow-hidden rounded-2xl bg-[var(--bg-subtle)] p-2">
                  <div className="flex items-center justify-between gap-2 px-1 pb-2">
                    <button
                      type="button"
                      onClick={() => setZoomed((z) => !z)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                    >
                      {zoomed ? (
                        <>
                          <MagnifyingGlassMinus size={15} aria-hidden />
                          Σμίκρυνση
                        </>
                      ) : (
                        <>
                          <MagnifyingGlassPlus size={15} aria-hidden />
                          Μεγέθυνση απόδειξης
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={resetState}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                    >
                      <ArrowCounterClockwise size={14} aria-hidden />
                      Νέα λήψη
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setZoomed((z) => !z)}
                    className="block w-full overflow-hidden rounded-xl bg-[var(--bg-surface)]"
                    aria-label={zoomed ? 'Σμίκρυνση φωτογραφίας' : 'Μεγέθυνση φωτογραφίας'}
                  >
                    <img
                      src={previewUrl}
                      alt="Σαρωμένη απόδειξη"
                      className={cn(
                        'w-full object-contain transition-all',
                        zoomed ? 'max-h-[420px]' : 'max-h-28',
                      )}
                    />
                  </button>
                </div>
              ) : null}

              {duplicateAlert ? (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl bg-[var(--warning-bg)] px-3 py-2.5 text-xs text-[var(--warning)]"
                >
                  <Warning weight="fill" size={16} className="mt-0.5 shrink-0" aria-hidden />
                  <div className="min-w-0 leading-relaxed">
                    <div className="font-semibold">Πιθανή διπλή απόδειξη</div>
                    <div>
                      {duplicateAlert.source === 'pending'
                        ? 'Υπάρχει ήδη παρόμοια σαρωμένη απόδειξη σε αυτή τη βάρδια'
                        : 'Βρέθηκε ήδη καταχωρημένη απόδειξη για αυτή την ημερομηνία'}
                      {duplicateAlert.stationLabel ? ` (${duplicateAlert.stationLabel})` : ''} με ποσό{' '}
                      <span className="font-medium tabular-nums">{formatEur(duplicateAlert.amount)} €</span>.
                    </div>
                  </div>
                </div>
              ) : null}

              {liveMathMismatch ? (
                <div
                  role="status"
                  className="flex items-start gap-2.5 rounded-xl bg-[var(--warning-bg)] px-3 py-2.5 text-xs text-[var(--warning)]"
                >
                  <Warning weight="fill" size={16} className="mt-0.5 shrink-0" aria-hidden />
                  <div className="min-w-0 leading-relaxed">
                    Το γινόμενο{' '}
                    <span className="font-medium tabular-nums">
                      {draft.liters} L × {draft.price_per_liter} €/L ={' '}
                      {formatEur(parsedLiters * parsedPrice)} €
                    </span>{' '}
                    διαφέρει από το σύνολο. Έλεγξε τα ποσά.
                  </div>
                </div>
              ) : null}

              {aiNotes ? (
                <div className="rounded-xl bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                  {aiNotes}
                </div>
              ) : null}

              <div className="grid grid-cols-3 gap-2.5">
                <ReviewNumberField
                  label="Σύνολο"
                  suffix="€"
                  value={draft.total_amount}
                  warned={isFieldWarned('total_amount') || liveMathMismatch}
                  derived={derivedFields.includes('total_amount') && !touchedFields.has('total_amount')}
                  onChange={(value) => updateField('total_amount', value)}
                />
                <ReviewNumberField
                  label="Λίτρα"
                  suffix="L"
                  value={draft.liters}
                  warned={isFieldWarned('liters') || liveMathMismatch}
                  derived={derivedFields.includes('liters') && !touchedFields.has('liters')}
                  onChange={(value) => updateField('liters', value)}
                />
                <ReviewNumberField
                  label="Τιμή / L"
                  suffix="€/L"
                  value={draft.price_per_liter}
                  warned={isFieldWarned('price_per_liter') || liveMathMismatch}
                  derived={derivedFields.includes('price_per_liter') && !touchedFields.has('price_per_liter')}
                  onChange={(value) => updateField('price_per_liter', value)}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="grid gap-1">
                  <span className="text-xs text-[var(--text-secondary)]">Ημερομηνία</span>
                  <input
                    type="date"
                    value={draft.receipt_date}
                    onChange={(event) => updateField('receipt_date', event.target.value)}
                    className={cn(
                      'min-h-10 w-full rounded-xl border bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] tabular-nums outline-none',
                      isFieldWarned('receipt_date')
                        ? 'border-[var(--warning)]'
                        : 'border-transparent focus:border-[var(--accent-primary)]',
                    )}
                  />
                </label>
                <label className="grid gap-1">
                  <span className="text-xs text-[var(--text-secondary)]">Ώρα (προαιρετικό)</span>
                  <input
                    type="time"
                    value={draft.receipt_time}
                    onChange={(event) => updateField('receipt_time', event.target.value)}
                    className="min-h-10 w-full rounded-xl border border-transparent bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] tabular-nums outline-none focus:border-[var(--accent-primary)]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="grid gap-1">
                  <span className="text-xs text-[var(--text-secondary)]">Brand πρατηρίου</span>
                  <input
                    type="text"
                    placeholder="π.χ. Shell, EKO, BP"
                    value={draft.station_brand}
                    onChange={(event) => updateField('station_brand', event.target.value)}
                    className={cn(
                      'min-h-10 w-full rounded-xl border bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]',
                      isFieldWarned('station_brand')
                        ? 'border-[var(--warning)]'
                        : 'border-transparent focus:border-[var(--accent-primary)]',
                    )}
                  />
                </label>
                <label className="grid gap-1">
                  <span className="text-xs text-[var(--text-secondary)]">Επωνυμία πρατηρίου</span>
                  <input
                    type="text"
                    placeholder="Προαιρετικό"
                    value={draft.station_name}
                    onChange={(event) => updateField('station_name', event.target.value)}
                    className={cn(
                      'min-h-10 w-full rounded-xl border bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]',
                      isFieldWarned('station_name')
                        ? 'border-[var(--warning)]'
                        : 'border-transparent focus:border-[var(--accent-primary)]',
                    )}
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="grid gap-1">
                  <span className="text-xs text-[var(--text-secondary)]">Είδος καυσίμου</span>
                  <input
                    type="text"
                    placeholder="π.χ. Αμόλυβδη 95"
                    value={draft.fuel_type}
                    onChange={(event) => updateField('fuel_type', event.target.value)}
                    className="min-h-10 w-full rounded-xl border border-transparent bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)]"
                  />
                </label>
                <div className="grid gap-1">
                  <span className="text-xs text-[var(--text-secondary)]">Πληρωμή</span>
                  <div
                    role="group"
                    aria-label="Τρόπος πληρωμής"
                    className="grid min-h-10 grid-cols-2 gap-1 rounded-xl bg-[var(--bg-subtle)] p-1"
                  >
                    {(
                      [
                        ['card', 'Κάρτα'],
                        ['cash', 'Μετρητά'],
                      ] as const
                    ).map(([id, label]) => {
                      const active = draft.payment_method === id
                      return (
                        <button
                          key={id}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            updateField('payment_method', active ? '' : id)
                          }
                          className={cn(
                            'rounded-lg text-xs font-medium transition-colors',
                            active
                              ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          {label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>

              {dateDiffersFromShift ? (
                <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    checked={updateShiftDate}
                    onChange={(event) => setUpdateShiftDate(event.target.checked)}
                    className="size-4 accent-[var(--accent-primary)]"
                  />
                  <span>
                    Ενημέρωση ημερομηνίας βάρδιας σε{' '}
                    <strong className="font-medium tabular-nums">
                      {formatIsoDateLabel(draft.receipt_date)}
                    </strong>
                  </span>
                </label>
              ) : null}

              {hasExistingFuel ? (
                <div className="space-y-1.5 rounded-xl bg-[var(--bg-subtle)] p-2.5">
                  <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                    <GasPump size={14} aria-hidden />
                    Η βάρδια έχει ήδη καύσιμα:
                  </div>
                  <div
                    role="group"
                    aria-label="Τρόπος εφαρμογής καυσίμων"
                    className="grid grid-cols-2 gap-1.5"
                  >
                    {(
                      [
                        ['append', 'Προσθήκη στα υπάρχοντα'],
                        ['replace', 'Αντικατάσταση'],
                      ] as const
                    ).map(([mode, label]) => {
                      const active = applyMode === mode
                      return (
                        <button
                          key={mode}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setApplyMode(mode)}
                          className={cn(
                            'min-h-10 rounded-xl px-2.5 text-xs font-medium transition-colors',
                            active
                              ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          {label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : null}
            </div>

            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--border-default)] pt-3">
              <span className="text-[11px] text-[var(--text-muted)]">
                {checkingDuplicate ? 'Έλεγχος διπλοεγγραφής...' : ''}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenChange(false)}
                  className="min-h-11 rounded-xl bg-[var(--bg-subtle)] px-4 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Ακύρωση
                </button>
                <button
                  type="button"
                  disabled={!canApply}
                  onClick={() => void handleConfirm()}
                  className="btn-primary inline-flex min-h-11 items-center gap-1.5 px-4 text-sm font-medium disabled:opacity-50"
                >
                  <Check weight="bold" size={16} aria-hidden />
                  Εφαρμογή στη Βάρδια
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function ReviewNumberField({
  label,
  suffix,
  value,
  warned,
  derived,
  onChange,
}: {
  label: string
  suffix: string
  value: string
  warned: boolean
  derived: boolean
  onChange: (value: string) => void
}) {
  return (
    <label className="grid gap-1">
      <span className="flex items-center justify-between gap-1 text-xs text-[var(--text-secondary)]">
        <span className="truncate">{label}</span>
        {derived ? (
          <span className="shrink-0 text-[10px] text-[var(--text-muted)]">υπολ.</span>
        ) : null}
      </span>
      <span
        className={cn(
          'flex min-h-10 items-center gap-1 rounded-xl border bg-[var(--bg-subtle)] px-2.5',
          warned
            ? 'border-[var(--warning)]'
            : 'border-transparent focus-within:border-[var(--accent-primary)]',
        )}
      >
        <input
          value={value}
          inputMode="decimal"
          placeholder="0"
          aria-label={label}
          onChange={(event) => onChange(event.target.value.replace(',', '.'))}
          className="w-full min-w-0 bg-transparent py-2 text-right text-sm font-medium text-[var(--text-primary)] tabular-nums outline-none placeholder:text-[var(--text-muted)]"
        />
        <span className="shrink-0 text-[11px] text-[var(--text-muted)]">{suffix}</span>
      </span>
    </label>
  )
}
