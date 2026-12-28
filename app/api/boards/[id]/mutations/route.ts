import { applyBoardMutation } from '@/src/lib/boards'
import { assertSameOrigin, jsonResponse, readJsonBody, requireAuth, runApi, sessionHeaders } from '@/src/lib/http'
import { idSchema, mutationBodySchema } from '@/src/lib/schemas'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

interface RouteContext {
  params: Promise<{ id: string }>
}

export async function POST(request: Request, context: RouteContext) {
  return runApi(async () => {
    assertSameOrigin(request)
    const auth = await requireAuth(request)
    const boardId = idSchema.parse((await context.params).id)
    const body = mutationBodySchema.parse(await readJsonBody(request))
    const result = await applyBoardMutation(auth.user, boardId, body)
    return jsonResponse(result, { headers: sessionHeaders(auth) })
  })
}
