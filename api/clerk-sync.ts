import type { VercelRequest, VercelResponse } from '@vercel/node'
import { ClerkSyncHttpError, runClerkSync } from './lib/runClerkSync.js'

function isClerkSyncHttpError(e: unknown): e is ClerkSyncHttpError {
  return (
    e instanceof ClerkSyncHttpError ||
    (typeof e === 'object' &&
      e !== null &&
      (e as { name?: string }).name === 'ClerkSyncHttpError' &&
      typeof (e as { status?: unknown }).status === 'number' &&
      typeof (e as { message?: unknown }).message === 'string')
  )
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed' })
    return
  }

  try {
    const authorizationHeader =
      req.headers.authorization ?? req.headers.Authorization

    const result = await runClerkSync({
      authorizationHeader,
      env: process.env,
    })
    res.status(200).json(result)
  } catch (e) {
    if (isClerkSyncHttpError(e)) {
      res.status(e.status).json({ error: e.message })
      return
    }
    // Clerk TokenVerificationError (and similar) should not surface as opaque 500s.
    const message = e instanceof Error ? e.message : 'Sync failed'
    const looksLikeAuthFailure =
      /token|jwt|unauthorized|unauthenticated|bearer|session/i.test(message)
    res.status(looksLikeAuthFailure ? 401 : 500).json({ error: message })
  }
}
