import { describe, expect, it } from 'vitest'
import {
  bearerTokenFromHeader,
  ClerkSyncHttpError,
  isClerkSyncHttpError,
  requireEnv,
} from './verifyClerkBearer.js'

describe('verifyClerkBearer helpers', () => {
  it('extracts a single Bearer token and rejects malformed or multi-value headers', () => {
    expect(bearerTokenFromHeader('Bearer abc.def.ghi')).toBe('abc.def.ghi')
    expect(bearerTokenFromHeader('bearer token123 ')).toBe('token123')
    expect(bearerTokenFromHeader(['Bearer single'])).toBe('single')
    expect(bearerTokenFromHeader(['Bearer one', 'Bearer two'])).toBeNull()
    expect(bearerTokenFromHeader('Basic dXNlcjpwYXNz')).toBeNull()
    expect(bearerTokenFromHeader(undefined)).toBeNull()
  })

  it('hides env variable names when requireEnv throws', () => {
    expect(requireEnv({ MY_KEY: 'value' }, 'MY_KEY')).toBe('value')
    let caught: unknown
    try {
      requireEnv({}, 'SECRET_DB_KEY')
    } catch (error) {
      caught = error
    }
    expect(isClerkSyncHttpError(caught)).toBe(true)
    expect((caught as ClerkSyncHttpError).status).toBe(500)
    expect((caught as ClerkSyncHttpError).message).toBe('Server misconfigured')
    expect((caught as ClerkSyncHttpError).message).not.toContain('SECRET_DB_KEY')
  })
})
