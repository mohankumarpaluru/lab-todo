import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'

export const SESSION_COOKIE_NAME = 'todo_session'
export const SESSION_COOKIE_PATH = '/todo'
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60
export const SESSION_TTL_MS = SESSION_TTL_SECONDS * 1000
/** Re-issue the cookie once the remaining lifetime drops below six days. */
export const SESSION_REFRESH_THRESHOLD_MS = 6 * 24 * 60 * 60 * 1000

const payloadSchema = z
  .object({
    uid: z.string().min(1).max(128),
    sv: z.number().int().min(0),
    iat: z.number().int(),
    exp: z.number().int(),
  })
  .strict()

export type SessionPayload = z.infer<typeof payloadSchema>

function computeSignature(encoded: string, secret: string): string {
  return createHmac('sha256', secret).update(encoded).digest('base64url')
}

export interface CreateSessionInput {
  userId: string
  sessionVersion: number
  now?: number
  ttlMs?: number
}

/** Stateless signed token: base64url(payload) + "." + base64url(HMAC-SHA256). */
export function createSessionToken(input: CreateSessionInput, secret: string): string {
  const now = input.now ?? Date.now()
  const payload: SessionPayload = {
    uid: input.userId,
    sv: input.sessionVersion,
    iat: Math.floor(now / 1000),
    exp: Math.floor((now + (input.ttlMs ?? SESSION_TTL_MS)) / 1000),
  }
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  return `${encoded}.${computeSignature(encoded, secret)}`
}

export function verifySessionToken(token: string, secret: string, now: number = Date.now()): SessionPayload | null {
  if (typeof token !== 'string' || token.length > 2048) return null
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [encoded, signature] = parts
  if (!encoded || !signature) return null

  const expected = computeSignature(encoded, secret)
  const providedBuffer = Buffer.from(signature, 'utf8')
  const expectedBuffer = Buffer.from(expected, 'utf8')
  if (providedBuffer.length !== expectedBuffer.length) return null
  if (!timingSafeEqual(providedBuffer, expectedBuffer)) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))
  } catch {
    return null
  }
  const result = payloadSchema.safeParse(parsed)
  if (!result.success) return null
  const payload = result.data
  if (payload.exp * 1000 <= now) return null
  if (payload.iat * 1000 > now + 60_000) return null
  return payload
}

export function needsRollingRefresh(payload: SessionPayload, now: number = Date.now()): boolean {
  return payload.exp * 1000 - now < SESSION_REFRESH_THRESHOLD_MS
}

/** HttpOnly; Secure; SameSite=Lax; Path=/todo with a 7-day expiry. */
export function sessionCookieHeader(token: string, ttlSeconds: number = SESSION_TTL_SECONDS): string {
  const expires = new Date(Date.now() + ttlSeconds * 1000).toUTCString()
  return `${SESSION_COOKIE_NAME}=${token}; Max-Age=${ttlSeconds}; Expires=${expires}; Path=${SESSION_COOKIE_PATH}; HttpOnly; Secure; SameSite=Lax`
}

export function clearSessionCookieHeader(): string {
  return `${SESSION_COOKIE_NAME}=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=${SESSION_COOKIE_PATH}; HttpOnly; Secure; SameSite=Lax`
}

export function readSessionCookie(request: Request): string | null {
  const header = request.headers.get('cookie')
  if (!header) return null
  for (const part of header.split(';')) {
    const separator = part.indexOf('=')
    if (separator < 0) continue
    const name = part.slice(0, separator).trim()
    if (name !== SESSION_COOKIE_NAME) continue
    try {
      return decodeURIComponent(part.slice(separator + 1).trim())
    } catch {
      return null
    }
  }
  return null
}
