import { assertSameOrigin, jsonResponse, runApi } from '@/src/lib/http'
import { clearSessionCookieHeader } from '@/src/lib/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  return runApi(async () => {
    assertSameOrigin(request)
    return jsonResponse({ ok: true }, { headers: { 'Set-Cookie': clearSessionCookieHeader() } })
  })
}
