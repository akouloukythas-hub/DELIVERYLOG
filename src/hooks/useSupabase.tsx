import { useAuth } from '@clerk/clerk-react'
import { useMemo } from 'react'
import { getClerkSupabaseToken } from '../lib/clerkToken'
import { createAuthedSupabaseClient } from '../lib/supabase'

export function useSupabase() {
  const { getToken } = useAuth()

  return useMemo(
    () =>
      createAuthedSupabaseClient(() => getClerkSupabaseToken(getToken)),
    [getToken],
  )
}
