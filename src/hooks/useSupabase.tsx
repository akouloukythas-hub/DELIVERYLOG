import { useAuth } from '@clerk/clerk-react'
import { useMemo } from 'react'
import { createAuthedSupabaseClient } from '../lib/supabase'

export function useSupabase() {
  const { getToken } = useAuth()

  return useMemo(() => createAuthedSupabaseClient(getToken), [getToken])
}

