import { assertSameOrigin, jsonResponse, readJsonBody, requireAuth, runApi, sessionHeaders } from '@/src/lib/http'
import { createUserBodySchema } from '@/src/lib/schemas'
import { createUser, listUsers } from '@/src/lib/users'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  return runApi(async () => {
    const context = await requireAuth(request)
    return jsonResponse({ users: await listUsers(context.user) }, { headers: sessionHeaders(context) })
  })
}

export async function POST(request: Request) {
  return runApi(async () => {
    assertSameOrigin(request)
    const context = await requireAuth(request)
    const body = createUserBodySchema.parse(await readJsonBody(request))
    const user = await createUser(context.user, body)
    return jsonResponse({ user }, { status: 201, headers: sessionHeaders(context) })
  })
}
