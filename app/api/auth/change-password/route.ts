import { readConfig } from '@/src/lib/config'
import { assertSameOrigin, jsonResponse, readJsonBody, requireAuth, runApi } from '@/src/lib/http'
import { changePasswordBodySchema } from '@/src/lib/schemas'
import { createSessionToken, sessionCookieHeader } from '@/src/lib/session'
import { changePassword, toPublicUser } from '@/src/lib/users'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  return runApi(async () => {
    assertSameOrigin(request)
    const context = await requireAuth(request, { allowMustChangePassword: true })
    const body = changePasswordBodySchema.parse(await readJsonBody(request))

    const { user } = await changePassword(context.user.id, body.currentPassword, body.newPassword)

    // sessionVersion was bumped: issue a fresh cookie for this session only.
    const config = readConfig()
    const token = createSessionToken({ userId: user.id, sessionVersion: user.sessionVersion }, config.sessionSecret)
    return jsonResponse(
      { user: toPublicUser(user) },
      { headers: { 'Set-Cookie': sessionCookieHeader(token) } },
    )
  })
}
