import { z } from 'zod'
import { WorkspaceError } from '@/lib/workspace/errors'
import { ConfigError, readConfig } from './config'
import { HttpError } from './http-error'
import type { StoredUser } from './schemas'
import { createSessionToken, needsRollingRefresh, readSessionCookie, sessionCookieHeader, verifySessionToken } from './session'
import { StoreCorruptionError, loadUsersFile } from './store/files'
import { FileConflictError, FileTransportError } from './store/transport'

export const SESSION_EXPIRED_MESSAGE = 'Sign in to continue.'
export const WORKSPACE_CHANGED_MESSAGE = 'The workspace changed while saving. Try again.'

export interface JsonResponseInit {
  status?: number
  headers?: Record<string, string>
}

/** Every API response is non-cacheable JSON. */
export function jsonResponse(data: unknown, init: JsonResponseInit = {}): Response {
  const headers = new Headers()
  headers.set('Content-Type', 'application/json; charset=utf-8')
  headers.set('Cache-Control', 'no-store')
  for (const [key, value] of Object.entries(init.headers ?? {})) headers.set(key, value)
  return new Response(JSON.stringify(data), { status: init.status ?? 200, headers })
}

export function notModifiedResponse(sha: string): Response {
  return new Response(null, {
    status: 304,
    headers: { 'Cache-Control': 'no-store', ETag: `"${sha}"` },
  })
}

export function handleError(error: unknown): Response {
  if (error instanceof HttpError) {
    return jsonResponse(
      {
        error: error.message,
        ...(error.code ? { code: error.code } : {}),
        ...(error.details ?? {}),
      },
      { status: error.status, headers: error.headers },
    )
  }
  if (error instanceof z.ZodError) {
    return jsonResponse(
      {
        error: 'The request didn’t pass validation.',
        issues: error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
      },
      { status: 422 },
    )
  }
  if (error instanceof WorkspaceError) {
    return jsonResponse({ error: error.message }, { status: 422 })
  }
  if (error instanceof ConfigError) {
    return jsonResponse({ error: 'This workspace is not configured yet.' }, { status: 503 })
  }
  if (error instanceof StoreCorruptionError) {
    console.error('[lab-todo] stored data failed schema validation')
    return jsonResponse({ error: 'Stored workspace data could not be read.' }, { status: 500 })
  }
  if (error instanceof FileConflictError) {
    return jsonResponse({ error: WORKSPACE_CHANGED_MESSAGE }, { status: 409 })
  }
  if (error instanceof FileTransportError) {
    console.error(`[lab-todo] storage transport failure (status ${error.status ?? 'unknown'})`)
    return jsonResponse({ error: 'Workspace storage is unavailable right now.' }, { status: 502 })
  }
  console.error('[lab-todo] unexpected API error:', error instanceof Error ? error.name : 'unknown')
  return jsonResponse({ error: 'Something went wrong.' }, { status: 500 })
}

export async function runApi(handler: () => Promise<Response>): Promise<Response> {
  try {
    return await handler()
  } catch (error) {
    return handleError(error)
  }
}

export async function readJsonBody(request: Request): Promise<unknown> {
  const contentType = request.headers.get('content-type')?.toLowerCase() ?? ''
  if (!contentType.includes('application/json')) {
    throw new HttpError(415, 'Send the request as JSON.')
  }
  try {
    return (await request.json()) as unknown
  } catch {
    throw new HttpError(422, 'Send a valid JSON body.')
  }
}

export function assertSameOrigin(request: Request): void {
  const config = readConfig()
  const origin = request.headers.get('origin')
  if (!origin) throw new HttpError(403, 'Request origin could not be verified.')

  const allowed = new Set<string>([config.appOrigin])
  if (config.allowRequestOrigins) {
    // Local development / preview servers are reached on hosts other than APP_ORIGIN.
    const hostHeader = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
    const host = hostHeader?.split(',')[0]?.trim()
    if (host) {
      allowed.add(`https://${host}`)
      allowed.add(`http://${host}`)
    }
  }
  if (!allowed.has(origin)) throw new HttpError(403, 'Request origin is not allowed.')
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for')
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim()
    if (first) return first
  }
  return request.headers.get('x-real-ip')?.trim() || 'unknown'
}

export interface AuthContext {
  user: StoredUser
  /** Present when the 7-day rolling window should be renewed. */
  setCookie?: string
}

/**
 * Verifies the signed session cookie against the freshly loaded user record:
 * the user must exist, be enabled, and carry the same sessionVersion as the
 * token. Runs on every protected request so revocation is immediate.
 */
export async function requireAuth(
  request: Request,
  options: { allowMustChangePassword?: boolean } = {},
): Promise<AuthContext> {
  const config = readConfig()
  const token = readSessionCookie(request)
  if (!token) throw new HttpError(401, SESSION_EXPIRED_MESSAGE)

  const payload = verifySessionToken(token, config.sessionSecret)
  if (!payload) throw new HttpError(401, SESSION_EXPIRED_MESSAGE)

  const { users } = await loadUsersFile()
  const user = users.find((candidate) => candidate.id === payload.uid)
  if (!user || user.status !== 'active' || user.sessionVersion !== payload.sv) {
    throw new HttpError(401, SESSION_EXPIRED_MESSAGE)
  }
  if (user.mustChangePassword && !options.allowMustChangePassword) {
    throw new HttpError(403, 'Change your password to continue.', { code: 'must_change_password' })
  }

  const context: AuthContext = { user }
  if (needsRollingRefresh(payload)) {
    const renewed = createSessionToken({ userId: user.id, sessionVersion: user.sessionVersion }, config.sessionSecret)
    context.setCookie = sessionCookieHeader(renewed)
  }
  return context
}

export function sessionHeaders(context: AuthContext): Record<string, string> | undefined {
  return context.setCookie ? { 'Set-Cookie': context.setCookie } : undefined
}
