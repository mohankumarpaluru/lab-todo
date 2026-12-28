import { jsonResponse } from '@/src/lib/http'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function notFound() {
  return jsonResponse({ error: 'Not found.' }, { status: 404 })
}

export const GET = notFound
export const POST = notFound
export const PUT = notFound
export const PATCH = notFound
export const DELETE = notFound
