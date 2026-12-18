import { useAuth } from '@clerk/clerk-react'
import { useMemo, type ReactNode } from 'react'
import { getClerkSupabaseToken } from '../lib/clerkToken'
import { createAuthedSupabaseClient } from '../lib/supabase'
import { SupabaseContext } from './supabase-context'

export function SupabaseProvider({ children }: { children: ReactNode }) {
  const { getToken } = useAuth()

  const client = useMemo(
    () => createAuthedSupabaseClient(() => getClerkSupabaseToken(getToken)),
    [getToken],
  )

  return <SupabaseContext.Provider value={client}>{children}</SupabaseContext.Provider>
}
