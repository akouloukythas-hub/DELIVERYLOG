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
    this.status = status
  }
}

function requireEnv(env: Record<string, string | undefined>, name: string): string {
  const v = env[name]
  if (!v) throw new ClerkSyncHttpError(500, `Missing env: ${name}`)
  return v
}

export async function runClerkSync(opts: {
  authorizationHeader: string | undefined
  env: Record<string, string | undefined>
}): Promise<ClerkSyncOk> {
  const auth = opts.authorizationHeader ?? ''
  const token = auth.startsWith('Bearer ') ? auth.slice('Bearer '.length) : null
  if (!token) throw new ClerkSyncHttpError(401, 'Missing bearer token')

  const secretKey = requireEnv(opts.env, 'CLERK_SECRET_KEY')
  // @clerk/backend verifyToken resolves to JwtPayload directly (not { payload }).
  const claims = (await verifyToken(token, { secretKey })) as unknown as Claims
  if (!claims?.sub) throw new ClerkSyncHttpError(401, 'Invalid token claims')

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
