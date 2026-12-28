import { POST as loginRoute } from '@/app/api/auth/login/route'
import { hashPassword } from '@/src/lib/password'
import { loginThrottle } from '@/src/lib/rate-limit'
import type { StoredUser } from '@/src/lib/schemas'
import { serializeJson } from '@/src/lib/store/files'
import { setFileTransportForTests } from '@/src/lib/store'
import type { User } from '@/lib/workspace/types'
import { FakeGitHubServer, createTransport, gitBlobSha } from './fake-github'

export const APP_ORIGIN = 'https://lab.runs-on.dev'
export const API_BASE = `${APP_ORIGIN}/api`
export const TEST_PAT = 'test-github-pat-value'
export const TEST_SESSION_SECRET = 'test-session-secret-0123456789-abcdefghijklmnopqrstuvwxyz'

export function resetServerState(): FakeGitHubServer {
  const github = new FakeGitHubServer()
  setFileTransportForTests(createTransport(github))
  loginThrottle.clear()
  return github
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  cookie?: string
  body?: unknown
  /** undefined = default APP_ORIGIN on mutations; null = omit Origin entirely. */
  origin?: string | null
  headers?: Record<string, string>
}

export function apiRequest(path: string, options: ApiRequestOptions = {}): Request {
  const method = options.method ?? 'GET'
  const headers = new Headers(options.headers ?? {})
  if (options.cookie) headers.set('Cookie', options.cookie)
  if (method !== 'GET' && options.origin !== null) headers.set('Origin', options.origin ?? APP_ORIGIN)
  let body: string | undefined
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(options.body)
  }
  return new Request(`${API_BASE}${path}`, { method, headers, body })
}

export function routeContext(id: string) {
  return { params: Promise.resolve({ id }) }
}

export function setCookieHeader(response: Response): string {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] }
  const list = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : []
  const match = list.find((value) => value.trim().startsWith('todo_session='))
  if (match) return match
  const single = response.headers.get('set-cookie') ?? ''
  return single.trim().startsWith('todo_session=') ? single : ''
}

export function cookieFrom(response: Response): string {
  return setCookieHeader(response).split(';')[0] ?? ''
}

export interface LoginResult {
  response: Response
  text: string
  cookie: string
  user?: User
  error?: string
}

export async function loginWithPassword(username: string, password: string): Promise<LoginResult> {
  const response = await loginRoute(apiRequest('/auth/login', { method: 'POST', body: { username, password } }))
  const text = await response.text()
  let parsed: { user?: User; error?: string } = {}
  try {
    parsed = JSON.parse(text) as { user?: User; error?: string }
  } catch {
    parsed = {}
  }
  return { response, text, cookie: cookieFrom(response), user: parsed.user, error: parsed.error }
}

export interface SeedUserInput {
  id: string
  username: string
  password: string
  role?: 'admin' | 'user'
  status?: 'active' | 'disabled'
  mustChangePassword?: boolean
  sessionVersion?: number
}

/** Writes users.json with real scrypt hashes, plus empty schema/index bootstrap files. */
export async function seedUsers(github: FakeGitHubServer, inputs: SeedUserInput[]): Promise<StoredUser[]> {
  const now = new Date().toISOString()
  const users: StoredUser[] = []
  for (const input of inputs) {
    const password = await hashPassword(input.password)
    users.push({
      id: input.id,
      username: input.username,
      displayName: input.username.charAt(0).toUpperCase() + input.username.slice(1),
      role: input.role ?? 'user',
      status: input.status ?? 'active',
      mustChangePassword: input.mustChangePassword ?? false,
      sessionVersion: input.sessionVersion ?? 1,
      ...password,
      createdAt: now,
      updatedAt: now,
    })
  }
  github.putFile('users.json', serializeJson({ schemaVersion: 1, users }))
  if (!github.getFile('metadata/schema-version.json')) {
    github.putFile('metadata/schema-version.json', serializeJson({ schemaVersion: 1, updatedAt: now }))
  }
  if (!github.getFile('boards/index.json')) {
    github.putFile('boards/index.json', serializeJson({ schemaVersion: 1, boards: [] }))
  }
  return users
}

export interface SeedBoardInput {
  id: string
  title?: string
  ownerId: string
  accent?: string
  shares?: Array<{ userId: string; role: 'editor' | 'viewer' }>
  tasks?: unknown[]
}

export interface SeedBoardResult {
  sha: string
  content: string
  columns: Array<{ id: string; title: string; isDone: boolean }>
}

/** Writes a schema-valid board file and upserts its boards/index.json entry. */
export function seedBoard(github: FakeGitHubServer, input: SeedBoardInput): SeedBoardResult {
  const now = new Date().toISOString()
  const accent = input.accent ?? 'terracotta'
  const shares = input.shares ?? []
  const columns = [
    { id: `${input.id}-backlog`, title: 'Backlog', isDone: false },
    { id: `${input.id}-todo`, title: 'Todo', isDone: false },
    { id: `${input.id}-done`, title: 'Done', isDone: true },
  ]
  const board = {
    schemaVersion: 1,
    id: input.id,
    title: input.title ?? `Board ${input.id}`,
    ownerId: input.ownerId,
    createdAt: now,
    updatedAt: now,
    updatedBy: input.ownerId,
    accent,
    shares,
    columns,
    tasks: input.tasks ?? [],
  }
  const content = serializeJson(board)
  const saved = github.putFile(`boards/${input.id}.json`, content)

  let index: { schemaVersion: number; boards: Array<Record<string, unknown>> } = { schemaVersion: 1, boards: [] }
  const indexFile = github.getFile('boards/index.json')
  if (indexFile) {
    try {
      index = JSON.parse(indexFile.content) as typeof index
    } catch {
      index = { schemaVersion: 1, boards: [] }
    }
  }
  const entry = {
    id: board.id,
    title: board.title,
    ownerId: board.ownerId,
    accent: board.accent,
    createdAt: board.createdAt,
    updatedAt: board.updatedAt,
    updatedBy: board.updatedBy,
    shares: board.shares,
  }
  const remaining = index.boards.filter((candidate) => candidate.id !== board.id)
  github.putFile('boards/index.json', serializeJson({ schemaVersion: 1, boards: [...remaining, entry] }))

  return { sha: saved.sha, content, columns }
}

export function fileSha(github: FakeGitHubServer, path: string): string {
  const file = github.getFile(path)
  if (!file) throw new Error(`Missing fake file ${path}`)
  return file.sha
}

export function fileContent(github: FakeGitHubServer, path: string): string {
  const file = github.getFile(path)
  if (!file) throw new Error(`Missing fake file ${path}`)
  return file.content
}

export class RequestCapture {
  status = 0
  text = ''
  json: Record<string, unknown> = {}
  headers!: Headers

  static async from(response: Response): Promise<RequestCapture> {
    const capture = new RequestCapture()
    capture.status = response.status
    capture.headers = response.headers
    capture.text = await response.text()
    try {
      capture.json = capture.text ? (JSON.parse(capture.text) as Record<string, unknown>) : {}
    } catch {
      capture.json = {}
    }
    return capture
  }
}

export { gitBlobSha }
