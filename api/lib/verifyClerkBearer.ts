import { verifyToken } from '@clerk/backend'
import {
  TokenVerificationError,
  TokenVerificationErrorReason,
} from '@clerk/backend/errors'

export type ClerkClaims = {
  sub: string
  /** Normalized org id (from org_id, orgId, or session v2 `o.id`). */
  orgId?: string
  email?: string
  name?: string
}

export class ClerkSyncHttpError extends Error {
  status: number

  constructor(
    status: number,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(
      message,
      options?.cause !== undefined ? { cause: options.cause } : undefined,
    )
    this.name = 'ClerkSyncHttpError'
    this.status = status
  }
}

/** Public-safe message — never include env names or internal URLs. */
export function requireEnv(
  env: Record<string, string | undefined>,
  name: string,
): string {
  const v = env[name]
  if (!v) {
    console.error(`[verifyClerkBearer] Missing required env: ${name}`)
    throw new ClerkSyncHttpError(500, 'Server misconfigured')
  }
  return v
}

function parseAuthorizedParties(
  env: Record<string, string | undefined>,
): string[] | undefined {
  const raw = env.CLERK_AUTHORIZED_PARTIES?.trim()
  if (!raw) return undefined
  const parties = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  return parties.length > 0 ? parties : undefined
}

function isProductionRuntime(env: Record<string, string | undefined>): boolean {
  return (
    env.NODE_ENV === 'production' ||
    env.VERCEL_ENV === 'production' ||
    process.env.NODE_ENV === 'production' ||
    process.env.VERCEL_ENV === 'production'
  )
}

/**
 * Extract a single Bearer token (RFC 6750).
 * Rejects multiple Authorization header values.
 */
export function bearerTokenFromHeader(
  authorizationHeader: string | string[] | undefined,
): string | null {
  if (authorizationHeader == null) return null
  if (Array.isArray(authorizationHeader)) {
    // Ambiguous / smuggling-prone — require exactly one value.
    if (authorizationHeader.length !== 1) return null
    return bearerTokenFromHeader(authorizationHeader[0])
  }
  if (typeof authorizationHeader !== 'string') return null
  const match = authorizationHeader.match(/^Bearer\s+(\S+)\s*$/i)
  return match?.[1] || null
}

function asClaimsRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined
}

function extractOrgId(candidate: Record<string, unknown>): string | undefined {
  const top =
    readString(candidate.org_id) ??
    readString(candidate.orgId) ??
    readString(candidate.org)
  if (top) return top

  // Clerk session token v2 often nests org as `{ o: { id: "org_..." } }`.
  const o = asClaimsRecord(candidate.o)
  return o ? readString(o.id) : undefined
}

const INFRA_REASONS = new Set<string>([
  TokenVerificationErrorReason.RemoteJWKFailedToLoad,
  TokenVerificationErrorReason.RemoteJWKInvalid,
  TokenVerificationErrorReason.RemoteJWKMissing,
  TokenVerificationErrorReason.JWKFailedToResolve,
  TokenVerificationErrorReason.LocalJWKMissing,
])

const CONFIG_REASONS = new Set<string>([
  TokenVerificationErrorReason.InvalidSecretKey,
])

function getVerificationReason(e: unknown): string | undefined {
  if (e instanceof TokenVerificationError) return e.reason
  if (
    typeof e === 'object' &&
    e !== null &&
    'reason' in e &&
    typeof (e as { reason?: unknown }).reason === 'string'
  ) {
    return (e as { reason: string }).reason
  }
  return undefined
}

function getErrorMessage(e: unknown): string {
  if (e instanceof Error) return e.message
  if (
    typeof e === 'object' &&
    e !== null &&
    typeof (e as { message?: unknown }).message === 'string'
  ) {
    return (e as { message: string }).message
  }
  return String(e)
}

