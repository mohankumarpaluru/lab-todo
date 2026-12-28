import { assertSameOrigin, jsonResponse, readJsonBody, requireAuth, runApi, sessionHeaders } from '@/src/lib/http'
import { idSchema, updateUserBodySchema } from '@/src/lib/schemas'
import { resetUserPassword, setUserStatus } from '@/src/lib/users'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

interface RouteContext {
  params: Promise<{ id: string }>
}

export async function PATCH(request: Request, context: RouteContext) {
  return runApi(async () => {
    assertSameOrigin(request)
    const auth = await requireAuth(request)
    const userId = idSchema.parse((await context.params).id)
    const body = updateUserBodySchema.parse(await readJsonBody(request))

    const user =
      'temporaryPassword' in body
        ? await resetUserPassword(auth.user, userId, body.temporaryPassword)
        : await setUserStatus(auth.user, userId, body.status)

    return jsonResponse({ user }, { headers: sessionHeaders(auth) })
  })
}
