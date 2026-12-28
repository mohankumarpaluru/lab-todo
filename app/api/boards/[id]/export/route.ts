import { exportBoardForUser } from '@/src/lib/boards'
import { jsonResponse, requireAuth, runApi, sessionHeaders } from '@/src/lib/http'
import { exportQuerySchema, idSchema } from '@/src/lib/schemas'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

interface RouteContext {
  params: Promise<{ id: string }>
}

export async function GET(request: Request, context: RouteContext) {
  return runApi(async () => {
    const auth = await requireAuth(request)
    const boardId = idSchema.parse((await context.params).id)
    const url = new URL(request.url)
    const format = exportQuerySchema.parse({ format: url.searchParams.get('format') ?? undefined }).format
    const result = await exportBoardForUser(auth.user, boardId, format)
    return jsonResponse(result, { headers: sessionHeaders(auth) })
  })
}
