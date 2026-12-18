import { useAuth } from '@clerk/clerk-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useActiveWorkspaceId } from './useActiveWorkspaceId'
import { useSupabase } from './useSupabase'
import { asNumber } from '../lib/number'

export type WorkspaceSettings = {
  workspace_id: string
  default_hourly_rate: number
  holiday_hourly_rate: number
  default_fuel_allowance: number
  default_platform: string | null
  updated_at: string
}

type RawWorkspaceSettings = Omit<
  WorkspaceSettings,
  'default_hourly_rate' | 'holiday_hourly_rate' | 'default_fuel_allowance'
> & {
  default_hourly_rate: unknown
  holiday_hourly_rate: unknown
  default_fuel_allowance: unknown
}

function mapWorkspaceSettings(row: RawWorkspaceSettings): WorkspaceSettings {
  return {
    ...row,
    default_hourly_rate: asNumber(row.default_hourly_rate),
    holiday_hourly_rate: asNumber(row.holiday_hourly_rate),
    default_fuel_allowance: asNumber(row.default_fuel_allowance),
  }
}

export type WorkspaceSettingsInput = {
  default_hourly_rate: number
  holiday_hourly_rate: number
  default_fuel_allowance: number
  default_platform: string | null
}

export function useWorkspaceSettings() {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  const { userId } = useAuth()
  const { workspaceId } = useActiveWorkspaceId()

  const query = useQuery({
    queryKey: ['workspace_settings', userId ?? null, workspaceId],
    enabled: !!workspaceId && !!userId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('workspace_settings')
        .select(
          'workspace_id,default_hourly_rate,holiday_hourly_rate,default_fuel_allowance,default_platform,updated_at',
        )
        .eq('workspace_id', workspaceId!)
        .maybeSingle()

      if (error) throw new Error(error.message)
      return data ? mapWorkspaceSettings(data as RawWorkspaceSettings) : null
    },
  })

  const saveMutation = useMutation({
    mutationFn: async (input: WorkspaceSettingsInput) => {
      if (!workspaceId) throw new Error('Workspace not ready')
      const { data, error } = await supabase
        .from('workspace_settings')
        .upsert(
          {
            workspace_id: workspaceId,
            default_hourly_rate: input.default_hourly_rate,
            holiday_hourly_rate: input.holiday_hourly_rate,
            default_fuel_allowance: input.default_fuel_allowance,
            default_platform: input.default_platform,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'workspace_id' },
        )
        .select(
          'workspace_id,default_hourly_rate,holiday_hourly_rate,default_fuel_allowance,default_platform,updated_at',
        )
        .single()

      if (error) throw new Error(error.message)
      return mapWorkspaceSettings(data as RawWorkspaceSettings)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['workspace_settings', userId ?? null, workspaceId],
      })
    },
  })

  return { workspaceId, query, saveMutation }
}
