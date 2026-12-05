import { useAuth } from '@clerk/clerk-react'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'

export function ClearQueryCacheOnAuthChange() {
  const { isLoaded, userId } = useAuth()
  const queryClient = useQueryClient()
  const previousUserId = useRef<string | null | undefined>(undefined)

  useEffect(() => {
    if (!isLoaded) return
    const next = userId ?? null
    if (previousUserId.current === undefined) {
      previousUserId.current = next
      return
    }
    if (previousUserId.current !== next) {
      queryClient.clear()
      previousUserId.current = next
    }
  }, [isLoaded, userId, queryClient])

  return null
}
