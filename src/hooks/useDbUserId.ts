import { useQuery } from '@tanstack/react-query'
import { useUser } from '@clerk/clerk-react'
import { useSupabase } from './useSupabase'

export function useDbUserId() {
  const supabase = useSupabase()
  const { user, isLoaded } = useUser()

  return useQuery({
    queryKey: ['db_user_id', user?.id ?? null],
    enabled: isLoaded && !!user?.id,
    queryFn: async () => {
      // maybeSingle: first-login races FirstLoginSync; 0 rows is "not ready", not an error.
      const { data, error } = await supabase
        .from('users')
        .select('id')
        .maybeSingle()

      if (error) throw new Error(error.message)
      return (data?.id as string | undefined) ?? null
    },
  })
}

