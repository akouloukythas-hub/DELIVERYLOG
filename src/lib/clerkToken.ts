import { env } from './env'

type GetToken = (options?: { template?: string }) => Promise<string | null>

/** Clerk session JWT for Supabase RLS. Uses optional JWT template when configured. */
export function getClerkSupabaseToken(getToken: GetToken): Promise<string | null> {
  const template = env.VITE_CLERK_JWT_TEMPLATE
  return template ? getToken({ template }) : getToken()
}
