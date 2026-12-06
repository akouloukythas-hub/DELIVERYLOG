import { useAuth } from '@clerk/clerk-react'
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'
import { toast } from 'sonner'

const SYNC_TOAST_ID = 'account-sync'

// Module-level: survives StrictMode remount (refs reset) so we don't double-fire sync.
const autoSyncedUserIds = new Set<string>()
let inFlightSync: Promise<void> | null = null

function showSyncError(message: string, onRetry: () => void) {
  toast.error('Ο λογαριασμός δεν συνδέθηκε', {
    id: SYNC_TOAST_ID,
    description: `${message}. Το sync δημιουργεί user/workspace στο Supabase. Χρειάζεται τοπικό /api/clerk-sync και server secrets στο .env.local.`,
    duration: Infinity,
    closeButton: true,
    style: {
      background: 'var(--negative-bg)',
      color: 'var(--negative)',
      border: '1px solid var(--negative)',
    },
    action: {
      label: 'Δοκίμασε ξανά',
      onClick: () => onRetry(),
    },
  })
}

export function FirstLoginSync() {
  const { getToken, isLoaded, isSignedIn, userId } = useAuth()
  const queryClient = useQueryClient()
  const runSyncRef = useRef<() => Promise<void>>(async () => {})

  const runSync = useCallback(async () => {
    const retry = () => {
      void runSyncRef.current()
    }
    if (inFlightSync) {
      try {
        await inFlightSync
        toast.dismiss(SYNC_TOAST_ID)
      } catch (e) {
        showSyncError(e instanceof Error ? e.message : 'Sync failed', retry)
      }
      return
    }

    inFlightSync = (async () => {
      try {
        // Use the default Clerk session JWT (not the Supabase template) so
        // /api/clerk-sync can verify sub / orgId with @clerk/backend.
        const token = await getToken()
        if (!token) throw new Error('Missing session token')

        const resp = await fetch('/api/clerk-sync', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        })

        if (!resp.ok) {
          const body = (await resp.json().catch(() => null)) as
            | { error?: string }
            | null
          throw new Error(body?.error ?? `Sync failed (${resp.status})`)
        }

        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['db_user_id'] }),
          queryClient.invalidateQueries({ queryKey: ['workspaces'] }),
          queryClient.invalidateQueries({ queryKey: ['work_entries'] }),
        ])
      } finally {
        inFlightSync = null
      }
    })()

    try {
      await inFlightSync
      toast.dismiss(SYNC_TOAST_ID)
    } catch (e) {
      showSyncError(e instanceof Error ? e.message : 'Sync failed', retry)
    }
  }, [getToken, queryClient])

  useEffect(() => {
    runSyncRef.current = runSync
  }, [runSync])

  useEffect(() => {
    if (!isLoaded || !isSignedIn || !userId) return
    if (autoSyncedUserIds.has(userId)) return
    autoSyncedUserIds.add(userId)
    void runSync()
  }, [isLoaded, isSignedIn, userId, runSync])

  return null
}
