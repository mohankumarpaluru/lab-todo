import { createHash } from 'node:crypto'
import { GitHubContentsTransport } from '@/src/lib/store/github-transport'

/** Git blob object id — the same shape GitHub Contents API uses for shas. */
export function gitBlobSha(content: string): string {
  const buffer = Buffer.from(content, 'utf8')
  return createHash('sha1').update(`blob ${buffer.length}\0`).update(buffer).digest('hex')
}

export interface FakeFile {
  content: string
  sha: string
}

export interface FakeRequest {
  method: string
  path: string
  status: number
  ifNoneMatch: string | null
  body: Record<string, unknown> | null
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function normalizeEtag(value: string): string {
  return value.trim().replace(/^W\//, '').replace(/^"|"$/g, '')
}

/**
 * In-memory emulation of the GitHub Contents API (GET/PUT/DELETE, conditional
 * GET with ETag, sha conflict semantics). Only HTTP is faked — the real
 * GitHubContentsTransport, services, auth and RBAC run against it.
 */
export class FakeGitHubServer {
  readonly files = new Map<string, FakeFile>()
  readonly requests: FakeRequest[] = []

  putFile(path: string, content: string): FakeFile {
    const file: FakeFile = { content, sha: gitBlobSha(content) }
    this.files.set(path, file)
    return file
  }

  getFile(path: string): FakeFile | undefined {
    return this.files.get(path)
  }

  readJson<T>(path: string): T {
    const file = this.files.get(path)
    if (!file) throw new Error(`Fake GitHub file ${path} does not exist`)
    return JSON.parse(file.content) as T
  }

  private record(request: FakeRequest): void {
    this.requests.push(request)
  }

  fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url)
    const method = (init?.method ?? 'GET').toUpperCase()
    const headers = new Headers(init?.headers as HeadersInit | undefined)
    const rawBody = typeof init?.body === 'string' ? init.body : undefined
    let parsedBody: Record<string, unknown> | null = null
    if (rawBody) {
      try {
        parsedBody = JSON.parse(rawBody) as Record<string, unknown>
      } catch {
        parsedBody = null
      }
    }

    const match = /^\/repos\/([^/]+)\/([^/]+)\/contents\/(.+)$/.exec(url.pathname)
    if (!match) {
      this.record({ method, path: url.pathname, status: 404, ifNoneMatch: null, body: parsedBody })
      return jsonResponse({ message: 'Not Found' }, 404)
    }
    if (match[1] !== 'mohankumarpaluru' || match[2] !== 'lab-todo-data') {
      this.record({ method, path: match[3], status: 404, ifNoneMatch: null, body: parsedBody })
      return jsonResponse({ message: 'Not Found' }, 404)
    }

    const path = match[3].split('/').map((segment) => decodeURIComponent(segment)).join('/')
    const authorization = headers.get('authorization')
    if (!authorization?.startsWith('Bearer ')) {
      this.record({ method, path, status: 401, ifNoneMatch: null, body: parsedBody })
      return jsonResponse({ message: 'Requires authentication' }, 401)
    }
    const ifNoneMatch = headers.get('if-none-match')

    if (method === 'GET') {
      const existing = this.files.get(path)
      if (!existing) {
        this.record({ method, path, status: 404, ifNoneMatch, body: null })
        return jsonResponse({ message: 'Not Found' }, 404)
      }
      if (ifNoneMatch && normalizeEtag(ifNoneMatch) === existing.sha) {
        this.record({ method, path, status: 304, ifNoneMatch, body: null })
        return new Response(null, { status: 304, headers: { ETag: `"${existing.sha}"` } })
      }
      this.record({ method, path, status: 200, ifNoneMatch, body: null })
      return jsonResponse({
        type: 'file',
        encoding: 'base64',
        content: Buffer.from(existing.content, 'utf8').toString('base64'),
        sha: existing.sha,
        size: Buffer.byteLength(existing.content, 'utf8'),
        path,
        name: path.split('/').pop(),
      })
    }

    if (method === 'PUT') {
      if (!parsedBody || typeof parsedBody.content !== 'string') {
        this.record({ method, path, status: 422, ifNoneMatch: null, body: parsedBody })
        return jsonResponse({ message: 'Invalid request.' }, 422)
      }
      const content = Buffer.from(parsedBody.content, 'base64').toString('utf8')
      const providedSha = typeof parsedBody.sha === 'string' ? parsedBody.sha : undefined
      const existing = this.files.get(path)

      if (existing) {
        if (!providedSha) {
          this.record({ method, path, status: 422, ifNoneMatch: null, body: parsedBody })
          return jsonResponse({ message: 'Invalid request. "sha" wasn\'t supplied.' }, 422)
        }
        if (providedSha !== existing.sha) {
          this.record({ method, path, status: 409, ifNoneMatch: null, body: parsedBody })
          return jsonResponse(
            { message: `${path} is at ${existing.sha} but expected ${providedSha}` },
            409,
          )
        }
      } else if (providedSha) {
        this.record({ method, path, status: 409, ifNoneMatch: null, body: parsedBody })
        return jsonResponse({ message: `${path} does not exist, but a sha was supplied` }, 409)
      }

      const saved = this.putFile(path, content)
      const status = existing ? 200 : 201
      this.record({ method, path, status, ifNoneMatch: null, body: parsedBody })
      return jsonResponse(
        {
          content: { sha: saved.sha, path, name: path.split('/').pop() },
          commit: { sha: gitBlobSha(`${path}:${saved.sha}`), message: parsedBody.message ?? '' },
        },
        status,
      )
    }

    if (method === 'DELETE') {
      const existing = this.files.get(path)
      const providedSha = typeof parsedBody?.sha === 'string' ? parsedBody.sha : undefined
      if (!existing) {
        this.record({ method, path, status: 404, ifNoneMatch: null, body: parsedBody })
        return jsonResponse({ message: 'Not Found' }, 404)
      }
      if (!providedSha || providedSha !== existing.sha) {
        this.record({ method, path, status: 409, ifNoneMatch: null, body: parsedBody })
        return jsonResponse({ message: `${path} sha does not match` }, 409)
      }
      this.files.delete(path)
      this.record({ method, path, status: 200, ifNoneMatch: null, body: parsedBody })
      return jsonResponse(
        { commit: { sha: gitBlobSha(`${path}:deleted`), message: parsedBody?.message ?? '' }, content: null },
        200,
      )
    }

    this.record({ method, path, status: 405, ifNoneMatch: null, body: parsedBody })
    return jsonResponse({ message: 'Method Not Allowed' }, 405)
  }
}

export function createTransport(server: FakeGitHubServer): GitHubContentsTransport {
  return new GitHubContentsTransport({
    owner: 'mohankumarpaluru',
    repo: 'lab-todo-data',
    token: 'test-github-pat-value',
    fetchImpl: server.fetch,
  })
}
