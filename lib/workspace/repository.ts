import type {
  BoardAccent,
  BoardMode,
  BoardShare,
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

export interface BoardExportPayload {
  filename: string
  content: string
  format: 'json' | 'markdown'
}

export type StorageMode = 'r2' | 'github' | 'local' | 'unconfigured'

export interface WorkspaceStatus {
  storage: StorageMode
  backend?: StorageMode
  configured: boolean
  missing: string[]
  devLogin: { username: string; password: string } | null
}

/**
 * The single boundary between the workspace UI and its data.
 *
 * The production implementation talks to the Next.js API routes, which persist
 * to a private GitHub repository through the Contents API. Components only call
 * these methods and never read or write storage directly.
 */
export interface WorkspaceRepository {
  // Deployment status
  getStatus(): Promise<WorkspaceStatus>

  // Session
  getSession(): Promise<User | null>
  signIn(username: string, password: string): Promise<User>
  signOut(): Promise<void>
  changePassword(currentPassword: string, newPassword: string): Promise<User>

  // User administration
  listUsers(): Promise<User[]>
  createUser(input: CreateUserInput): Promise<User>
  resetUserPassword(userId: string, temporaryPassword: string): Promise<void>
  setUserStatus(userId: string, status: UserStatus): Promise<User>

  // Boards
  listBoards(): Promise<BoardSummary[]>
  getBoard(boardId: string): Promise<BoardWithTasks>
  exportBoard(boardId: string, format: 'json' | 'markdown'): Promise<BoardExportPayload>
  createBoard(title: string, accent?: BoardAccent, mode?: BoardMode): Promise<BoardWithTasks>
  renameBoard(
    boardId: string,
    title: string,
    accent?: BoardAccent,
    mode?: BoardMode,
    hideAdminsFromMembers?: boolean,
  ): Promise<BoardWithTasks>
  setBoardMode(boardId: string, mode: BoardMode): Promise<BoardWithTasks>
  setBoardHideAdmins(boardId: string, hideAdminsFromMembers: boolean): Promise<BoardWithTasks>
  deleteBoard(boardId: string): Promise<void>
  setBoardShares(boardId: string, shares: BoardShare[]): Promise<BoardWithTasks>

  // Columns
  addColumn(boardId: string, title: string): Promise<BoardWithTasks>
  renameColumn(boardId: string, columnId: string, title: string): Promise<BoardWithTasks>
  moveColumn(boardId: string, columnId: string, direction: -1 | 1): Promise<BoardWithTasks>
  deleteColumn(boardId: string, columnId: string, moveTasksTo: string | null): Promise<BoardWithTasks>

  // Tasks
  createTask(input: CreateTaskInput): Promise<{ board: BoardWithTasks; task: Task }>
  updateTask(boardId: string, taskId: string, patch: TaskPatch): Promise<BoardWithTasks>
  deleteTask(boardId: string, taskId: string): Promise<BoardWithTasks>
  moveTask(boardId: string, taskId: string, target: { columnId: string; index: number }): Promise<BoardWithTasks>
  setTaskCompleted(boardId: string, taskId: string, completed: boolean): Promise<BoardWithTasks>

  // Focus
  /** Adds elapsed focus time to a task; totals are incremented, never overwritten. */
  logFocusSession(
    boardId: string,
    taskId: string,
    input: { addedSeconds: number; completedPomodoros: number },
  ): Promise<BoardWithTasks>
  toggleTodayFocus(boardId: string, taskId: string, isTodayFocus: boolean): Promise<BoardWithTasks>
  /** Timeblocks a task on one local day. `scheduledStartMinute` is minutes from midnight. */
  scheduleTask(boardId: string, taskId: string, schedule: TaskSchedule): Promise<BoardWithTasks>
  /** Removes a task's Day Runway timeblock fields. */
  clearSchedule(boardId: string, taskId: string): Promise<BoardWithTasks>

  // Cross-board today
  getToday(input?: { day?: string; tzOffset?: number }): Promise<TodayPayload>
}
