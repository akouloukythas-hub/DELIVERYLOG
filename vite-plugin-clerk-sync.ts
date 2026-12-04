import type { Plugin } from 'vite'
import { ClerkSyncHttpError, runClerkSync } from './api/lib/runClerkSync'

/**
 * Serves POST /api/clerk-sync during `vite` / `npm run dev`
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
        if (path !== '/api/clerk-sync') {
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
            const result = await runClerkSync({
              authorizationHeader: req.headers.authorization,
              env,
            })
            res.statusCode = 200
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify(result))
          } catch (e) {
            const status = e instanceof ClerkSyncHttpError ? e.status : 500
            const message =
              e instanceof Error ? e.message : 'Sync failed'
            res.statusCode = status
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: message }))
          }
        })()
      })
    },
  }
}
