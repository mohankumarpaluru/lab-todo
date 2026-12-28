import { jsonResponse, requireAuth, runApi, sessionHeaders } from '@/src/lib/http'
import { toPublicUser } from '@/src/lib/users'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  return runApi(async () => {
    const context = await requireAuth(request, { allowMustChangePassword: true })
    return jsonResponse({ user: toPublicUser(context.user) }, { headers: sessionHeaders(context) })
  })
}
