import { useContext } from 'react'
import { SupabaseContext } from '../components/supabase-context'

export function useSupabase() {
  const client = useContext(SupabaseContext)
  if (!client) {
    throw new Error('useSupabase must be used within SupabaseProvider')
  }
  return client
}
