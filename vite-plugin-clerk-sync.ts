import type { Plugin } from 'vite'
import { runClerkSync } from './api/lib/runClerkSync.js'
import { runImportMap } from './api/lib/runImportMap.js'
import { runReceiptScan } from './api/lib/runReceiptScan.js'
import {
  ClerkSyncHttpError,
  isClerkSyncHttpError,
} from './api/lib/verifyClerkBearer.js'

const MAX_DEV_BODY_BYTES = 1024 * 1024
const MAX_RECEIPT_DEV_BODY_BYTES = 3 * 1024 * 1024

function contentLength(header: string | string[] | undefined): number | null {
  const raw = Array.isArray(header) ? header[0] : header
  if (raw == null || raw === '') return null
  const value = Number(raw)
  return Number.isFinite(value) ? value : null
}

function readJsonBody(
  req: {
    on: (event: string, cb: (...args: unknown[]) => void) => void
    destroy?: () => void
  },
  maxBytes: number,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    let settled = false

    const fail = (error: unknown) => {
      if (settled) return
      settled = true
      req.destroy?.()
      reject(error)
    }

    req.on('data', (chunk) => {
      if (settled) return
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))
      size += buf.length
      if (size > maxBytes) {
        fail(new ClerkSyncHttpError(413, 'Payload Too Large'))
        return
      }
      chunks.push(buf)
    })
    req.on('end', () => {
      if (settled) return
      settled = true
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (!raw) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(raw))
      } catch (error) {
        console.error('[clerk-sync-dev] Invalid JSON body:', error)
        reject(new ClerkSyncHttpError(400, 'Invalid request body'))
      }
    })
    req.on('error', (error) => fail(error))
  })
}

/**
 * Serves POST /api/clerk-sync, POST /api/import-map, and POST /api/receipt-scan during
 * `vite` / `npm run dev` so local development matches Vercel's /api/* serverless routes.
 */
export function clerkSyncDevPlugin(
  env: Record<string, string | undefined>,
): Plugin {
  return {
    name: 'clerk-sync-dev',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0]

        if (
          path !== '/api/clerk-sync' &&
          path !== '/api/import-map' &&
          path !== '/api/receipt-scan'
        ) {
          next()
          return
        }

        if (req.method !== 'POST') {
          res.statusCode = 405
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: 'Method Not Allowed' }))
          return
        }

        const maxBytes =
          path === '/api/receipt-scan'
            ? MAX_RECEIPT_DEV_BODY_BYTES
            : MAX_DEV_BODY_BYTES

        const advertisedLength = contentLength(req.headers['content-length'])
        if (advertisedLength != null && advertisedLength > maxBytes) {
          res.statusCode = 413
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: 'Payload Too Large' }))
          return
        }

        void (async () => {
          try {
            if (path === '/api/clerk-sync') {
              const result = await runClerkSync({
                authorizationHeader: req.headers.authorization,
                env,
              })
              res.statusCode = 200
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify(result))
              return
            }

            const body = await readJsonBody(req, maxBytes)
            const result =
              path === '/api/receipt-scan'
                ? await runReceiptScan({
                    authorizationHeader: req.headers.authorization,
                    body,
                    env,
                  })
                : await runImportMap({
                    authorizationHeader: req.headers.authorization,
                    body,
                    env,
                  })
            res.statusCode = 200
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify(result))
          } catch (e) {
            if (isClerkSyncHttpError(e)) {
              res.statusCode = e.status
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ error: e.message }))
              return
            }
            console.error('[clerk-sync-dev] Unexpected error:', e)
            res.statusCode = 500
            res.setHeader('Content-Type', 'application/json')
            const error =
              path === '/api/clerk-sync'
                ? 'Sync failed'
                : path === '/api/receipt-scan'
                  ? 'Receipt scan failed'
                  : 'Import map failed'
            res.end(JSON.stringify({ error }))
          }
        })()
      })
    },
  }
}
