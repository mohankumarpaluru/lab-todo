import { resolveBoardMode } from './board-ops'
import { WorkspaceConflictError, WorkspaceError } from './errors'
import type { BoardExportPayload, WorkspaceRepository, WorkspaceStatus } from './repository'
import type {
  BoardAccent,
  BoardAccess,
  BoardMode,
  BoardShare,
  BoardSizeWarning,
  BoardSummary,
  BoardWithTasks,
  CreateTaskInput,
  CreateUserInput,
  Task,
  TaskPatch,
  TaskSchedule,
  TodayPayload,
  User,
  UserStatus,
} from './types'

/** Raw path prefix; Next.js basePath is not applied to raw fetch() calls. */
export const API_BASE_PATH = '/todo/api'

interface BoardPayload {
  board: BoardWithTasks
  sha: string
  access?: BoardAccess
  sizeWarning?: BoardSizeWarning | null
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
  headers?: Record<string, string>
}

export interface ApiRepositoryOptions {
  baseUrl?: string
  fetchImpl?: typeof fetch
  timeoutMs?: number
  getRetryDelaysMs?: number[]
  reconcileDelayMs?: number
  random?: () => number
  isOnline?: () => boolean
}

const DEFAULT_TIMEOUT_MS = 12_000
const DEFAULT_GET_RETRY_DELAYS_MS = [350, 1000]
const DEFAULT_RECONCILE_DELAY_MS = 400
const RETRYABLE_HTTP_STATUSES = new Set([429, 502, 503, 504])

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve()
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, idx) => sameValue(item, b[idx]))
  }
  return false
}

/**
 * Verifies whether a dropped board mutation actually landed server-side.
 * Always requires `latestSha !== previousSha` so an unchanged file can never
 * produce a false positive match.
 */
