import { useAuth } from '@clerk/clerk-react'
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { getClerkSupabaseToken } from '../lib/clerkToken'

export function FirstLoginSync() {
  const { getToken, isLoaded, isSignedIn } = useAuth()
  const queryClient = useQueryClient()
  const startedRef = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [isSyncing, setIsSyncing] = useState(false)

  const runSync = useCallback(async () => {
    setIsSyncing(true)
    setError(null)
    try {
      const token = await getClerkSupabaseToken(getToken)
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
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sync failed')
    } finally {
      setIsSyncing(false)
    }
  }, [getToken, queryClient])

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return
    if (startedRef.current) return
    startedRef.current = true
    void runSync()
  }, [isLoaded, isSignedIn, runSync])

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
