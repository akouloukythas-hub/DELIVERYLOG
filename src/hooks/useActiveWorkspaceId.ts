import { useAuth } from '@clerk/clerk-react'
import { useQuery } from '@tanstack/react-query'
import { useWorkspace } from './useWorkspace'
import { useSupabase } from './useSupabase'
import type { WorkspaceRow } from '../lib/types'

export function useActiveWorkspaceId() {
  const supabase = useSupabase()
  const workspace = useWorkspace()
  const { userId } = useAuth()

  const workspacesQuery = useQuery({
    queryKey: ['workspaces', userId ?? null],
    enabled: !!workspace && !!userId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('workspaces')
        .select('id,type,clerk_org_id')
        .returns<WorkspaceRow[]>()

      if (error) throw new Error(error.message)
      return data ?? []
    },
  })

  const active = (() => {
    const list = workspacesQuery.data ?? []
    if (!workspace) return null

    if (workspace.mode === 'org') {
      return (
        list.find((w) => w.clerk_org_id === workspace.clerkOrgId)?.id ?? null
      )
    }

    return list.find((w) => w.type === 'personal')?.id ?? null
  })()

  return {
    workspaceId: active,
    ...workspacesQuery,
  }
}

