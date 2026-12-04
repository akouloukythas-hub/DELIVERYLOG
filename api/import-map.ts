import type { VercelRequest, VercelResponse } from '@vercel/node'
import { runImportMap } from './lib/runImportMap.js'
import { isClerkSyncHttpError } from './lib/verifyClerkBearer.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store')

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    res.status(405).json({ error: 'Method Not Allowed' })
    return
  }

  try {
    const authorizationHeader =
      req.headers.authorization ?? req.headers.Authorization

    const result = await runImportMap({
      authorizationHeader,
      body: req.body,
      env: process.env,
    })

    res.status(200).json(result)
  } catch (e) {
    if (isClerkSyncHttpError(e)) {
      res.status(e.status).json({ error: e.message })
      return
    }

    console.error('[api/import-map] Unexpected error:', e)
    res.status(500).json({ error: 'Import map failed' })
  }
}
