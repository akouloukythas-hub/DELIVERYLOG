import { verifyToken } from '@clerk/backend'
import { createClient } from '@supabase/supabase-js'

type Claims = {
  sub: string
  org_id?: string
  orgId?: string
  email?: string
  name?: string
}

export type ClerkSyncOk = {
  ok: true
  userId: string
  personalWorkspaceId: string
  orgWorkspaceId: string | null
}

export class ClerkSyncHttpError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ClerkSyncHttpError'
    this.status = status
  }
}

function requireEnv(env: Record<string, string | undefined>, name: string): string {
  const v = env[name]
  if (!v) throw new ClerkSyncHttpError(500, `Missing env: ${name}`)
  return v
}

/** Vercel may pass Authorization as string | string[]. */
function bearerTokenFromHeader(
  authorizationHeader: string | string[] | undefined,
): string | null {
  const raw = Array.isArray(authorizationHeader)
    ? authorizationHeader[0]
    : authorizationHeader
  if (!raw || typeof raw !== 'string') return null
  const match = raw.match(/^Bearer\s+(.+)$/i)
  const token = match?.[1]?.trim()
  return token || null
}

function asClaimsRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object') return null
  return value as Record<string, unknown>
}

/**
 * @clerk/backend@3.x public `verifyToken` uses withLegacyReturn → JwtPayload.
 * Some import paths / versions expose `{ data, errors }` instead.
 * Never assume `.payload` (that shape is not returned; `.payload.sub` crashes).
 */
function extractClaims(verified: unknown): Claims {
  const root = asClaimsRecord(verified)
  if (!root) {
    throw new ClerkSyncHttpError(401, 'Invalid token: empty verification result')
  }

  // Prefer Result-style `{ data }` / accidental `{ payload }` only when nested has `sub`.
  const nested =
    asClaimsRecord(root.data) ??
    asClaimsRecord(root.payload) ??
    null

  const candidate =
    typeof root.sub === 'string'
      ? root
      : nested && typeof nested.sub === 'string'
        ? nested
        : null

  if (!candidate || typeof candidate.sub !== 'string' || !candidate.sub) {
    if (Array.isArray(root.errors) && root.errors.length > 0) {
      const first = root.errors[0] as { message?: string } | string
      const message =
        typeof first === 'string'
          ? first
          : first?.message || 'Token verification failed'
      throw new ClerkSyncHttpError(401, message)
    }
    throw new ClerkSyncHttpError(401, 'Invalid token claims: missing sub')
  }

  return {
    sub: candidate.sub,
    org_id:
      typeof candidate.org_id === 'string' ? candidate.org_id : undefined,
    orgId: typeof candidate.orgId === 'string' ? candidate.orgId : undefined,
    email: typeof candidate.email === 'string' ? candidate.email : undefined,
    name: typeof candidate.name === 'string' ? candidate.name : undefined,
  }
}

async function verifyClerkToken(token: string, secretKey: string): Promise<Claims> {
  let verified: unknown
  try {
    verified = await verifyToken(token, { secretKey })
  } catch (e) {
    const message =
      e instanceof Error && e.message
        ? e.message
        : 'Token verification failed'
    throw new ClerkSyncHttpError(401, message)
  }
  return extractClaims(verified)
}

export async function runClerkSync(opts: {
  authorizationHeader: string | string[] | undefined
  env: Record<string, string | undefined>
}): Promise<ClerkSyncOk> {
  const token = bearerTokenFromHeader(opts.authorizationHeader)
  if (!token) throw new ClerkSyncHttpError(401, 'Missing bearer token')

  const secretKey = requireEnv(opts.env, 'CLERK_SECRET_KEY')
  const claims = await verifyClerkToken(token, secretKey)

  const supabaseUrl = requireEnv(opts.env, 'SUPABASE_URL')
  const serviceRole = requireEnv(opts.env, 'SUPABASE_SERVICE_ROLE_KEY')
  const supabase = createClient(supabaseUrl, serviceRole, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const clerkUserId = claims.sub
  const orgId = claims.org_id ?? claims.orgId ?? null

  const upsertUser = await supabase
    .from('users')
    .upsert(
      {
        clerk_user_id: clerkUserId,
        email: claims.email ?? null,
        full_name: claims.name ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'clerk_user_id' },
    )
    .select('id')
    .single()

  if (upsertUser.error) {
    throw new ClerkSyncHttpError(500, upsertUser.error.message)
  }

  const userId = upsertUser.data.id as string

  // Personal workspaces use clerk_org_id = null; upsert-on-null is unreliable,
  // so select-then-insert by owner.
  const existingPersonal = await supabase
    .from('workspaces')
    .select('id')
    .eq('type', 'personal')
    .eq('owner_user_id', userId)
    .limit(1)
    .maybeSingle()

  if (existingPersonal.error) {
    throw new ClerkSyncHttpError(500, existingPersonal.error.message)
  }

  let personalWorkspaceId = existingPersonal.data?.id as string | undefined

  if (!personalWorkspaceId) {
    const inserted = await supabase
      .from('workspaces')
      .insert({
        type: 'personal',
        clerk_org_id: null,
        owner_user_id: userId,
      })
      .select('id')
      .single()

    if (inserted.error) {
      // Concurrent syncs can race; unique index (type=personal, owner) → re-select.
      if (inserted.error.code === '23505') {
        const retry = await supabase
          .from('workspaces')
          .select('id')
          .eq('type', 'personal')
          .eq('owner_user_id', userId)
          .limit(1)
          .maybeSingle()

        if (retry.error) {
          throw new ClerkSyncHttpError(500, retry.error.message)
        }
        if (!retry.data?.id) {
          throw new ClerkSyncHttpError(500, inserted.error.message)
        }
        personalWorkspaceId = retry.data.id as string
      } else {
        throw new ClerkSyncHttpError(500, inserted.error.message)
      }
    } else {
      personalWorkspaceId = inserted.data.id as string
    }
  }

  const personalMember = await supabase.from('workspace_members').upsert(
    {
      workspace_id: personalWorkspaceId,
      user_id: userId,
      role: 'owner',
    },
    { onConflict: 'workspace_id,user_id' },
  )

  if (personalMember.error) {
    throw new ClerkSyncHttpError(500, personalMember.error.message)
  }

  let orgWorkspaceId: string | null = null
  if (orgId) {
    const orgWs = await supabase
      .from('workspaces')
      .upsert(
        {
          type: 'org',
          clerk_org_id: orgId,
          owner_user_id: null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'clerk_org_id' },
      )
      .select('id')
      .single()

    if (orgWs.error) {
      throw new ClerkSyncHttpError(500, orgWs.error.message)
    }
    orgWorkspaceId = orgWs.data.id as string

    const orgMember = await supabase.from('workspace_members').upsert(
      {
        workspace_id: orgWorkspaceId,
        user_id: userId,
        role: 'member',
      },
      { onConflict: 'workspace_id,user_id' },
    )

    if (orgMember.error) {
      throw new ClerkSyncHttpError(500, orgMember.error.message)
    }
  }

  return {
    ok: true,
    userId,
    personalWorkspaceId,
    orgWorkspaceId,
  }
}
