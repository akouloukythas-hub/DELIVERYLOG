import type { VercelRequest, VercelResponse } from '@vercel/node'
import { ClerkSyncHttpError, runClerkSync } from './lib/runClerkSync'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed' })
    return
  }

  try {
    const result = await runClerkSync({
      authorizationHeader: req.headers.authorization,
      env: process.env,
    })
    res.status(200).json(result)
  } catch (e) {
    if (e instanceof ClerkSyncHttpError) {
      res.status(e.status).json({ error: e.message })
      return
    }
    const message = e instanceof Error ? e.message : 'Sync failed'
    res.status(500).json({ error: message })
  }
}