function classifyVerifyFailure(e: unknown): {
  status: number
  publicMessage: string
} {
  const reason = getVerificationReason(e)
  if (reason) {
    if (INFRA_REASONS.has(reason)) {
      return {
        status: 503,
        publicMessage: 'Authentication service temporarily unavailable',
      }
    }
    if (CONFIG_REASONS.has(reason)) {
      return { status: 500, publicMessage: 'Server misconfigured' }
    }
    return { status: 401, publicMessage: 'Invalid or expired token' }
  }

  const message = getErrorMessage(e)
  if (
    /fetch|network|econnrefused|enotfound|etimedout|socket|jwks|certificate/i.test(
      message,
    )
  ) {
    return {
      status: 503,
      publicMessage: 'Authentication service temporarily unavailable',
    }
  }

  return { status: 401, publicMessage: 'Invalid or expired token' }
}

function throwClassifiedVerifyError(e: unknown): never {
  const { status, publicMessage } = classifyVerifyFailure(e)
  if (status >= 500) {
    console.error('[verifyClerkBearer] verifyToken failed', {
      status,
      reason: getVerificationReason(e),
      message: getErrorMessage(e),
    })
  }
  throw new ClerkSyncHttpError(status, publicMessage, { cause: e })
}

/**
 * Resolve JwtPayload from verifyToken result.
 * Public `@clerk/backend` uses withLegacyReturn → JwtPayload directly.
 * Defensively also accept `{ data }` / `{ payload }` wrappers from other import paths
 * (never read `.payload.sub` without checking — that crashes when payload is undefined).
 */
function extractClaims(verified: unknown): ClerkClaims {
  const root = asClaimsRecord(verified)
  if (!root) {
    throw new ClerkSyncHttpError(401, 'Invalid token')
  }

  const nested =
    asClaimsRecord(root.data) ?? asClaimsRecord(root.payload) ?? null

  const candidate =
    typeof root.sub === 'string'
      ? root
      : nested && typeof nested.sub === 'string'
        ? nested
        : null

  if (!candidate || typeof candidate.sub !== 'string' || !candidate.sub) {
    if (Array.isArray(root.errors) && root.errors.length > 0) {
      throwClassifiedVerifyError(root.errors[0])
    }
    throw new ClerkSyncHttpError(401, 'Invalid token claims')
  }

  return {
    sub: candidate.sub,
    orgId: extractOrgId(candidate),
    email: readString(candidate.email),
    name:
      readString(candidate.name) ??
      readString(candidate.full_name) ??
      readString(candidate.fullName),
  }
}

async function verifyClerkToken(
  token: string,
  secretKey: string,
  authorizedParties: string[] | undefined,
): Promise<ClerkClaims> {
  let verified: unknown
  try {
    verified = await verifyToken(
      token,
      authorizedParties ? { secretKey, authorizedParties } : { secretKey },
    )
  } catch (e) {
    throwClassifiedVerifyError(e)
  }
  return extractClaims(verified)
}

export async function verifyClerkBearer(
  authorizationHeader: string | string[] | undefined,
  env: Record<string, string | undefined>,
): Promise<ClerkClaims> {
  const token = bearerTokenFromHeader(authorizationHeader)
  if (!token) throw new ClerkSyncHttpError(401, 'Missing bearer token')

  const secretKey = requireEnv(env, 'CLERK_SECRET_KEY')
  const authorizedParties = parseAuthorizedParties(env)
  if (isProductionRuntime(env) && !authorizedParties) {
    console.error('[verifyClerkBearer] CLERK_AUTHORIZED_PARTIES is required in production')
    throw new ClerkSyncHttpError(500, 'Server misconfigured')
  }
  return verifyClerkToken(token, secretKey, authorizedParties)
}

export function isClerkSyncHttpError(e: unknown): e is ClerkSyncHttpError {
  return (
    e instanceof ClerkSyncHttpError ||
    (typeof e === 'object' &&
      e !== null &&
      (e as { name?: string }).name === 'ClerkSyncHttpError' &&
      typeof (e as { status?: unknown }).status === 'number' &&
      typeof (e as { message?: unknown }).message === 'string')
  )
}
