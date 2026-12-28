import { WorkspaceConflictError, WorkspaceError } from './errors'
import type { BoardExportPayload, WorkspaceRepository, WorkspaceStatus } from './repository'
import type {
  Board,
  BoardAccent,
  BoardAccess,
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
  private readonly shas = new Map<string, string>()
  private readonly etags = new Map<string, string>()
  private readonly boards = new Map<string, BoardWithTasks>()
  private readonly queues = new Map<string, Promise<void>>()

  constructor(options: ApiRepositoryOptions = {}) {
    this.baseUrl = (options.baseUrl ?? API_BASE_PATH).replace(/\/+$/, '')
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init))
  }

  // ----------------------------------------------------------------- transport

  private async send(path: string, options: RequestOptions = {}): Promise<Response> {
    const headers: Record<string, string> = { Accept: 'application/json', ...(options.headers ?? {}) }
    let body: string | undefined
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(options.body)
    }
    try {
      return await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: options.method ?? 'GET',
        headers,
        body,
        credentials: 'same-origin',
        cache: 'no-store',
      })
    } catch {
      throw new WorkspaceError('You appear to be offline. Check your connection and try again.', {
        status: 0,
        code: 'network',
      })
    }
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
    const storage = data?.storage === 'github' || data?.storage === 'local' ? data.storage : 'unconfigured'
    return {
      storage,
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

  async createBoard(title: string, accent?: BoardAccent): Promise<BoardWithTasks> {
    const res = await this.send('/boards', {
      method: 'POST',
      body: { title, ...(accent !== undefined ? { accent } : null) },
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
  ): Promise<{ data: Record<string, unknown>; board: BoardWithTasks }> {
    return this.enqueue(boardId, async () => {
      const expectedSha = await this.ensureSha(boardId)
      const built = build(expectedSha)
      const res = await this.send(path, { method, body: built.body, headers: built.headers })
      const data = (await this.handle(res)) ?? {}
      const board = this.acceptBoardResponse(data)
      return { data, board }
    })
  }

  private acceptBoardResponse(data: Record<string, unknown>): BoardWithTasks {
    if (!data.board || typeof data.sha !== 'string') {
      throw new WorkspaceError('The server returned an unexpected response.')
    }
    return this.acceptBoard(data as unknown as BoardPayload)
  }

  async renameBoard(boardId: string, title: string, accent?: BoardAccent): Promise<Board> {
    const { board } = await this.sendBoardRequest(
      boardId,
      `/boards/${encodeURIComponent(boardId)}`,
      'PATCH',
      (expectedSha) => ({
        body: { expectedSha, title, ...(accent !== undefined ? { accent } : null) },
      }),
    )
    return board
  }

  async setBoardShares(boardId: string, shares: BoardShare[]): Promise<Board> {
    const { board } = await this.sendBoardRequest(
      boardId,
      `/boards/${encodeURIComponent(boardId)}`,
      'PATCH',
      (expectedSha) => ({ body: { expectedSha, shares } }),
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
      completedToday: list(data?.completedToday),
      focus: {
        seconds: typeof focus.seconds === 'number' ? focus.seconds : 0,
        pomodoros: typeof focus.pomodoros === 'number' ? focus.pomodoros : 0,
        entries: list(focus.entries),
      },
    }
  }
}
