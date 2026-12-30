import { deleteBoardForUser, getBoardForUser, updateBoardForUser } from '@/src/lib/boards'
import {
  assertSameOrigin,
  jsonResponse,
  notModifiedResponse,
  readJsonBody,
  requireAuth,
  runApi,
  sessionHeaders,
} from '@/src/lib/http'
import { idSchema, shaSchema, updateBoardBodySchema } from '@/src/lib/schemas'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

interface RouteContext {
  params: Promise<{ id: string }>
}

function normalizeEtag(value: string): string {
  return value.trim().replace(/^W\//, '').replace(/^"|"$/g, '')
}

export async function GET(request: Request, context: RouteContext) {
  return runApi(async () => {
    const auth = await requireAuth(request)
    const boardId = idSchema.parse((await context.params).id)
    const payload = await getBoardForUser(auth.user, boardId)
    const visibility = auth.user.role === 'admin' ? 'admin' : 'member'
    const scopedEtag = `${payload.sha}:${auth.user.id}:${payload.access}:${visibility}:${payload.membersHash}`

    const ifNoneMatch = request.headers.get('if-none-match')
    if (ifNoneMatch && normalizeEtag(ifNoneMatch) === scopedEtag) {
      return notModifiedResponse(scopedEtag)
    }

    return jsonResponse(payload, {
      headers: { ...(sessionHeaders(auth) ?? {}), ETag: `"${scopedEtag}"` },
    })
  })
}

export async function PATCH(request: Request, context: RouteContext) {
  return runApi(async () => {
    assertSameOrigin(request)
    const auth = await requireAuth(request)
    const boardId = idSchema.parse((await context.params).id)
    const body = updateBoardBodySchema.parse(await readJsonBody(request))
    const payload = await updateBoardForUser(auth.user, boardId, body)
    return jsonResponse(payload, { headers: sessionHeaders(auth) })
  })
}

export async function DELETE(request: Request, context: RouteContext) {
  return runApi(async () => {
    assertSameOrigin(request)
    const auth = await requireAuth(request)
    const boardId = idSchema.parse((await context.params).id)

    const url = new URL(request.url)
    const expectedSha = shaSchema.parse(request.headers.get('x-expected-sha') ?? url.searchParams.get('expectedSha'))
    await deleteBoardForUser(auth.user, boardId, expectedSha)

    return jsonResponse({ ok: true }, { headers: sessionHeaders(auth) })
  })
}
