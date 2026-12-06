import { z } from 'zod'

const EnvSchema = z.object({
  VITE_CLERK_PUBLISHABLE_KEY: z.string().min(1),
  VITE_SUPABASE_URL: z.string().min(1),
  VITE_SUPABASE_ANON_KEY: z.string().min(1),
  /** Optional Clerk JWT template name (e.g. "supabase") when not using Supabase Third-Party Auth. */
  VITE_CLERK_JWT_TEMPLATE: z.string().min(1).optional(),
})

const parsedEnv = EnvSchema.safeParse({
  VITE_CLERK_PUBLISHABLE_KEY: import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
  VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY,
  VITE_CLERK_JWT_TEMPLATE: import.meta.env.VITE_CLERK_JWT_TEMPLATE || undefined,
})

if (!parsedEnv.success) {
  const details = parsedEnv.error.issues
    .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
    .join('; ')
  throw new Error(`Invalid environment configuration. ${details}`)
}

export const env = parsedEnv.data
