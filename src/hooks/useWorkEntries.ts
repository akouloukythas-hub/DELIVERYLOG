import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { formatISO } from 'date-fns'
import { useSupabase } from './useSupabase'
import { useActiveWorkspaceId } from './useActiveWorkspaceId'
import type { WorkEntryRow } from '../lib/types'

export type WorkEntriesFilter = {
  startDate?: Date
  endDate?: Date
  platform?: string
}

function toISODate(d: Date) {
  return formatISO(d, { representation: 'date' })
}

export function useWorkEntries(filter: WorkEntriesFilter = {}) {
  const supabase = useSupabase()
  const qc = useQueryClient()
  const { workspaceId } = useActiveWorkspaceId()

  const start = filter.startDate ? toISODate(filter.startDate) : null
  const end = filter.endDate ? toISODate(filter.endDate) : null
  const platform = filter.platform ?? null

  const listQuery = useQuery({
    queryKey: ['work_entries', { workspaceId, start, end, platform }],
    enabled: !!workspaceId,
    queryFn: async () => {
      let q = supabase
        .from('work_entries')
        .select('*')
        .eq('workspace_id', workspaceId!)
        .order('date', { ascending: false })

      if (start) q = q.gte('date', start)
      if (end) q = q.lte('date', end)
      if (platform) q = q.eq('platform', platform)

      const { data, error } = await q
      if (error) throw new Error(error.message)
      return (data ?? []) as WorkEntryRow[]
    },
  })

  const createMutation = useMutation({
    mutationFn: async (entry: Omit<WorkEntryRow, 'id' | 'created_at' | 'updated_at'>) => {
      const { data, error } = await supabase
        .from('work_entries')
        .insert(entry)
        .select('*')
        .single<WorkEntryRow>()
      if (error) throw new Error(error.message)
      return data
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
        .select('*')
        .single<WorkEntryRow>()
      if (error) throw new Error(error.message)
      return data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['work_entries'] })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('work_entries').delete().eq('id', id)
      if (error) throw new Error(error.message)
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

