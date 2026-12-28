import { createBoardForUser, listBoardsForUser } from '@/src/lib/boards'
import { assertSameOrigin, jsonResponse, readJsonBody, requireAuth, runApi, sessionHeaders } from '@/src/lib/http'
import { createBoardBodySchema } from '@/src/lib/schemas'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  return runApi(async () => {
    const context = await requireAuth(request)
    const payload = await listBoardsForUser(context.user)
    return jsonResponse(payload, { headers: sessionHeaders(context) })
  })
}

export async function POST(request: Request) {
  return runApi(async () => {
    assertSameOrigin(request)
    const context = await requireAuth(request)
    const body = createBoardBodySchema.parse(await readJsonBody(request))
    const payload = await createBoardForUser(context.user, body)
    return jsonResponse(payload, { status: 201, headers: sessionHeaders(context) })
  })
}
