import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { asNumber } from '../lib/number'
import type { ShiftPreset, WorkEntryRow } from '../lib/types'
import { useDbUserId } from './useDbUserId'
import { useSupabase } from './useSupabase'

const PRESET_COLUMNS =
  'id,user_id,name,start_time,end_time,duration_hours,color,sort_order,created_at'

export const STARTER_PRESETS = [
  { name: 'Πρωινή', start_time: '07:15', end_time: '14:15', sort_order: 0 },
  { name: 'Μεσημεριανή', start_time: '10:15', end_time: '17:15', sort_order: 1 },
  { name: 'Βραδινή', start_time: '13:15', end_time: '20:15', sort_order: 2 },
] as const

export type ShiftPresetInput = {
  name: string
  start_time: string
  end_time: string
  color: string | null
  sort_order?: number
}

type PresetRow = Omit<ShiftPreset, 'duration_hours' | 'sort_order'> & {
  duration_hours: unknown
  sort_order: unknown
}

function mapPreset(row: PresetRow): ShiftPreset {
  return {
    ...row,
    duration_hours: asNumber(row.duration_hours),
    sort_order: asNumber(row.sort_order),
  }
}

export function useShiftPresets() {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  const dbUserId = useDbUserId()
  const userId = dbUserId.data ?? null

  const query = useQuery({
    queryKey: ['shift_presets', userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('shift_presets')
        .select(PRESET_COLUMNS)
        .eq('user_id', userId!)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true })

      if (error) throw new Error(error.message)
      return ((data ?? []) as PresetRow[]).map(mapPreset)
    },
  })

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ['shift_presets', userId] })
  }

  const createMutation = useMutation({
    mutationFn: async (input: ShiftPresetInput) => {
      if (!userId) throw new Error('User not synced yet')
      const { data, error } = await supabase
        .from('shift_presets')
        .insert({
          user_id: userId,
          name: input.name.trim(),
          start_time: input.start_time,
          end_time: input.end_time,
          color: input.color,
          sort_order: input.sort_order ?? 0,
        })
        .select(PRESET_COLUMNS)
        .single()

      if (error) throw new Error(error.message)
      return mapPreset(data as PresetRow)
    },
    onSuccess: invalidate,
  })

  const updateMutation = useMutation({
    mutationFn: async (args: { id: string; patch: ShiftPresetInput }) => {
      if (!userId) throw new Error('User not synced yet')
      const { data, error } = await supabase
        .from('shift_presets')
        .update({
          name: args.patch.name.trim(),
          start_time: args.patch.start_time,
          end_time: args.patch.end_time,
          color: args.patch.color,
        })
        .eq('id', args.id)
        .eq('user_id', userId)
        .select(PRESET_COLUMNS)
        .single()

      if (error) throw new Error(error.message)
      return mapPreset(data as PresetRow)
    },
    onSuccess: invalidate,
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!userId) throw new Error('User not synced yet')
      const { error } = await supabase.from('shift_presets').delete().eq('id', id).eq('user_id', userId)
      if (error) throw new Error(error.message)
      return id
    },
    onSuccess: (deletedId) => {
      queryClient.setQueriesData<WorkEntryRow[]>({ queryKey: ['work_entries'] }, (entries) =>
        entries?.map((entry) => (entry.preset_id === deletedId ? { ...entry, preset_id: null } : entry)),
      )
      invalidate()
      queryClient.invalidateQueries({ queryKey: ['work_entries'] })
    },
  })

  const seedMutation = useMutation({
    mutationFn: async () => {
      if (!userId) throw new Error('User not synced yet')
      const { count, error: countError } = await supabase
        .from('shift_presets')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
      if (countError) throw new Error(countError.message)
      if ((count ?? 0) > 0) return []

      const { data, error } = await supabase
        .from('shift_presets')
        .insert(
          STARTER_PRESETS.map((preset) => ({
            user_id: userId,
            name: preset.name,
            start_time: preset.start_time,
            end_time: preset.end_time,
            sort_order: preset.sort_order,
            color: null,
          })),
        )
        .select(PRESET_COLUMNS)

      if (error) throw new Error(error.message)
      return ((data ?? []) as PresetRow[]).map(mapPreset)
    },
    onSuccess: invalidate,
  })

  return {
    query,
    presets: query.data ?? [],
    isLoading: dbUserId.isPending || (!!userId && query.isPending),
    createMutation,
    updateMutation,
    deleteMutation,
    seedMutation,
  }
}
