import type { Plugin } from 'vite'
import { runClerkSync } from './api/lib/runClerkSync.js'
import { runImportMap } from './api/lib/runImportMap.js'
import {
  ClerkSyncHttpError,
  isClerkSyncHttpError,
} from './api/lib/verifyClerkBearer.js'

function readJsonBody(req: {
  on: (event: string, cb: (...args: unknown[]) => void) => void
}): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)))
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (!raw) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(raw))
      } catch {
        reject(new Error('Invalid JSON body'))
      }
    })
    req.on('error', reject)
  })
}

/**
 * Serves POST /api/clerk-sync and POST /api/import-map during `vite` / `npm run dev`
 * so local development matches Vercel's /api/* serverless routes.
 */
export function clerkSyncDevPlugin(
  env: Record<string, string | undefined>,
): Plugin {
  return {
    name: 'clerk-sync-dev',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0]

        if (path !== '/api/clerk-sync' && path !== '/api/import-map') {
          next()
          return
        }

        if (req.method !== 'POST') {
          res.statusCode = 405
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: 'Method Not Allowed' }))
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

            const body = await readJsonBody(req)
            const result = await runImportMap({
              authorizationHeader: req.headers.authorization,
              body,
              env,
            })
            res.statusCode = 200
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify(result))
          } catch (e) {
            const status = isClerkSyncHttpError(e)
              ? e.status
              : e instanceof ClerkSyncHttpError
                ? e.status
                : 500
            const message =
              e instanceof Error ? e.message : 'Request failed'
            res.statusCode = status
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: message }))
          }
        })()
      })
    },
  }
}
