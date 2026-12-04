import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { clerkSyncDevPlugin } from './vite-plugin-clerk-sync'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Empty prefix loads VITE_* and server secrets (CLERK_*, SUPABASE_*) from .env*
  const env = loadEnv(mode, process.cwd(), '')

  return {
    plugins: [react(), tailwindcss(), clerkSyncDevPlugin(env)],
    server: {
      port: 5173,
      strictPort: true,
    },
  }
})
