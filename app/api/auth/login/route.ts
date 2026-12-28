import { readConfig } from '@/src/lib/config'
import { HttpError } from '@/src/lib/http-error'
import { assertSameOrigin, clientIp, jsonResponse, readJsonBody, runApi } from '@/src/lib/http'
import { loginThrottle } from '@/src/lib/rate-limit'
import { loginBodySchema } from '@/src/lib/schemas'
import { createSessionToken, sessionCookieHeader } from '@/src/lib/session'
import { INVALID_CREDENTIALS_MESSAGE, authenticateCredentials, ensureBootstrapAdmin, toPublicUser } from '@/src/lib/users'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  return runApi(async () => {
    assertSameOrigin(request)
    const config = readConfig()
    const body = loginBodySchema.parse(await readJsonBody(request))

    const usernameKey = body.username.trim().toLowerCase()
    const ipKey = clientIp(request)
    const throttle = loginThrottle.check(usernameKey, ipKey)
    if (throttle.blocked) {
      throw new HttpError(429, 'Too many sign-in attempts. Try again later.', {
        details: { retryAfterSeconds: throttle.retryAfterSeconds },
        headers: { 'Retry-After': String(throttle.retryAfterSeconds) },
      })
    }

    if (config.bootstrapAdmin) await ensureBootstrapAdmin(config.bootstrapAdmin)

    let user
    try {
      user = await authenticateCredentials(body.username, body.password)
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) {
        loginThrottle.recordFailure(usernameKey, ipKey)
        // Re-throw the same generic error regardless of whether the user exists.
        throw new HttpError(401, INVALID_CREDENTIALS_MESSAGE)
      }
      throw error
    }

    loginThrottle.resetUser(usernameKey)
    const token = createSessionToken({ userId: user.id, sessionVersion: user.sessionVersion }, config.sessionSecret)
    return jsonResponse(
      { user: toPublicUser(user) },
      { headers: { 'Set-Cookie': sessionCookieHeader(token) } },
    )
  })
}
