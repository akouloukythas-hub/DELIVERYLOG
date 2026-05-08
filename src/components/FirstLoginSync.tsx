import { useAuth } from '@clerk/clerk-react'
import { useEffect, useRef, useState } from 'react'

export function FirstLoginSync() {
  const { getToken, isLoaded, isSignedIn } = useAuth()
  const startedRef = useRef(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return
    if (startedRef.current) return
    startedRef.current = true

    ;(async () => {
      try {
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
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Sync failed')
      }
    })()
  }, [getToken, isLoaded, isSignedIn])

  if (!error) return null

  return (
    <div className="mb-4 rounded-xl bg-[var(--card)] p-4 text-sm text-[var(--muted)] ring-1 ring-[var(--border)]">
      <div className="font-medium text-[var(--fg)]">Account sync failed</div>
      <div className="mt-1">{error}</div>
    </div>
  )
}

