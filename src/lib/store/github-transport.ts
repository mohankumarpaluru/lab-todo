import {
  FileConflictError,
  FileNotFoundError,
  FileTransportError,
  byteLength,
  type FileReadResult,
  type FileTransport,
  type FileWriteOptions,
  type StoredFile,
} from './transport'

export interface GitHubTransportOptions {
  owner: string
  repo: string
  token: string
  branch?: string
  fetchImpl?: typeof fetch
  apiBaseUrl?: string
  userAgent?: string
}

interface ContentsGetResponse {
  content?: string
  sha?: string
  size?: number
  encoding?: string
  type?: string
  message?: string
}

const DEFAULT_API_BASE = 'https://api.github.com'
const DEFAULT_USER_AGENT = 'lab-todo-workspace'

/**
 * Persists the workspace files in a private GitHub repository using only the
 * Contents API. Every write forwards the caller's exact expected sha; the
 * transport never re-reads the file to discover a fresher sha before writing.
 */
export class GitHubContentsTransport implements FileTransport {
  private readonly owner: string
  private readonly repo: string
  private readonly token: string
  private readonly branch?: string
  private readonly fetchImpl: typeof fetch
  private readonly apiBaseUrl: string
  private readonly userAgent: string
  private readonly cache = new Map<string, StoredFile>()

  constructor(options: GitHubTransportOptions) {
    this.owner = options.owner
    this.repo = options.repo
    this.token = options.token
    this.branch = options.branch
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init))
    this.apiBaseUrl = (options.apiBaseUrl ?? DEFAULT_API_BASE).replace(/\/+$/, '')
    this.userAgent = options.userAgent ?? DEFAULT_USER_AGENT
  }

  private contentsUrl(path: string): string {
    const encodedPath = path
      .split('/')
      .filter(Boolean)
      .map((segment) => encodeURIComponent(segment))
      .join('/')
    return `${this.apiBaseUrl}/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/contents/${encodedPath}`
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      Authorization: `Bearer ${this.token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': this.userAgent,
      ...(extra ?? {}),
    }
  }

  private async failure(res: Response, action: string): Promise<FileTransportError> {
    // Never echo response bodies: they can include request details.
    return new FileTransportError(`GitHub Contents API ${action} failed (${res.status})`, res.status)
  }

  async read(path: string): Promise<FileReadResult> {
    const cached = this.cache.get(path)
    const url = new URL(this.contentsUrl(path))
    if (this.branch) url.searchParams.set('ref', this.branch)
    const extraHeaders = cached ? { 'If-None-Match': `"${cached.sha}"` } : undefined

    const res = await this.fetchImpl(url.toString(), {
      method: 'GET',
      headers: this.headers(extraHeaders),
      cache: 'no-store',
    })

    if (res.status === 304) {
      if (cached) return { kind: 'ok', file: cached, notModified: true }
      return { kind: 'not-found' }
    }
    if (res.status === 404) {
      this.cache.delete(path)
      return { kind: 'not-found' }
    }
    if (!res.ok) throw await this.failure(res, `read ${path}`)

    const body = (await res.json()) as ContentsGetResponse
    if (body.type && body.type !== 'file') {
      throw new FileTransportError(`GitHub entry ${path} is not a file.`)
    }
    if (!body.sha) throw new FileTransportError(`GitHub returned no sha for ${path}.`)
    const reportedSize = typeof body.size === 'number' ? body.size : undefined
    if (body.encoding === 'none' || (body.content === '' && reportedSize && reportedSize > 0)) {
      throw new FileTransportError(`GitHub file ${path} exceeds the Contents API size limit.`)
    }

    const content = Buffer.from(body.content ?? '', 'base64').toString('utf8')
    const file: StoredFile = {
      content,
      sha: body.sha,
      size: reportedSize ?? byteLength(content),
    }
    this.cache.set(path, file)
    return { kind: 'ok', file, notModified: false }
  }

  async write(path: string, content: string, options: FileWriteOptions): Promise<StoredFile> {
    const payload: Record<string, unknown> = {
      message: options.message,
      content: Buffer.from(content, 'utf8').toString('base64'),
    }
    if (options.expectedSha) payload.sha = options.expectedSha
    if (this.branch) payload.branch = this.branch

    const res = await this.fetchImpl(this.contentsUrl(path), {
      method: 'PUT',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
      cache: 'no-store',
    })
    const text = await res.text()

    if (res.status === 409) throw new FileConflictError(`GitHub rejected the write to ${path} (sha mismatch).`)
    if (res.status === 404) throw new FileNotFoundError(path)
    if (!res.ok) {
      if (res.status === 422 && /sha/i.test(text)) {
        throw new FileConflictError(`GitHub rejected the write to ${path} (sha mismatch).`)
      }
      throw await this.failure(new Response(null, { status: res.status }), `write ${path}`)
    }

    let sha: string | undefined
    try {
      const parsed = JSON.parse(text) as { content?: { sha?: string } }
      sha = parsed.content?.sha
    } catch {
      sha = undefined
    }
    if (!sha) throw new FileTransportError(`GitHub returned no sha after writing ${path}.`)

    const file: StoredFile = { content, sha, size: byteLength(content) }
    this.cache.set(path, file)
    return file
  }

  async remove(path: string, options: { expectedSha: string; message: string }): Promise<void> {
    const payload: Record<string, unknown> = { message: options.message, sha: options.expectedSha }
    if (this.branch) payload.branch = this.branch

    const res = await this.fetchImpl(this.contentsUrl(path), {
      method: 'DELETE',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
      cache: 'no-store',
    })
    const text = await res.text()

    if (res.status === 409) throw new FileConflictError(`GitHub rejected the delete of ${path} (sha mismatch).`)
    if (res.status === 404) {
      this.cache.delete(path)
      throw new FileNotFoundError(path)
    }
    if (!res.ok) {
      if (res.status === 422 && /sha/i.test(text)) {
        throw new FileConflictError(`GitHub rejected the delete of ${path} (sha mismatch).`)
      }
      throw await this.failure(new Response(null, { status: res.status }), `delete ${path}`)
    }
    this.cache.delete(path)
  }
}
