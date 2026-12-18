import { useAuth } from '@clerk/clerk-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSupabase } from './useSupabase'
import { useActiveWorkspaceId } from './useActiveWorkspaceId'
import { asNumber } from '../lib/number'
import type { WorkEntryRow } from '../lib/types'

export type WorkEntriesFilter = {
  startDate?: string
  endDate?: string
  platform?: string
  list?: boolean
}

const PAGE_SIZE = 1000
const MAX_ROWS = 20000
const WORK_ENTRY_COLUMNS =
  'id,workspace_id,user_id,date,platform,daily_wage,tips,hours,km,liters_per_100km,orders,fuel_liters,fuel_price_per_liter,service_cost,fixed_cost,preset_id,start_time,end_time,created_at,updated_at'

type CodedError = Error & { code?: string }

function toCodedError(error: { message: string; code?: string }): CodedError {
  const err: CodedError = new Error(error.message)
  if (error.code) err.code = error.code
  return err
}

type RawWorkEntryRow = Omit<
  WorkEntryRow,
  | 'daily_wage'
  | 'tips'
  | 'hours'
  | 'km'
  | 'liters_per_100km'
  | 'orders'
  | 'fuel_liters'
  | 'fuel_price_per_liter'
  | 'service_cost'
  | 'fixed_cost'
> & {
  daily_wage: unknown
  tips: unknown
  hours: unknown
  km: unknown
  liters_per_100km: unknown
  orders: unknown
  fuel_liters: unknown
  fuel_price_per_liter: unknown
  service_cost: unknown
  fixed_cost: unknown
}

function mapWorkEntry(row: RawWorkEntryRow): WorkEntryRow {
  return {
    ...row,
    daily_wage: asNumber(row.daily_wage),
    tips: asNumber(row.tips),
    hours: asNumber(row.hours),
    km: asNumber(row.km),
    liters_per_100km: asNumber(row.liters_per_100km),
    orders: asNumber(row.orders),
    fuel_liters: asNumber(row.fuel_liters),
    fuel_price_per_liter: asNumber(row.fuel_price_per_liter),
    service_cost: asNumber(row.service_cost),
    fixed_cost: asNumber(row.fixed_cost),
  }
}

export function useWorkEntries(filter: WorkEntriesFilter = {}) {
  const supabase = useSupabase()
  const qc = useQueryClient()
  const { userId } = useAuth()
  const { workspaceId } = useActiveWorkspaceId()

  const start = filter.startDate || null
  const end = filter.endDate || null
  const platform = filter.platform ?? null

  const listQuery = useQuery({
    queryKey: ['work_entries', userId ?? null, { workspaceId, start, end, platform }],
    enabled: filter.list !== false && !!workspaceId && !!userId,
    queryFn: async () => {
      const rows: WorkEntryRow[] = []
      const seen = new Set<string>()
      let from = 0

      for (;;) {
        let q = supabase
          .from('work_entries')
          .select(WORK_ENTRY_COLUMNS)
          .eq('workspace_id', workspaceId!)

        if (start) q = q.gte('date', start)
        if (end) q = q.lte('date', end)
        if (platform) q = q.eq('platform', platform)

        const { data, error } = await q
          .order('date', { ascending: false })
          .order('id', { ascending: false })
          .range(from, from + PAGE_SIZE - 1)

        if (error) throw new Error(error.message)
        const page = ((data ?? []) as RawWorkEntryRow[]).map(mapWorkEntry)
        const fresh = page.filter((row) => !seen.has(row.id))
        if (fresh.length === 0) break
        for (const row of fresh) seen.add(row.id)
        rows.push(...fresh)
        if (page.length < PAGE_SIZE || rows.length >= MAX_ROWS) break
        from += PAGE_SIZE
      }

      return rows
    },
  })

  const createMutation = useMutation({
    mutationFn: async (entry: Omit<WorkEntryRow, 'id' | 'created_at' | 'updated_at'>) => {
      const { data, error } = await supabase
        .from('work_entries')
        .insert(entry)
        .select(WORK_ENTRY_COLUMNS)
        .single<RawWorkEntryRow>()
      if (error) throw toCodedError(error)
      return mapWorkEntry(data)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['work_entries'] })
    },
  })

  const updateMutation = useMutation({
    mutationFn: async (args: { id: string; patch: Partial<WorkEntryRow> }) => {
      const { data, error } = await supabase
        .from('work_entries')
        .update(args.patch)
        .eq('id', args.id)
        .select(WORK_ENTRY_COLUMNS)
        .single<RawWorkEntryRow>()
      if (error) throw toCodedError(error)
      return mapWorkEntry(data)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['work_entries'] })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('work_entries').delete().eq('id', id)
      if (error) throw toCodedError(error)
      return id
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['work_entries'] })
    },
  })

  return {
    workspaceId,
    listQuery,
    createMutation,
    updateMutation,
    deleteMutation,
  }
}

