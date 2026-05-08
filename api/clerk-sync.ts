import type { VercelRequest, VercelResponse } from '@vercel/node'
import { verifyToken } from '@clerk/backend'
import { createClient } from '@supabase/supabase-js'

type Claims = {
  sub: string
  org_id?: string
  orgId?: string
  email?: string
  name?: string
}

function getEnv(name: string): string {
  const v = process.env[name]
  if (!v) throw new Error(`Missing env: ${name}`)
  return v
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed' })
    return
  }

  const auth = req.headers.authorization ?? ''
  const token = auth.startsWith('Bearer ') ? auth.slice('Bearer '.length) : null
  if (!token) {
    res.status(401).json({ error: 'Missing bearer token' })
    return
  }

  const secretKey = getEnv('CLERK_SECRET_KEY')
  const verified = await verifyToken(token, { secretKey })
  const claims = verified.payload as unknown as Claims

  const supabaseUrl = getEnv('SUPABASE_URL')
  const serviceRole = getEnv('SUPABASE_SERVICE_ROLE_KEY')
  const supabase = createClient(supabaseUrl, serviceRole, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const clerkUserId = claims.sub
  const orgId = claims.org_id ?? claims.orgId ?? null

  // 1) Upsert user row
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
    res.status(500).json({ error: upsertUser.error.message })
    return
  }

  const userId = upsertUser.data.id as string

  // 2) Ensure personal workspace exists
  const personalWs = await supabase
    .from('workspaces')
    .upsert(
      {
        type: 'personal',
        clerk_org_id: null,
        owner_user_id: userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'clerk_org_id' },
    )
    .select('id')
    .maybeSingle()

  // If the "upsert on clerk_org_id" can't match null (expected), fallback to select+insert.
  let personalWorkspaceId: string | null = personalWs.data?.id ?? null

  if (!personalWorkspaceId) {
    const existing = await supabase
      .from('workspaces')
      .select('id')
      .eq('type', 'personal')
      .eq('owner_user_id', userId)
      .limit(1)
      .maybeSingle()

    if (existing.error) {
      res.status(500).json({ error: existing.error.message })
      return
    }

    personalWorkspaceId = existing.data?.id ?? null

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
        res.status(500).json({ error: inserted.error.message })
        return
      }
      personalWorkspaceId = inserted.data.id
    }
  }

  // 3) Ensure membership for personal workspace
  const personalMember = await supabase.from('workspace_members').upsert(
    {
      workspace_id: personalWorkspaceId,
      user_id: userId,
      role: 'owner',
    },
    { onConflict: 'workspace_id,user_id' },
  )

  if (personalMember.error) {
    res.status(500).json({ error: personalMember.error.message })
    return
  }

  // 4) If org is active, ensure org workspace + membership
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
      res.status(500).json({ error: orgWs.error.message })
      return
    }
    orgWorkspaceId = orgWs.data.id

    const orgMember = await supabase.from('workspace_members').upsert(
      {
        workspace_id: orgWorkspaceId,
        user_id: userId,
        role: 'member',
      },
      { onConflict: 'workspace_id,user_id' },
    )

    if (orgMember.error) {
      res.status(500).json({ error: orgMember.error.message })
      return
    }
  }

  res.status(200).json({
    ok: true,
    userId,
    personalWorkspaceId,
    orgWorkspaceId,
  })
}

