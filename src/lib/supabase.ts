import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { env } from './env'

type GetToken = () => Promise<string | null>

export function createAuthedSupabaseClient(getToken: GetToken): SupabaseClient {
  return createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: async (input, init) => {
        const token = await getToken()
        const headers = new Headers(init?.headers ?? {})
        if (token) headers.set('Authorization', `Bearer ${token}`)
        return fetch(input, { ...init, headers })
      },
    },
  })
}

