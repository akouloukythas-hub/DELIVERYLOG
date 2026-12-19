import type { VercelRequest, VercelResponse } from '@vercel/node'
import { runReceiptScan } from './lib/runReceiptScan.js'
import { isClerkSyncHttpError } from './lib/verifyClerkBearer.js'

const PUBLIC_500_MESSAGES = new Set([
  'Server misconfigured',
  'Receipt scan failed',
])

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

    const result = await runReceiptScan({
      authorizationHeader,
      body: req.body,
      env: process.env,
    })

    res.status(200).json(result)
  } catch (e) {
    if (isClerkSyncHttpError(e)) {
      const publicMessage =
        e.status === 500 && !PUBLIC_500_MESSAGES.has(e.message)
          ? 'Receipt scan failed'
          : e.message
      if (publicMessage !== e.message) {
        console.error('[api/receipt-scan] Hidden server error:', e)
      }
      res.status(e.status).json({ error: publicMessage })
      return
    }

    console.error('[api/receipt-scan] Unexpected error:', e)
    res.status(500).json({ error: 'Receipt scan failed' })
  }
}
