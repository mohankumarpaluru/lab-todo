import { getTodayForUser } from '@/src/lib/boards'
import { jsonResponse, requireAuth, runApi, sessionHeaders } from '@/src/lib/http'
import { todayQuerySchema } from '@/src/lib/schemas'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Cross-board "today" runway, completed log and focus totals for one local day. */
export async function GET(request: Request) {
  return runApi(async () => {
    const auth = await requireAuth(request)
    const params = new URL(request.url).searchParams
    const rawOffset = params.get('tzOffset')
    const query = todayQuerySchema.parse({
      day: params.get('day') ?? undefined,
      tzOffset: rawOffset === null || rawOffset === '' ? undefined : Number(rawOffset),
    })
    const payload = await getTodayForUser(auth.user, query)
    return jsonResponse(payload, { headers: sessionHeaders(auth) })
  })
}