export function didMutationLand(input: {
  previousBoard: BoardWithTasks | undefined
  previousSha: string | undefined
  latestBoard: BoardWithTasks
  latestSha: string
  op?: Record<string, unknown>
  patchBody?: Record<string, unknown>
}): { landed: boolean; task?: Task } {
  const { previousBoard, previousSha, latestBoard, latestSha, op, patchBody } = input
  if (!previousSha || !latestSha || latestSha === previousSha) return { landed: false }

  if (patchBody) {
    if (typeof patchBody.title === 'string' && latestBoard.title !== patchBody.title) return { landed: false }
    if (typeof patchBody.accent === 'string' && latestBoard.accent !== patchBody.accent) return { landed: false }
    if (typeof patchBody.mode === 'string' && resolveBoardMode(latestBoard) !== patchBody.mode) return { landed: false }
    if (
      typeof patchBody.hideAdminsFromMembers === 'boolean' &&
      Boolean(latestBoard.hideAdminsFromMembers) !== patchBody.hideAdminsFromMembers
    ) {
      return { landed: false }
    }
    if (Array.isArray(patchBody.shares)) {
      const target = JSON.stringify(patchBody.shares)
      const actual = JSON.stringify(latestBoard.shares.map((s) => ({ userId: s.userId, role: s.role })))
      if (target !== actual) return { landed: false }
    }
    return { landed: true }
  }

  if (!op || !previousBoard) return { landed: false }
  const type = op.type

  if (type === 'task.create') {
    const prevIds = new Set(previousBoard.tasks.map((t) => t.id))
    const match = latestBoard.tasks.find(
      (t) => !prevIds.has(t.id) && t.title === op.title && t.columnId === op.columnId,
    )
    if (!match) return { landed: false }
    const canAssign = latestBoard.canAssignTasks ?? latestBoard.shares.length > 0
    if (
      resolveBoardMode(latestBoard) === 'team' &&
      canAssign &&
      op.assigneeId !== undefined &&
      (match.assigneeId ?? null) !== (op.assigneeId ?? null)
    ) {
      return { landed: false }
    }
    return { landed: true, task: match }
  }

  if (type === 'task.delete') {
    const existed = previousBoard.tasks.some((t) => t.id === op.taskId)
    const gone = !latestBoard.tasks.some((t) => t.id === op.taskId)
    return { landed: existed && gone }
  }

  if (type === 'task.update') {
    const task = latestBoard.tasks.find((t) => t.id === op.taskId)
    const patch = (op.patch ?? {}) as Record<string, unknown>
    if (!task) return { landed: false }
    for (const [key, value] of Object.entries(patch)) {
      const actual = (task as unknown as Record<string, unknown>)[key]
      if (key === 'assigneeId') {
        if ((actual ?? null) !== (value ?? null)) return { landed: false }
        continue
      }
      if (!sameValue(actual, value)) return { landed: false }
    }
    return { landed: true, task }
  }

  if (type === 'task.move') {
    const task = latestBoard.tasks.find((t) => t.id === op.taskId)
    if (!task || task.columnId !== op.columnId) return { landed: false }
    const colTasks = latestBoard.tasks.filter((t) => t.columnId === op.columnId)
    const expectedIdx = Math.max(0, Math.min(Number(op.index ?? 0), colTasks.length - 1))
    return { landed: colTasks[expectedIdx]?.id === op.taskId, task }
  }

  if (type === 'task.setCompleted') {
    const task = latestBoard.tasks.find((t) => t.id === op.taskId)
    return task && task.completed === op.completed ? { landed: true, task } : { landed: false }
  }

  if (type === 'toggleTodayFocus') {
    const task = latestBoard.tasks.find((t) => t.id === op.taskId)
    return task && task.isTodayFocus === op.isTodayFocus ? { landed: true, task } : { landed: false }
  }

  if (type === 'scheduleTask') {
    const task = latestBoard.tasks.find((t) => t.id === op.taskId)
    if (!task) return { landed: false }
    const match =
      task.scheduledDate === op.scheduledDate &&
      task.scheduledStartMinute === op.scheduledStartMinute &&
      task.scheduledDurationMinutes === op.scheduledDurationMinutes
    return match ? { landed: true, task } : { landed: false }
  }

  if (type === 'clearSchedule') {
    const task = latestBoard.tasks.find((t) => t.id === op.taskId)
    if (!task) return { landed: false }
    const cleared = !task.scheduledDate && task.scheduledStartMinute == null && task.scheduledDurationMinutes == null
    return cleared ? { landed: true, task } : { landed: false }
  }

  if (type === 'logFocusSession') {
    const prevTask = previousBoard.tasks.find((t) => t.id === op.taskId)
    const nextTask = latestBoard.tasks.find((t) => t.id === op.taskId)
    if (!prevTask || !nextTask) return { landed: false }
    const secOk = (nextTask.timeSpentSeconds ?? 0) >= (prevTask.timeSpentSeconds ?? 0) + Number(op.addedSeconds ?? 0)
    const pomoOk =
      (nextTask.pomodoroCount ?? 0) >= (prevTask.pomodoroCount ?? 0) + Number(op.completedPomodoros ?? 0)
    return secOk && pomoOk ? { landed: true, task: nextTask } : { landed: false }
  }

  if (type === 'column.add') {
    const prevIds = new Set(previousBoard.columns.map((c) => c.id))
    return { landed: latestBoard.columns.some((c) => !prevIds.has(c.id) && c.title === op.title) }
  }

  if (type === 'column.rename') {
    return { landed: latestBoard.columns.some((c) => c.id === op.columnId && c.title === op.title) }
  }

  if (type === 'column.delete') {
    return {
      landed:
        previousBoard.columns.some((c) => c.id === op.columnId) &&
        !latestBoard.columns.some((c) => c.id === op.columnId),
    }
  }

  if (type === 'column.move') {
    const prevIdx = previousBoard.columns.findIndex((c) => c.id === op.columnId)
    const nextIdx = latestBoard.columns.findIndex((c) => c.id === op.columnId)
    return { landed: prevIdx >= 0 && nextIdx >= 0 && prevIdx !== nextIdx }
  }

  return { landed: false }
}

function prettyError(data: Record<string, unknown> | null, status: number): string {
  if (data && typeof data.error === 'string' && data.error) return data.error
  if (data && typeof data.message === 'string' && data.message) return data.message
  if (status === 401) return 'Sign in to continue.'
  if (status === 403) return 'You don’t have access to do that.'
  return `Request failed (${status})`
}

function readDevLogin(value: unknown): WorkspaceStatus['devLogin'] {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (typeof record.username !== 'string' || typeof record.password !== 'string') return null
  return { username: record.username, password: record.password }
}

