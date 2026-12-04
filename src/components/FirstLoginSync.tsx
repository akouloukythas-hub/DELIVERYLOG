import { useAuth } from '@clerk/clerk-react'
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useState } from 'react'

// Module-level: survives StrictMode remount (refs reset) so we don't double-fire sync.
const autoSyncedUserIds = new Set<string>()
let inFlightSync: Promise<void> | null = null

export function FirstLoginSync() {
  const { getToken, isLoaded, isSignedIn, userId } = useAuth()
  const queryClient = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const [isSyncing, setIsSyncing] = useState(false)

  const runSync = useCallback(async () => {
    if (inFlightSync) {
      setIsSyncing(true)
      try {
        await inFlightSync
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Sync failed')
      } finally {
        setIsSyncing(false)
      }
      return
    }

    setIsSyncing(true)
    setError(null)
    inFlightSync = (async () => {
      try {
        // Use the default Clerk session JWT (not the Supabase template) so
        // /api/clerk-sync can verify sub / org_id with @clerk/backend.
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
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sync failed')
    } finally {
      setIsSyncing(false)
    }
  }, [getToken, queryClient])

  useEffect(() => {
    if (!isLoaded || !isSignedIn || !userId) return
    if (autoSyncedUserIds.has(userId)) return
    autoSyncedUserIds.add(userId)
    void runSync()
  }, [isLoaded, isSignedIn, userId, runSync])

  if (!error) return null

  return (
    <div className="mb-4 rounded-xl bg-[var(--card)] p-4 text-sm text-[var(--muted)] ring-1 ring-[var(--border)]">
      <div className="font-medium text-[var(--fg)]">Account sync failed</div>
      <div className="mt-1">{error}</div>
      <p className="mt-2 text-xs text-[var(--muted2)]">
        Το sync δημιουργεί user/workspace στο Supabase. Χρειάζεται τοπικό{' '}
        <code className="text-[var(--fg)]">/api/clerk-sync</code> και server
        secrets στο <code className="text-[var(--fg)]">.env.local</code>.
      </p>
      <button
        type="button"
        disabled={isSyncing}
        onClick={() => void runSync()}
        className="mt-3 rounded-lg bg-white/5 px-3 py-1.5 text-sm text-[var(--fg)] ring-1 ring-[var(--border)] hover:bg-white/10 disabled:opacity-50"
      >
        {isSyncing ? 'Retrying…' : 'Retry sync'}
      </button>
    </div>
  )
}
