import { useQuery } from '@tanstack/react-query'
import { useUser } from '@clerk/clerk-react'
import { useSupabase } from './useSupabase'

export function useDbUserId() {
  const supabase = useSupabase()
  const { user, isLoaded } = useUser()

  return useQuery({
    queryKey: ['db_user_id'],
    enabled: isLoaded && !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('users')
        .select('id')
        .single()

      if (error) throw new Error(error.message)
      return data.id as string
    },
  })
}