/**
 * Browser implementation of WorkspaceRepository backed by the /todo/api routes.
 *
 * Every board carries a sha (the GitHub file revision the client last loaded).
 * Reads and mutations are queued per board so rapid edits chain each returned
 * sha into the next request instead of conflicting with themselves. A 409 from
 * the server surfaces as WorkspaceConflictError with the latest board attached.
 */
export class ApiWorkspaceRepository implements WorkspaceRepository {
  private readonly baseUrl: string
  private readonly fetchImpl: typeof fetch
  private readonly timeoutMs: number
  private readonly getRetryDelaysMs: number[]
  private readonly reconcileDelayMs: number
  private readonly random: () => number
  private readonly isOnline: () => boolean
  private readonly shas = new Map<string, string>()
  private readonly etags = new Map<string, string>()
  private readonly boards = new Map<string, BoardWithTasks>()
  private readonly queues = new Map<string, Promise<void>>()

  constructor(options: ApiRepositoryOptions = {}) {
    this.baseUrl = (options.baseUrl ?? API_BASE_PATH).replace(/\/+$/, '')
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init))
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.getRetryDelaysMs = options.getRetryDelaysMs ?? DEFAULT_GET_RETRY_DELAYS_MS
    this.reconcileDelayMs = options.reconcileDelayMs ?? DEFAULT_RECONCILE_DELAY_MS
    this.random = options.random ?? Math.random
    this.isOnline = options.isOnline ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false))
  }

  // ----------------------------------------------------------------- transport

  private networkError(isTimeout: boolean): WorkspaceError {
    if (!this.isOnline()) {
      return new WorkspaceError('You appear to be offline. Check your connection and try again.', {
        status: 0,
        code: 'network',
      })
    }
    if (isTimeout) {
      return new WorkspaceError('Connection timed out — check your proxy or try again.', {
        status: 0,
        code: 'network',
      })
    }
    return new WorkspaceError('Connection interrupted (proxy or timeout) — please retry.', {
      status: 0,
      code: 'network',
    })
  }

  private async sendOnce(path: string, options: RequestOptions = {}): Promise<Response> {
    const headers: Record<string, string> = { Accept: 'application/json', ...(options.headers ?? {}) }
    let body: string | undefined
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(options.body)
    }

    const controller = new AbortController()
    let timedOut = false
    const timer =
      this.timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true
            controller.abort()
          }, this.timeoutMs)
        : null

    try {
      return await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: options.method ?? 'GET',
        headers,
        body,
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
      })
    } catch (error) {
      const aborted = timedOut || (error instanceof Error && error.name === 'AbortError')
      throw this.networkError(aborted)
    } finally {
      if (timer !== null) clearTimeout(timer)
    }
  }

  private async send(path: string, options: RequestOptions = {}): Promise<Response> {
    const method = options.method ?? 'GET'
    if (method !== 'GET') return this.sendOnce(path, options)

    const delays = this.getRetryDelaysMs
    let lastError: unknown = null
    for (let attempt = 0; attempt <= delays.length; attempt += 1) {
      try {
        const res = await this.sendOnce(path, options)
        if (!RETRYABLE_HTTP_STATUSES.has(res.status) || attempt === delays.length) {
          return res
        }
      } catch (error) {
        lastError = error
        if (attempt === delays.length) throw error
      }
      const base = delays[attempt]
      const jittered = Math.round(base * (0.75 + this.random() * 0.5))
      await sleep(jittered)
    }
    throw lastError instanceof WorkspaceError ? lastError : this.networkError(false)
  }

  private static async readBody(res: Response): Promise<Record<string, unknown> | null> {
    const text = await res.text().catch(() => '')
    if (!text) return null
    try {
      const parsed = JSON.parse(text) as unknown
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
    } catch {
      return null
    }
  }

  private acceptBoard(payload: BoardPayload, etagHeader?: string | null): BoardWithTasks {
    const board: BoardWithTasks = {
      ...payload.board,
      ...(payload.access ? { access: payload.access } : null),
      sizeWarning: payload.sizeWarning ?? payload.board.sizeWarning ?? null,
    }
    this.shas.set(board.id, payload.sha)
    if (etagHeader) this.etags.set(board.id, etagHeader.trim().replace(/^W\//, '').replace(/^"|"$/g, ''))
    else this.etags.delete(board.id)
    this.boards.set(board.id, board)
    return board
  }

  private async handle(res: Response): Promise<Record<string, unknown> | null> {
    if (res.status === 304) return null
    const data = await ApiWorkspaceRepository.readBody(res)
    if (res.ok) return data ?? {}
    const message = prettyError(data, res.status)

    if (
      res.status === 409 &&
      data &&
      typeof data.sha === 'string' &&
      data.board &&
      typeof data.board === 'object'
    ) {
      const board = this.acceptBoard(data as unknown as BoardPayload)
      throw new WorkspaceConflictError(message, { board, sha: data.sha })
    }

    throw new WorkspaceError(message, {
      status: res.status,
      code: typeof data?.code === 'string' ? data.code : undefined,
    })
  }

  /** Serializes work per board: each task starts only after the previous one settles. */
  private enqueue<T>(boardId: string, task: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(boardId) ?? Promise.resolve()
    const run = previous.then(task, task)
    this.queues.set(
      boardId,
      run.then(
        () => undefined,
        () => undefined,
      ),
    )
    return run
  }

  // -------------------------------------------------------------------- status

  async getStatus(): Promise<WorkspaceStatus> {
    const res = await this.send('/status')
    const data = await this.handle(res)
    const storage =
      data?.storage === 'r2' || data?.storage === 'github' || data?.storage === 'local' ? data.storage : 'unconfigured'
    const backend =
      data?.backend === 'r2' || data?.backend === 'github' || data?.backend === 'local' ? data.backend : storage
    return {
      storage,
      backend,
      configured: Boolean(data?.configured),
      missing: Array.isArray(data?.missing)
        ? (data.missing as unknown[]).filter((value): value is string => typeof value === 'string')
        : [],
      devLogin: readDevLogin(data?.devLogin),
    }
  }

  // ------------------------------------------------------------------- session

  async getSession(): Promise<User | null> {
    const res = await this.send('/auth/session')
    if (res.status === 401 || res.status === 503) return null
    const data = await this.handle(res)
    return (data?.user as User | undefined) ?? null
  }

  async signIn(username: string, password: string): Promise<User> {
    const res = await this.send('/auth/login', { method: 'POST', body: { username, password } })
    const data = await this.handle(res)
    if (!data?.user) throw new WorkspaceError('Sign in failed.')
    return data.user as User
  }

  async signOut(): Promise<void> {
    const res = await this.send('/auth/logout', { method: 'POST', body: {} })
    await this.handle(res)
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<User> {
    const res = await this.send('/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } })
    const data = await this.handle(res)
    if (!data?.user) throw new WorkspaceError('Your password could not be changed.')
    return data.user as User
  }

  // --------------------------------------------------------- user administration

  async listUsers(): Promise<User[]> {
    const res = await this.send('/users')
    const data = await this.handle(res)
    return Array.isArray(data?.users) ? (data.users as User[]) : []
  }

  async createUser(input: CreateUserInput): Promise<User> {
    const res = await this.send('/users', { method: 'POST', body: input })
    const data = await this.handle(res)
    if (!data?.user) throw new WorkspaceError('That user could not be created.')
    return data.user as User
  }

  async resetUserPassword(userId: string, temporaryPassword: string): Promise<void> {
    const res = await this.send(`/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: { temporaryPassword },
    })
    await this.handle(res)
  }

  async setUserStatus(userId: string, status: UserStatus): Promise<User> {
    const res = await this.send(`/users/${encodeURIComponent(userId)}`, { method: 'PATCH', body: { status } })
    const data = await this.handle(res)
    if (!data?.user) throw new WorkspaceError('That user could not be updated.')
    return data.user as User
  }

  // -------------------------------------------------------------------- boards

  async listBoards(): Promise<BoardSummary[]> {
    const res = await this.send('/boards')
    const data = await this.handle(res)
    if (data?.shas && typeof data.shas === 'object') {
      for (const [boardId, sha] of Object.entries(data.shas as Record<string, unknown>)) {
        if (typeof sha === 'string') this.shas.set(boardId, sha)
      }
    }
    return Array.isArray(data?.boards) ? (data.boards as BoardSummary[]) : []
  }

  private async fetchBoard(
    boardId: string,
    ifNoneMatch?: string,
  ): Promise<{ notModified: true } | { notModified: false; board: BoardWithTasks }> {
    const res = await this.send(`/boards/${encodeURIComponent(boardId)}`, {
      headers: ifNoneMatch ? { 'If-None-Match': `"${ifNoneMatch}"` } : undefined,
    })
    if (res.status === 304) return { notModified: true }
    const data = await this.handle(res)
    if (!data || !data.board || typeof data.sha !== 'string') {
      throw new WorkspaceError('That board could not be loaded.')
    }
    return { notModified: false, board: this.acceptBoard(data as unknown as BoardPayload, res.headers.get('etag')) }
  }

  async getBoard(boardId: string): Promise<BoardWithTasks> {
    return this.enqueue(boardId, async () => {
      const knownEtag = this.etags.get(boardId)
      const cached = this.boards.get(boardId)
      if (knownEtag && cached) {
        const result = await this.fetchBoard(boardId, knownEtag)
        if (result.notModified) return this.boards.get(boardId) ?? cached
        return result.board
      }
      const result = await this.fetchBoard(boardId)
      if (result.notModified) throw new WorkspaceError('That board could not be loaded.')
      return result.board
    })
  }

  async exportBoard(boardId: string, format: 'json' | 'markdown'): Promise<BoardExportPayload> {
    const res = await this.send(`/boards/${encodeURIComponent(boardId)}/export?format=${format}`)
    const data = await this.handle(res)
    return {
      filename: typeof data?.filename === 'string' ? data.filename : 'board-export',
      content: typeof data?.content === 'string' ? data.content : '',
      format,
    }
  }

  async createBoard(title: string, accent?: BoardAccent, mode?: BoardMode): Promise<BoardWithTasks> {
    const res = await this.send('/boards', {
      method: 'POST',
      body: {
        title,
        ...(accent !== undefined ? { accent } : null),
        ...(mode !== undefined ? { mode } : null),
      },
    })
    const data = await this.handle(res)
    if (!data || !data.board || typeof data.sha !== 'string') {
      throw new WorkspaceError('That board could not be created.')
    }
    return this.acceptBoard(data as unknown as BoardPayload)
  }

  private async ensureSha(boardId: string): Promise<string> {
    const known = this.shas.get(boardId)
    if (known) return known
    const result = await this.fetchBoard(boardId)
    if (result.notModified) throw new WorkspaceError('That board could not be loaded.')
    const sha = this.shas.get(boardId)
    if (!sha) throw new WorkspaceError('That board could not be loaded.')
    return sha
  }

  /**
   * Runs a board request inside the per-board queue. The returned sha is
   * recorded *inside* the queued task so the next queued edit chains from it.
   */
  private async sendBoardRequest(
    boardId: string,
    path: string,
    method: 'PATCH' | 'POST' | 'DELETE',
    build: (expectedSha: string) => { body?: unknown; headers?: Record<string, string> },
    reconcile?: { op?: Record<string, unknown>; patchBody?: Record<string, unknown> },
  ): Promise<{ data: Record<string, unknown>; board: BoardWithTasks }> {
    return this.enqueue(boardId, async () => {
      const expectedSha = await this.ensureSha(boardId)
      const previousBoard = this.boards.get(boardId)
      const built = build(expectedSha)
      try {
        const res = await this.send(path, { method, body: built.body, headers: built.headers })
        const data = (await this.handle(res)) ?? {}
        const board = this.acceptBoardResponse(data)
        return { data, board }
      } catch (error) {
        // On a dropped write, never blind-retry. Wait briefly and re-fetch latest board
        // state once to see if the write landed (requiring sha to have advanced).
        if (error instanceof WorkspaceError && error.status === 0 && reconcile && (method === 'POST' || method === 'PATCH')) {
          await sleep(this.reconcileDelayMs)
          try {
            const verifyRes = await this.sendOnce(`/boards/${encodeURIComponent(boardId)}`)
            const verifyData = await this.handle(verifyRes)
            if (verifyData && verifyData.board && typeof verifyData.sha === 'string') {
              const latestBoard = this.acceptBoard(verifyData as unknown as BoardPayload, verifyRes.headers.get('etag'))
              const check = didMutationLand({
                previousBoard,
                previousSha: expectedSha,
                latestBoard,
                latestSha: verifyData.sha,
                op: reconcile.op,
                patchBody: reconcile.patchBody,
              })
              if (check.landed) {
                return {
                  data: { ...verifyData, ...(check.task ? { task: check.task } : null) },
                  board: latestBoard,
                }
              }
            }
          } catch {
            // Reconciliation read failed too; surface the original network error below.
          }
        }
        throw error
      }
    })
  }

  private acceptBoardResponse(data: Record<string, unknown>): BoardWithTasks {
    if (!data.board || typeof data.sha !== 'string') {
      throw new WorkspaceError('The server returned an unexpected response.')
    }
    return this.acceptBoard(data as unknown as BoardPayload)
  }

  async renameBoard(
    boardId: string,
    title: string,
    accent?: BoardAccent,
    mode?: BoardMode,
    hideAdminsFromMembers?: boolean,
  ): Promise<BoardWithTasks> {
    const patchBody = {
      title,
      ...(accent !== undefined ? { accent } : null),
      ...(mode !== undefined ? { mode } : null),
      ...(hideAdminsFromMembers !== undefined ? { hideAdminsFromMembers } : null),
    }
    const { board } = await this.sendBoardRequest(
      boardId,
      `/boards/${encodeURIComponent(boardId)}`,
      'PATCH',
      (expectedSha) => ({
        body: { expectedSha, ...patchBody },
      }),
      { patchBody },
    )
    return board
  }

  async setBoardMode(boardId: string, mode: BoardMode): Promise<BoardWithTasks> {
    const patchBody = { mode }
    const { board } = await this.sendBoardRequest(
      boardId,
      `/boards/${encodeURIComponent(boardId)}`,
      'PATCH',
      (expectedSha) => ({ body: { expectedSha, mode } }),
      { patchBody },
    )
    return board
  }

  async setBoardHideAdmins(boardId: string, hideAdminsFromMembers: boolean): Promise<BoardWithTasks> {
    const patchBody = { hideAdminsFromMembers }
    const { board } = await this.sendBoardRequest(
      boardId,
      `/boards/${encodeURIComponent(boardId)}`,
      'PATCH',
      (expectedSha) => ({ body: { expectedSha, hideAdminsFromMembers } }),
      { patchBody },
    )
    return board
  }

  async setBoardShares(boardId: string, shares: BoardShare[]): Promise<BoardWithTasks> {
    const patchBody = { shares }
    const { board } = await this.sendBoardRequest(
      boardId,
      `/boards/${encodeURIComponent(boardId)}`,
      'PATCH',
      (expectedSha) => ({ body: { expectedSha, shares } }),
      { patchBody },
    )
    return board
  }

  async deleteBoard(boardId: string): Promise<void> {
    await this.enqueue(boardId, async () => {
      const expectedSha = await this.ensureSha(boardId)
      const res = await this.send(`/boards/${encodeURIComponent(boardId)}`, {
        method: 'DELETE',
        headers: { 'x-expected-sha': expectedSha },
      })
      await this.handle(res)
      this.shas.delete(boardId)
      this.boards.delete(boardId)
    })
  }

  private async mutateOp(
    boardId: string,
    op: Record<string, unknown>,
  ): Promise<{ board: BoardWithTasks; data: Record<string, unknown> }> {
    return this.sendBoardRequest(
      boardId,
      `/boards/${encodeURIComponent(boardId)}/mutations`,
      'POST',
      (expectedSha) => ({ body: { expectedSha, op } }),
      { op },
    )
  }

  // ------------------------------------------------------------------- columns

  async addColumn(boardId: string, title: string): Promise<BoardWithTasks> {
    return (await this.mutateOp(boardId, { type: 'column.add', title })).board
  }

  async renameColumn(boardId: string, columnId: string, title: string): Promise<BoardWithTasks> {
    return (await this.mutateOp(boardId, { type: 'column.rename', columnId, title })).board
  }

  async moveColumn(boardId: string, columnId: string, direction: -1 | 1): Promise<BoardWithTasks> {
    return (await this.mutateOp(boardId, { type: 'column.move', columnId, direction })).board
  }

  async deleteColumn(boardId: string, columnId: string, moveTasksTo: string | null): Promise<BoardWithTasks> {
    return (await this.mutateOp(boardId, { type: 'column.delete', columnId, moveTasksTo })).board
  }

  // --------------------------------------------------------------------- tasks

  async createTask(input: CreateTaskInput): Promise<{ board: BoardWithTasks; task: Task }> {
    const { board, data } = await this.mutateOp(input.boardId, {
      type: 'task.create',
      columnId: input.columnId,
      title: input.title,
      ...(input.description !== undefined ? { description: input.description } : null),
      ...(input.priority !== undefined ? { priority: input.priority } : null),
      ...(input.tags !== undefined ? { tags: input.tags } : null),
      ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : null),
      ...(input.assigneeId !== undefined ? { assigneeId: input.assigneeId } : null),
    })
    const task = data.task as Task | undefined
    if (!task) throw new WorkspaceError('That task could not be created.')
    return { board, task }
  }

  async updateTask(boardId: string, taskId: string, patch: TaskPatch): Promise<BoardWithTasks> {
    return (await this.mutateOp(boardId, { type: 'task.update', taskId, patch })).board
  }

  async deleteTask(boardId: string, taskId: string): Promise<BoardWithTasks> {
    return (await this.mutateOp(boardId, { type: 'task.delete', taskId })).board
  }

  async moveTask(
    boardId: string,
    taskId: string,
    target: { columnId: string; index: number },
  ): Promise<BoardWithTasks> {
    return (
      await this.mutateOp(boardId, {
        type: 'task.move',
        taskId,
        columnId: target.columnId,
        index: target.index,
      })
    ).board
  }

  async setTaskCompleted(boardId: string, taskId: string, completed: boolean): Promise<BoardWithTasks> {
    return (await this.mutateOp(boardId, { type: 'task.setCompleted', taskId, completed })).board
  }

  // --------------------------------------------------------------------- focus

  async logFocusSession(
    boardId: string,
    taskId: string,
    input: { addedSeconds: number; completedPomodoros: number },
  ): Promise<BoardWithTasks> {
    return (
      await this.mutateOp(boardId, {
        type: 'logFocusSession',
        taskId,
        addedSeconds: input.addedSeconds,
        completedPomodoros: input.completedPomodoros,
      })
    ).board
  }

  async toggleTodayFocus(boardId: string, taskId: string, isTodayFocus: boolean): Promise<BoardWithTasks> {
    return (await this.mutateOp(boardId, { type: 'toggleTodayFocus', taskId, isTodayFocus })).board
  }

  async scheduleTask(boardId: string, taskId: string, schedule: TaskSchedule): Promise<BoardWithTasks> {
    return (
      await this.mutateOp(boardId, {
        type: 'scheduleTask',
        taskId,
        scheduledDate: schedule.scheduledDate,
        scheduledStartMinute: schedule.scheduledStartMinute,
        scheduledDurationMinutes: schedule.scheduledDurationMinutes,
      })
    ).board
  }

  async clearSchedule(boardId: string, taskId: string): Promise<BoardWithTasks> {
    return (await this.mutateOp(boardId, { type: 'clearSchedule', taskId })).board
  }

  // --------------------------------------------------------------------- today

  async getToday(input: { day?: string; tzOffset?: number } = {}): Promise<TodayPayload> {
    const params = new URLSearchParams()
    if (input.day) params.set('day', input.day)
    if (input.tzOffset !== undefined) params.set('tzOffset', String(input.tzOffset))
    const query = params.toString()
    const res = await this.send(`/today${query ? `?${query}` : ''}`)
    const data = await this.handle(res)
    const list = <T,>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])
    const focus = (data?.focus ?? {}) as Record<string, unknown>
    return {
      day: typeof data?.day === 'string' ? data.day : '',
      boards: list(data?.boards),
      tasks: list(data?.tasks),
      attachable: list(data?.attachable),
      searchable: Array.isArray(data?.searchable) ? (data.searchable as TodayPayload['searchable']) : undefined,
      completedToday: list(data?.completedToday),
      focus: {
        seconds: typeof focus.seconds === 'number' ? focus.seconds : 0,
        pomodoros: typeof focus.pomodoros === 'number' ? focus.pomodoros : 0,
        entries: list(focus.entries),
      },
    }
  }
}
