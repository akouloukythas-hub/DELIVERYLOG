import { useCallback } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { asNumber } from '../lib/number'
import {
  computeReceiptDedupHash,
  findDuplicateFuelReceipt,
  type DuplicateMatch,
} from '../lib/receiptDedup'
import type { FuelReceiptRow, PendingFuelReceipt } from '../lib/types'
import { useActiveWorkspaceId } from './useActiveWorkspaceId'
import { useDbUserId } from './useDbUserId'
import { useSupabase } from './useSupabase'

const FUEL_RECEIPT_COLUMNS =
  'id,workspace_id,user_id,work_entry_id,receipt_date,receipt_time,station_name,station_brand,station_vat,fuel_type,liters,price_per_liter,total_amount,payment_method,dedup_hash,created_at,updated_at'

type RawFuelReceiptRow = Omit<
  FuelReceiptRow,
  'liters' | 'price_per_liter' | 'total_amount'
> & {
  liters: unknown
  price_per_liter: unknown
  total_amount: unknown
}

function mapFuelReceipt(row: RawFuelReceiptRow): FuelReceiptRow {
  return {
    ...row,
    liters: asNumber(row.liters),
    price_per_liter: asNumber(row.price_per_liter),
    total_amount: asNumber(row.total_amount),
  }
}

export type FuelReceiptInsertPayload = {
  workspace_id: string
  user_id: string
  work_entry_id: string | null
  receipt_date: string
  receipt_time: string | null
  station_name: string | null
  station_brand: string | null
  station_vat: string | null
  fuel_type: string | null
  liters: number
  price_per_liter: number
  total_amount: number
  payment_method: 'card' | 'cash' | null
  dedup_hash: string | null
}

function toDbReceiptTime(raw: string | null): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (/^\d{2}:\d{2}$/.test(trimmed)) return `${trimmed}:00`
  if (/^\d{2}:\d{2}:\d{2}$/.test(trimmed)) return trimmed
  return null
}

export function useFuelReceipts() {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  const { workspaceId } = useActiveWorkspaceId()
  const dbUserId = useDbUserId()

  const checkDuplicate = useCallback(
    async (candidate: {
      receipt_date: string
      total_amount: number
      liters: number
    }): Promise<{
      dedupHash: string | null
      duplicate: DuplicateMatch<FuelReceiptRow> | null
    }> => {
      const dedupHash = await computeReceiptDedupHash(
        candidate.receipt_date,
        candidate.total_amount,
        candidate.liters,
      )

      const userId = dbUserId.data
      if (!workspaceId || !userId || !/^\d{4}-\d{2}-\d{2}$/.test(candidate.receipt_date)) {
        return { dedupHash, duplicate: null }
      }

      try {
        const filters = [`receipt_date.eq.${candidate.receipt_date}`]
        if (dedupHash && /^[0-9a-f]{64}$/.test(dedupHash)) {
          filters.push(`dedup_hash.eq.${dedupHash}`)
        }

        const { data, error } = await supabase
          .from('fuel_receipts')
          .select(FUEL_RECEIPT_COLUMNS)
          .eq('workspace_id', workspaceId)
          .eq('user_id', userId)
          .or(filters.join(','))
          .limit(50)

        if (error) {
          console.warn('[useFuelReceipts] Duplicate check skipped:', error.code ?? error.message)
          return { dedupHash, duplicate: null }
        }

        const existing = ((data ?? []) as RawFuelReceiptRow[]).map(mapFuelReceipt)
        const duplicate = findDuplicateFuelReceipt(
          {
            receipt_date: candidate.receipt_date,
            total_amount: candidate.total_amount,
            dedup_hash: dedupHash,
          },
          existing,
        )

        return { dedupHash, duplicate }
      } catch (error) {
        console.warn('[useFuelReceipts] Duplicate check failed:', error)
        return { dedupHash, duplicate: null }
      }
    },
    [dbUserId.data, supabase, workspaceId],
  )

  const insertManyMutation = useMutation({
    mutationFn: async (args: {
      workspaceId: string
      userId: string
      workEntryId: string
      receipts: readonly PendingFuelReceipt[]
    }): Promise<FuelReceiptRow[]> => {
      if (args.receipts.length === 0) return []

      // Recompute dedup_hash from the final reviewed/edited values right before saving.
      const rows: FuelReceiptInsertPayload[] = await Promise.all(
        args.receipts.map(async (receipt) => {
          const freshHash = await computeReceiptDedupHash(
            receipt.receipt_date,
            receipt.total_amount,
            receipt.liters,
          )
          return {
            workspace_id: args.workspaceId,
            user_id: args.userId,
            work_entry_id: args.workEntryId,
            receipt_date: receipt.receipt_date,
            receipt_time: toDbReceiptTime(receipt.receipt_time),
            station_name: receipt.station_name?.trim() || null,
            station_brand: receipt.station_brand?.trim() || null,
            station_vat: receipt.station_vat?.trim() || null,
            fuel_type: receipt.fuel_type?.trim() || null,
            liters: asNumber(receipt.liters),
            price_per_liter: asNumber(receipt.price_per_liter),
            total_amount: asNumber(receipt.total_amount),
            payment_method: receipt.payment_method,
            dedup_hash: freshHash,
          }
        }),
      )

      const { data, error } = await supabase
        .from('fuel_receipts')
        .insert(rows)
        .select(FUEL_RECEIPT_COLUMNS)

      if (error) {
        throw new Error(error.message)
      }

      return ((data ?? []) as RawFuelReceiptRow[]).map(mapFuelReceipt)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['fuel_receipts'] })
    },
  })

  return {
    checkDuplicate,
    insertManyMutation,
  }
}
