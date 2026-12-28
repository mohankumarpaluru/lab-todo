'use client'

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  addColumnInBoard,
  createId,
  deleteColumnInBoard,
  deleteTaskInBoard,
  logFocusSessionInBoard,
  moveColumnInBoard,
  moveTaskInBoard,
  renameColumnInBoard,
  restoreTaskInBoard,
  scheduleTaskInBoard,
  setCompletedInBoard,
  summarizeBoard,
  toggleTodayFocusInBoard,
  updateTaskInBoard,
} from '@/lib/workspace/board-ops'
import { todayISO } from '@/lib/workspace/dates'
import { WorkspaceConflictError, WorkspaceError } from '@/lib/workspace/errors'
import { EMPTY_FILTERS, type FilterState } from '@/lib/workspace/filters'
import { resolveOptimisticFailure } from '@/lib/workspace/optimistic'
import { BOARD_ACCESS_LABEL, permissionsFor, type Permissions } from '@/lib/workspace/permissions'
import type { WorkspaceStatus } from '@/lib/workspace/repository'
import { getRepository } from '@/lib/workspace/repository-instance'
import type {
  BoardAccent,
  BoardShare,
  BoardSummary,
  BoardViewMode,
  BoardWithTasks,
  CreateTaskInput,
  CreateUserInput,
  Task,
  TaskPatch,
  TaskSchedule,
  TodayPayload,
  User,
  UserStatus,
} from '@/lib/workspace/types'

/** The app is mounted under basePath /todo; client history and links include it. */
export const APP_BASE_PATH = '/todo'

export type Route =
  | { name: 'login' }
  | { name: 'dashboard' }
  | { name: 'today' }
  | { name: 'board'; boardId: string }
  | { name: 'users' }

/** The dock's soft-delete undo state: rendered by the dock with a hairline countdown. */
export interface UndoBar {
  id: string
  message: string
  durationMs: number
}

export type SyncState = 'saved' | 'saving'

export interface Toast {
  id: string
  message: string
  detail?: string
  tone?: 'default' | 'danger'
  actionLabel?: string
  onAction?: () => void
  duration: number
}

export function routeToPath(route: Route): string {
  switch (route.name) {
    case 'login':
      return `${APP_BASE_PATH}/login`
    case 'today':
      return `${APP_BASE_PATH}/today`
    case 'board':
      return `${APP_BASE_PATH}/boards/${encodeURIComponent(route.boardId)}`
    case 'users':
      return `${APP_BASE_PATH}/admin/users`
    default:
      return APP_BASE_PATH
  }
}

export function routeFromPath(pathname: string): Route {
  let path = pathname.replace(/\/+$/, '') || '/'
  if (path === APP_BASE_PATH) path = '/'
  else if (path.startsWith(`${APP_BASE_PATH}/`)) path = path.slice(APP_BASE_PATH.length)

  if (path === '/login') return { name: 'login' }
  if (path === '/today') return { name: 'today' }
  if (path === '/admin/users') return { name: 'users' }
  const match = path.match(/^\/boards\/([^/]+)$/)
  if (match) return { name: 'board', boardId: decodeURIComponent(match[1]) }
  return { name: 'dashboard' }
}

const UNDO_WINDOW_MS = 5000
const CONFLICT_TOAST = 'Updated elsewhere—loaded latest board'

interface PendingDelete {
  boardId: string
  task: Task
  toastId: string
  timer: ReturnType<typeof setTimeout>
}

export interface WorkspaceContextValue {
  ready: boolean
  status: WorkspaceStatus | null
  route: Route
  navigate: (route: Route) => void
  goBackToBoards: () => void

  session: User | null
  signIn: (username: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>

  roleLabel: string
  permissions: Permissions

  users: User[]
  refreshUsers: () => Promise<void>
  createUser: (input: CreateUserInput) => Promise<User>
  resetUserPassword: (userId: string, temporaryPassword: string) => Promise<void>
  setUserStatus: (userId: string, status: UserStatus) => Promise<void>

  boards: BoardSummary[]
  refreshBoards: () => Promise<void>

  today: TodayPayload | null
  todayLoading: boolean
  refreshToday: () => Promise<void>

  board: BoardWithTasks | null
  boardLoading: boolean
  refreshBoard: () => Promise<void>
  refreshAll: () => Promise<void>
  refreshing: boolean

  viewMode: BoardViewMode
  setViewMode: (mode: BoardViewMode) => void
  filters: FilterState
  setFilters: (updater: FilterState | ((previous: FilterState) => FilterState)) => void
  clearFilters: () => void

  syncState: SyncState
  activeTaskId: string | null
  activeTask: Task | null
  openTask: (taskId: string) => void
  closeTask: () => void
  quickAdd: { tick: number; columnId: string | null }
  requestQuickAdd: (columnId?: string) => void

  createTask: (input: CreateTaskInput) => Promise<Task | null>
  updateTask: (boardId: string, taskId: string, patch: TaskPatch) => Promise<void>
  moveTask: (boardId: string, taskId: string, target: { columnId: string; index: number }) => Promise<void>
  setTaskCompleted: (boardId: string, taskId: string, completed: boolean) => Promise<void>
  /** Works on any accessible board, including one that is not the open board. */
  setTaskCompletedAnywhere: (boardId: string, taskId: string, completed: boolean) => Promise<void>
  deleteTask: (boardId: string, taskId: string) => void

  logFocusSession: (
    boardId: string,
    taskId: string,
    input: { addedSeconds: number; completedPomodoros: number },
  ) => Promise<void>
  toggleTodayFocus: (boardId: string, taskId: string, isTodayFocus: boolean) => Promise<void>
  scheduleTask: (boardId: string, taskId: string, schedule: TaskSchedule) => Promise<void>

  triageOpen: boolean
  openTriage: () => void
  closeTriage: () => void

  addColumn: (boardId: string, title: string) => Promise<void>
  renameColumn: (boardId: string, columnId: string, title: string) => Promise<void>
  moveColumn: (boardId: string, columnId: string, direction: -1 | 1) => Promise<void>
  deleteColumn: (boardId: string, columnId: string, moveTasksTo: string | null) => Promise<void>

  createBoard: (title: string, accent?: BoardAccent) => Promise<string>
  renameBoard: (boardId: string, title: string, accent?: BoardAccent) => Promise<void>
  deleteBoard: (boardId: string) => Promise<void>
  setShares: (boardId: string, shares: BoardShare[]) => Promise<void>

  toasts: Toast[]
  pushToast: (toast: Omit<Toast, 'id' | 'duration'> & { id?: string; duration?: number }) => void
  dismissToast: (id: string) => void

  undoBar: UndoBar | null
  undoPendingDelete: () => void
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null)

export function useWorkspace(): WorkspaceContextValue {
  const value = useContext(WorkspaceContext)
  if (!value) throw new Error('useWorkspace must be used inside WorkspaceProvider')
  return value
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [status, setStatus] = useState<WorkspaceStatus | null>(null)
  const [route, setRoute] = useState<Route>({ name: 'dashboard' })
  const [session, setSession] = useState<User | null>(null)
  const [users, setUsers] = useState<User[]>([])
  const [boards, setBoards] = useState<BoardSummary[]>([])
  const [today, setToday] = useState<TodayPayload | null>(null)
  const [todayLoading, setTodayLoading] = useState(false)
  const [board, setBoard] = useState<BoardWithTasks | null>(null)
  const [boardLoading, setBoardLoading] = useState(false)
  const [viewMode, setViewMode] = useState<BoardViewMode>('kanban')
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS)
  const [syncState, setSyncState] = useState<SyncState>('saved')
  const [refreshing, setRefreshing] = useState(false)
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null)
  const [quickAdd, setQuickAdd] = useState<{ tick: number; columnId: string | null }>({ tick: 0, columnId: null })
  const [toasts, setToasts] = useState<Toast[]>([])
  const [undoBar, setUndoBar] = useState<UndoBar | null>(null)
  const [triageOpen, setTriageOpen] = useState(false)

  const sessionRef = useRef<User | null>(null)
  const routeRef = useRef<Route>({ name: 'dashboard' })
  const boardRef = useRef<BoardWithTasks | null>(null)
  const confirmedBoardRef = useRef<BoardWithTasks | null>(null)
  const boardsRef = useRef<BoardSummary[]>([])
  const usersRef = useRef<User[]>([])
  const todayRef = useRef<TodayPayload | null>(null)
  const boardSeq = useRef(0)
  const pendingWrites = useRef(0)
  const pendingDelete = useRef<PendingDelete | null>(null)

  // ---------------------------------------------------------------- primitives

  function setSessionState(next: User | null) {
    sessionRef.current = next
    setSession(next)
  }

  function setBoardsState(next: BoardSummary[]) {
    boardsRef.current = next
    setBoards(next)
  }

  function setUsersState(next: User[]) {
    usersRef.current = next
    setUsers(next)
  }

  function setBoardState(next: BoardWithTasks | null) {
    boardRef.current = next
    setBoard(next)
  }

  function setRouteState(next: Route) {
    routeRef.current = next
    setRoute(next)
  }

  function actorId(): string {
    return sessionRef.current?.id ?? 'unknown'
  }

  function beginBoardMutation(boardId: string): number {
    if (boardRef.current?.id !== boardId) return -1
    boardSeq.current += 1
    return boardSeq.current
  }

  function syncBoardSummary(next: BoardWithTasks) {
    const summary = summarizeBoard(next)
    const byId = new Map(boardsRef.current.map((candidate) => [candidate.id, candidate]))
    const existing = byId.get(summary.id)
    if (existing) byId.set(summary.id, { ...summary, access: summary.access ?? existing.access })
    setBoardsState([...byId.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)))
  }

  function applyBoardResult(next: BoardWithTasks, seq: number) {
    if (seq < 0 || seq !== boardSeq.current) return
    if (boardRef.current?.id !== next.id) return
    confirmedBoardRef.current = next
    setBoardState(next)
    syncBoardSummary(next)
  }

  async function track<T>(operation: () => Promise<T>): Promise<T> {
    pendingWrites.current += 1
    setSyncState('saving')
    try {
      return await operation()
    } finally {
      pendingWrites.current -= 1
      if (pendingWrites.current === 0) setSyncState('saved')
    }
  }

  function dismissToast(id: string) {
    setToasts((previous) => previous.filter((toast) => toast.id !== id))
  }

  function pushToast(input: Omit<Toast, 'id' | 'duration'> & { id?: string; duration?: number }) {
    const id = input.id ?? createId('toast')
    const toast: Toast = { duration: 3200, ...input, id }
    setToasts((previous) => {
      if (previous.some((candidate) => candidate.id === id)) return previous
      return [...previous.slice(-2), toast]
    })
  }

  function clearSessionState() {
    if (pendingDelete.current) {
      clearTimeout(pendingDelete.current.timer)
      pendingDelete.current = null
    }
    boardSeq.current += 1
    setSessionState(null)
    setBoardsState([])
    setUsersState([])
    todayRef.current = null
    setToday(null)
    setBoardState(null)
    confirmedBoardRef.current = null
    setActiveTaskId(null)
    setToasts([])
    setUndoBar(null)
    setTriageOpen(false)
  }

  function expireSession() {
    clearSessionState()
    goRoute({ name: 'login' })
    pushToast({ message: 'Your session ended. Sign in again.', tone: 'danger', duration: 4400 })
  }

  function maybeHandleAuthError(error: unknown): boolean {
    if (error instanceof WorkspaceError && error.status === 401) {
      expireSession()
      return true
    }
    return false
  }

  function reportError(error: unknown, fallback: string): boolean {
    if (maybeHandleAuthError(error)) return true
    const message = error instanceof WorkspaceError ? error.message : fallback
    pushToast({ message, tone: 'danger', duration: 4200 })
    return false
  }

  // ------------------------------------------------------------------- loading

  async function loadBoard(boardId: string) {
    const seq = ++boardSeq.current
    setBoardLoading(true)
    try {
      const next = await getRepository().getBoard(boardId)
      if (seq !== boardSeq.current) return
      confirmedBoardRef.current = next
      setBoardState(next)
      syncBoardSummary(next)
    } catch (error) {
      if (seq !== boardSeq.current) return
      setBoardState(null)
      confirmedBoardRef.current = null
      if (!reportError(error, 'That board could not be loaded.')) {
        goRoute({ name: 'dashboard' })
      }
    } finally {
      if (seq === boardSeq.current) setBoardLoading(false)
    }
  }

  async function refreshBoards() {
    try {
      setBoardsState(await getRepository().listBoards())
    } catch (error) {
      maybeHandleAuthError(error)
    }
  }

  async function refreshUsers() {
    try {
      setUsersState(await getRepository().listUsers())
    } catch (error) {
      maybeHandleAuthError(error)
    }
  }

  async function refreshToday() {
    if (!sessionRef.current) return
    setTodayLoading(true)
    try {
      const payload = await getRepository().getToday({
        day: todayISO(),
        tzOffset: new Date().getTimezoneOffset(),
      })
      todayRef.current = payload
      setToday(payload)
    } catch (error) {
      maybeHandleAuthError(error)
    } finally {
      setTodayLoading(false)
    }
  }

  /** Today data feeds the dock summary, the Today view and the log popover; refresh after relevant writes. */
  function refreshTodayInBackground() {
    if (todayRef.current) void refreshToday()
  }

  async function refreshBoard() {
    const current = boardRef.current
    if (!current) return
    if (pendingWrites.current > 0) return
    const seq = boardSeq.current
    try {
      const next = await getRepository().getBoard(current.id)
      if (next === current) return
      applyBoardResult(next, seq)
    } catch (error) {
      maybeHandleAuthError(error)
    }
  }

  async function commitPendingDelete(): Promise<void> {
    const pending = pendingDelete.current
    if (!pending) return
    pendingDelete.current = null
    clearTimeout(pending.timer)
    setUndoBar((current) => (current?.id === pending.toastId ? null : current))
    const seqAtCommit = boardRef.current?.id === pending.boardId ? boardSeq.current : -1
    try {
      const result = await track(() => getRepository().deleteTask(pending.boardId, pending.task.id))
      // Anything mutated after the commit started is already newer than this
      // snapshot, so only adopt it when the board is still at the same point.
      if (seqAtCommit >= 0 && boardSeq.current === seqAtCommit) applyBoardResult(result, seqAtCommit)
      refreshTodayInBackground()
    } catch (error) {
      if (maybeHandleAuthError(error)) return
      if (error instanceof WorkspaceConflictError) {
        pushToast({ message: CONFLICT_TOAST, tone: 'danger', duration: 4400 })
        if (error.board && boardRef.current?.id === pending.boardId) {
          confirmedBoardRef.current = error.board
          boardSeq.current += 1
          setBoardState(error.board)
          syncBoardSummary(error.board)
        }
        return
      }
      if (boardRef.current?.id === pending.boardId) {
        const current = boardRef.current
        const restored = restoreTaskInBoard(current, pending.task)
        if (restored !== current) {
          setBoardState(restored)
          syncBoardSummary(restored)
        }
      }
      pushToast({ message: 'Couldn’t delete the task. It was put back.', tone: 'danger' })
    }
  }

  function undoPendingDelete() {
    const pending = pendingDelete.current
    if (!pending) return
    pendingDelete.current = null
    clearTimeout(pending.timer)
    setUndoBar((bar) => (bar?.id === pending.toastId ? null : bar))
    const current = boardRef.current
    if (current && current.id === pending.boardId) {
      const restored = restoreTaskInBoard(current, pending.task)
      if (restored !== current) {
        setBoardState(restored)
        syncBoardSummary(restored)
      }
    }
  }

  // ------------------------------------------------------------------ routing

  function goRoute(next: Route, options: { push?: boolean } = {}) {
    const path = routeToPath(next)
    if (typeof window !== 'undefined') {
      const currentPath = window.location.pathname
      if (options.push === false) {
        // Already where the browser thinks we are (popstate).
      } else if (currentPath !== path) {
        window.history.pushState({}, '', path)
      }
    }
    setRouteState(next)
    setActiveTaskId(null)
    setTriageOpen(false)
    void commitPendingDelete()
    if (next.name === 'board') {
      if (boardRef.current?.id !== next.boardId) {
        setFilters(EMPTY_FILTERS)
        setBoardState(null)
        confirmedBoardRef.current = null
        void loadBoard(next.boardId)
      }
    } else {
      boardSeq.current += 1
      setBoardState(null)
      confirmedBoardRef.current = null
      setBoardLoading(false)
    }
    if (next.name === 'dashboard') {
      void refreshBoards()
      void refreshToday()
    }
    if (next.name === 'users') void refreshUsers()
    if (next.name === 'today') void refreshToday()
  }

  function navigate(next: Route) {
    goRoute(next)
  }

  function goBackToBoards() {
    goRoute({ name: 'dashboard' })
  }

  // --------------------------------------------------------------------- boot

  useEffect(() => {
    let cancelled = false
    const repo = getRepository()
    const initial = routeFromPath(window.location.pathname)

    void (async () => {
      let workspaceStatus: WorkspaceStatus | null = null
      try {
        workspaceStatus = await repo.getStatus()
      } catch {
        workspaceStatus = null
      }
      if (cancelled) return
      setStatus(workspaceStatus)

      if (workspaceStatus && !workspaceStatus.configured) {
        setSessionState(null)
        setReady(true)
        return
      }

      const user = await repo.getSession().catch(() => null)
      if (cancelled) return

      if (!user) {
        setSessionState(null)
        const loginPath = routeToPath({ name: 'login' })
        if (window.location.pathname !== loginPath) window.history.replaceState({}, '', loginPath)
        setRouteState({ name: 'login' })
        setReady(true)
        return
      }

      setSessionState(user)

      if (user.mustChangePassword) {
        setReady(true)
        return
      }

      const [boardList, userList, todayPayload] = await Promise.all([
        repo.listBoards().catch(() => [] as BoardSummary[]),
        repo.listUsers().catch(() => [] as User[]),
        repo.getToday({ day: todayISO(), tzOffset: new Date().getTimezoneOffset() }).catch(() => null),
      ])
      if (cancelled) return
      setBoardsState(boardList)
      setUsersState(userList)
      if (todayPayload) {
        todayRef.current = todayPayload
        setToday(todayPayload)
      }

      let target: Route = initial.name === 'login' ? { name: 'dashboard' } : initial
      if (target.name === 'board') {
        const seq = ++boardSeq.current
        setBoardLoading(true)
        try {
          const next = await repo.getBoard(target.boardId)
          if (cancelled) return
          if (seq !== boardSeq.current) return
          confirmedBoardRef.current = next
          setBoardState(next)
        } catch {
          if (cancelled) return
          target = { name: 'dashboard' }
        } finally {
          setBoardLoading(false)
        }
      }

      const path = routeToPath(target)
      if (window.location.pathname !== path) window.history.replaceState({}, '', path)
      setRouteState(target)
      setReady(true)
    })()

    const onPopState = () => {
      goRoute(routeFromPath(window.location.pathname), { push: false })
    }
    window.addEventListener('popstate', onPopState)
    return () => {
      cancelled = true
      window.removeEventListener('popstate', onPopState)
    }
    // Boot runs once; all helpers below read refs so the closure stays correct.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ------------------------------------------------------- freshness on refocus

  useEffect(() => {
    if (!ready || !session || session.mustChangePassword) return
    let last = 0
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      const now = Date.now()
      if (now - last < 1500) return
      last = now
      if (pendingWrites.current > 0 || refreshing) return
      if (routeRef.current.name === 'board') void refreshBoard()
      else if (routeRef.current.name === 'dashboard') void refreshBoards()
      void refreshToday()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
    // Helpers read refs, so re-registering when the session or read state changes is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, session, refreshing])

  // ------------------------------------------------------------------- session

  async function signIn(username: string, password: string) {
    const user = await getRepository().signIn(username, password)
    setSessionState(user)
    if (user.mustChangePassword) {
      setReady(true)
      return
    }
    await Promise.all([refreshUsers(), refreshBoards(), refreshToday()])
    goRoute({ name: 'dashboard' })
  }

  async function signOut() {
    await commitPendingDelete()
    try {
      await getRepository().signOut()
    } catch {
      // Clear local state even when the network call fails.
    }
    clearSessionState()
    goRoute({ name: 'login' })
  }

  async function changePassword(currentPassword: string, newPassword: string) {
    const wasForced = sessionRef.current?.mustChangePassword ?? false
    const updated = await track(() => getRepository().changePassword(currentPassword, newPassword))
    setSessionState(updated)
    if (wasForced) {
      await Promise.all([refreshUsers(), refreshBoards(), refreshToday()])
      goRoute({ name: 'dashboard' })
    }
  }

  // --------------------------------------------------------------- admin users

  async function createUser(input: CreateUserInput): Promise<User> {
    const user = await track(() => getRepository().createUser(input))
    setUsersState([...usersRef.current, user])
    pushToast({ message: `User @${user.username} created.` })
    return user
  }

  async function resetUserPassword(userId: string, temporaryPassword: string) {
    const target = usersRef.current.find((user) => user.id === userId)
    await track(() => getRepository().resetUserPassword(userId, temporaryPassword))
    pushToast({
      message: `Password reset for @${target?.username ?? 'user'}.`,
      detail: `Temporary password: ${temporaryPassword}`,
      duration: 6000,
    })
  }

  async function setUserStatus(userId: string, status: UserStatus) {
    const updated = await track(() => getRepository().setUserStatus(userId, status))
    setUsersState(usersRef.current.map((user) => (user.id === updated.id ? updated : user)))
    pushToast({ message: `@${updated.username} ${status === 'disabled' ? 'disabled' : 're-enabled'}.` })
  }

  // -------------------------------------------------------------------- boards

  async function createBoard(title: string, accent?: BoardAccent): Promise<string> {
    const created = await track(() => getRepository().createBoard(title, accent))
    setBoardsState([summarizeBoard(created), ...boardsRef.current])
    return created.id
  }

  async function handleBoardSettingsFailure(error: unknown, boardId: string, fallback: string): Promise<never> {
    if (maybeHandleAuthError(error)) throw error
    if (error instanceof WorkspaceConflictError) {
      pushToast({ message: CONFLICT_TOAST, tone: 'danger', duration: 4400 })
      if (error.board && boardRef.current?.id === boardId) {
        confirmedBoardRef.current = error.board
        boardSeq.current += 1
        setBoardState(error.board)
        syncBoardSummary(error.board)
      }
      void refreshBoards()
    } else {
      reportError(error, fallback)
      if (boardRef.current?.id === boardId) void refreshBoard()
      void refreshBoards()
    }
    throw error
  }

  async function renameBoard(boardId: string, title: string, accent?: BoardAccent) {
    const now = new Date().toISOString()
    const current = boardRef.current
    if (current?.id === boardId) {
      setBoardState({ ...current, title, ...(accent !== undefined ? { accent } : null), updatedAt: now, updatedBy: actorId() })
    }
    setBoardsState(
      boardsRef.current.map((item) => (item.id === boardId ? { ...item, title, ...(accent !== undefined ? { accent } : null) } : item)),
    )
    try {
      const updated = await track(() => getRepository().renameBoard(boardId, title, accent))
      const active = boardRef.current
      if (active?.id === boardId) {
        setBoardState({
          ...active,
          title: updated.title,
          accent: updated.accent,
          shares: updated.shares,
          updatedAt: updated.updatedAt,
          updatedBy: updated.updatedBy,
        })
      }
      if (confirmedBoardRef.current?.id === boardId) {
        confirmedBoardRef.current = {
          ...confirmedBoardRef.current,
          title: updated.title,
          accent: updated.accent,
          shares: updated.shares,
          updatedAt: updated.updatedAt,
          updatedBy: updated.updatedBy,
        }
      }
      setBoardsState(
        boardsRef.current.map((item) =>
          item.id === boardId ? { ...item, title: updated.title, accent: updated.accent, updatedAt: updated.updatedAt } : item,
        ),
      )
    } catch (error) {
      await handleBoardSettingsFailure(error, boardId, 'That board could not be renamed.')
    }
  }

  async function deleteBoard(boardId: string) {
    await commitPendingDelete()
    try {
      await track(() => getRepository().deleteBoard(boardId))
      setBoardsState(boardsRef.current.filter((item) => item.id !== boardId))
      if (boardRef.current?.id === boardId) {
        boardSeq.current += 1
        confirmedBoardRef.current = null
        setBoardState(null)
      }
      if (routeRef.current.name === 'board' && routeRef.current.boardId === boardId) {
        goRoute({ name: 'dashboard' })
      }
      pushToast({ message: 'Board deleted.' })
    } catch (error) {
      if (maybeHandleAuthError(error)) return
      if (error instanceof WorkspaceConflictError) {
        pushToast({ message: CONFLICT_TOAST, tone: 'danger', duration: 4400 })
        if (error.board && boardRef.current?.id === boardId) {
          confirmedBoardRef.current = error.board
          boardSeq.current += 1
          setBoardState(error.board)
          syncBoardSummary(error.board)
        }
        void refreshBoards()
        return
      }
      reportError(error, 'That board could not be deleted.')
    }
  }

  async function setShares(boardId: string, shares: BoardShare[]) {
    try {
      const updated = await track(() => getRepository().setBoardShares(boardId, shares))
      const current = boardRef.current
      if (current?.id === boardId) {
        setBoardState({ ...current, shares: updated.shares, updatedAt: updated.updatedAt, updatedBy: updated.updatedBy })
      }
      if (confirmedBoardRef.current?.id === boardId) {
        confirmedBoardRef.current = {
          ...confirmedBoardRef.current,
          shares: updated.shares,
          updatedAt: updated.updatedAt,
          updatedBy: updated.updatedBy,
        }
      }
      setBoardsState(
        boardsRef.current.map((item) =>
          item.id === boardId ? { ...item, shares: updated.shares, updatedAt: updated.updatedAt } : item,
        ),
      )
    } catch (error) {
      await handleBoardSettingsFailure(error, boardId, 'Sharing could not be updated.')
    }
  }

  // ------------------------------------------------------------------- columns

  async function addColumn(boardId: string, title: string) {
    const now = new Date().toISOString()
    const columnId = createId('col')
    await runBoardMutation(
      boardId,
      (current) => addColumnInBoard(current, title, columnId, now, actorId()),
      () => getRepository().addColumn(boardId, title),
      'That column could not be added.',
    )
  }

  async function renameColumn(boardId: string, columnId: string, title: string) {
    const now = new Date().toISOString()
    await runBoardMutation(
      boardId,
      (current) => renameColumnInBoard(current, columnId, title, now, actorId()),
      () => getRepository().renameColumn(boardId, columnId, title),
      'That column could not be renamed.',
    )
  }

  async function moveColumn(boardId: string, columnId: string, direction: -1 | 1) {
    const now = new Date().toISOString()
    await runBoardMutation(
      boardId,
      (current) => moveColumnInBoard(current, columnId, direction, now, actorId()),
      () => getRepository().moveColumn(boardId, columnId, direction),
      'That column could not be moved.',
    )
  }

  async function deleteColumn(boardId: string, columnId: string, moveTasksTo: string | null) {
    const now = new Date().toISOString()
    await runBoardMutation(
      boardId,
      (current) => deleteColumnInBoard(current, columnId, moveTasksTo, actorId(), now),
      () => getRepository().deleteColumn(boardId, columnId, moveTasksTo),
      'That column could not be deleted.',
    )
  }

  // --------------------------------------------------------------------- tasks

  function handleBoardMutationFailure(error: unknown, boardId: string, seq: number, fallbackMessage: string): void {
    if (maybeHandleAuthError(error)) return

    const conflict = error instanceof WorkspaceConflictError
    if (conflict) pushToast({ message: CONFLICT_TOAST, tone: 'danger', duration: 4400 })
    else reportError(error, fallbackMessage)

    const resolution = resolveOptimisticFailure({
      boardId,
      activeBoardId: boardRef.current?.id ?? null,
      isLatest: seq < 0 || seq === boardSeq.current,
      confirmedBoard: confirmedBoardRef.current,
      conflictBoard: conflict ? (error.board ?? null) : null,
    })
    if (!resolution) return

    boardSeq.current += 1
    confirmedBoardRef.current = resolution.board
    setBoardState(resolution.board)
    syncBoardSummary(resolution.board)
  }

  async function runBoardMutation(
    boardId: string,
    mutate: (current: BoardWithTasks) => BoardWithTasks,
    call: () => Promise<BoardWithTasks>,
    fallbackMessage: string,
  ): Promise<void> {
    const current = boardRef.current
    const matches = current !== null && current.id === boardId
    let seq = -1
    try {
      if (current && matches) {
        seq = beginBoardMutation(boardId)
        const optimistic = mutate(current)
        if (optimistic !== current) {
          const stamped = { ...optimistic, updatedAt: new Date().toISOString(), updatedBy: actorId() }
          setBoardState(stamped)
          syncBoardSummary(stamped)
        }
      }
    } catch (error) {
      reportError(error, fallbackMessage)
      return
    }

    try {
      const result = await track(call)
      if (seq >= 0) applyBoardResult(result, seq)
    } catch (error) {
      handleBoardMutationFailure(error, boardId, seq, fallbackMessage)
    }
  }

  async function createTask(input: CreateTaskInput): Promise<Task | null> {
    const seq = beginBoardMutation(input.boardId)
    try {
      const result = await track(() => getRepository().createTask(input))
      if (seq >= 0) applyBoardResult(result.board, seq)
      // Quick capture can add to a board that is not open; keep its summary and Today fresh.
      else syncBoardSummary(result.board)
      refreshTodayInBackground()
      return result.task
    } catch (error) {
      handleBoardMutationFailure(error, input.boardId, seq, 'That task could not be created.')
      return null
    }
  }

  async function updateTask(boardId: string, taskId: string, patch: TaskPatch) {
    const now = new Date().toISOString()
    await runBoardMutation(
      boardId,
      (current) => updateTaskInBoard(current, taskId, patch, actorId(), now),
      () => getRepository().updateTask(boardId, taskId, patch),
      'That change could not be saved.',
    )
    refreshTodayInBackground()
  }

  async function moveTask(boardId: string, taskId: string, target: { columnId: string; index: number }) {
    const now = new Date().toISOString()
    await runBoardMutation(
      boardId,
      (current) => moveTaskInBoard(current, taskId, target, actorId(), now),
      () => getRepository().moveTask(boardId, taskId, target),
      'That task could not be moved.',
    )
  }

  async function setTaskCompleted(boardId: string, taskId: string, completed: boolean) {
    const now = new Date().toISOString()
    await runBoardMutation(
      boardId,
      (current) => setCompletedInBoard(current, taskId, completed, actorId(), now, createId('col')),
      () => getRepository().setTaskCompleted(boardId, taskId, completed),
      'That task could not be updated.',
    )
    refreshTodayInBackground()
  }

  async function setTaskCompletedAnywhere(boardId: string, taskId: string, completed: boolean) {
    if (boardRef.current?.id === boardId) {
      await setTaskCompleted(boardId, taskId, completed)
      return
    }
    const seq = -1
    try {
      const result = await track(() => getRepository().setTaskCompleted(boardId, taskId, completed))
      if (boardRef.current?.id === boardId) applyBoardResult(result, boardSeq.current)
      else syncBoardSummary(result)
      refreshTodayInBackground()
    } catch (error) {
      handleBoardMutationFailure(error, boardId, seq, 'That task could not be updated.')
    }
  }

  async function logFocusSession(
    boardId: string,
    taskId: string,
    input: { addedSeconds: number; completedPomodoros: number },
  ) {
    const now = new Date().toISOString()
    await runBoardMutation(
      boardId,
      (current) => logFocusSessionInBoard(current, taskId, input, actorId(), now),
      () => getRepository().logFocusSession(boardId, taskId, input),
      'That focus session could not be saved.',
    )
    refreshTodayInBackground()
  }

  function patchTodayFocus(boardId: string, taskId: string, isTodayFocus: boolean) {
    const current = todayRef.current
    if (!current) return
    const matches = (task: { boardId: string; id: string }) => task.boardId === boardId && task.id === taskId
    const source = current.tasks.find(matches) ?? current.attachable.find(matches)
    let tasks = current.tasks
    if (isTodayFocus) {
      if (source) {
        tasks = tasks.some(matches)
          ? tasks.map((task) => (matches(task) ? { ...task, isTodayFocus: true } : task))
          : [...tasks, { ...source, isTodayFocus: true }]
      }
    } else {
      tasks = tasks
        .filter((task) => {
          if (!matches(task)) return true
          const stillListed =
            (task.dueDate !== null && task.dueDate <= current.day) || task.scheduledDate === current.day
          return stillListed
        })
        .map((task) => (matches(task) ? { ...task, isTodayFocus: false } : task))
    }
    const attachable = current.attachable.map((task) =>
      matches(task) ? { ...task, isTodayFocus } : task,
    )
    const next: TodayPayload = { ...current, tasks, attachable }
    todayRef.current = next
    setToday(next)
  }

  async function toggleTodayFocus(boardId: string, taskId: string, isTodayFocus: boolean) {
    patchTodayFocus(boardId, taskId, isTodayFocus)
    const now = new Date().toISOString()
    await runBoardMutation(
      boardId,
      (current) => toggleTodayFocusInBoard(current, taskId, isTodayFocus, actorId(), now),
      () => getRepository().toggleTodayFocus(boardId, taskId, isTodayFocus),
      'That change could not be saved.',
    )
    refreshTodayInBackground()
  }

  function patchTodaySchedule(boardId: string, taskId: string, schedule: TaskSchedule) {
    const current = todayRef.current
    if (!current) return
    const matches = (task: { boardId: string; id: string }) => task.boardId === boardId && task.id === taskId
    const source = current.tasks.find(matches) ?? current.attachable.find(matches)
    let tasks = current.tasks.map((task) => (matches(task) ? { ...task, ...schedule } : task))
    if (schedule.scheduledDate === current.day && source && !current.tasks.some(matches)) {
      tasks = [...tasks, { ...source, ...schedule }]
    }
    const attachable = current.attachable.map((task) => (matches(task) ? { ...task, ...schedule } : task))
    const next: TodayPayload = { ...current, tasks, attachable }
    todayRef.current = next
    setToday(next)
  }

  async function scheduleTask(boardId: string, taskId: string, schedule: TaskSchedule) {
    patchTodaySchedule(boardId, taskId, schedule)
    const now = new Date().toISOString()
    await runBoardMutation(
      boardId,
      (current) => scheduleTaskInBoard(current, taskId, schedule, actorId(), now),
      () => getRepository().scheduleTask(boardId, taskId, schedule),
      'That block could not be scheduled.',
    )
    refreshTodayInBackground()
  }

  function openTriage() {
    setTriageOpen(true)
    void refreshToday()
  }

  function closeTriage() {
    setTriageOpen(false)
  }

  function deleteTask(boardId: string, taskId: string) {
    const current = boardRef.current
    if (!current || current.id !== boardId) return
    const task = current.tasks.find((candidate) => candidate.id === taskId)
    if (!task) return

    // A new delete finalises the previous soft delete immediately.
    void commitPendingDelete()

    const snapshot: Task = { ...task, tags: [...task.tags] }
    const removed = deleteTaskInBoard(current, taskId)
    if (removed === current) return
    const stamped = { ...removed, updatedAt: new Date().toISOString(), updatedBy: actorId() }
    beginBoardMutation(boardId)
    setBoardState(stamped)
    syncBoardSummary(stamped)
    setActiveTaskId((openId) => (openId === taskId ? null : openId))

    const toastId = createId('toast')
    const timer = setTimeout(() => {
      void commitPendingDelete()
    }, UNDO_WINDOW_MS)
    pendingDelete.current = { boardId, task: snapshot, toastId, timer }
    setUndoBar({ id: toastId, message: 'Task deleted', durationMs: UNDO_WINDOW_MS })
  }

  function requestQuickAdd(columnId?: string) {
    setQuickAdd((previous) => ({ tick: previous.tick + 1, columnId: columnId ?? null }))
  }

  function openTask(taskId: string) {
    setActiveTaskId(taskId)
  }

  function closeTask() {
    setActiveTaskId(null)
  }

  async function refreshAll() {
    setRefreshing(true)
    try {
      await commitPendingDelete()
      const [boardList, userList, todayPayload] = await Promise.all([
        getRepository().listBoards(),
        getRepository().listUsers(),
        getRepository().getToday({ day: todayISO(), tzOffset: new Date().getTimezoneOffset() }),
      ])
      setBoardsState(boardList)
      setUsersState(userList)
      todayRef.current = todayPayload
      setToday(todayPayload)
      const current = boardRef.current
      if (current) {
        const seq = boardSeq.current
        const next = await getRepository().getBoard(current.id)
        applyBoardResult(next, seq)
      }
      pushToast({ message: 'Workspace refreshed.' })
    } catch (error) {
      if (!maybeHandleAuthError(error)) pushToast({ message: 'Couldn’t refresh right now.', tone: 'danger' })
    } finally {
      setRefreshing(false)
    }
  }

  const activeTask = board?.tasks.find((task) => task.id === activeTaskId) ?? null
  const boardAccess = board?.access ?? null
  const permissions = permissionsFor(session, boardAccess)
  const roleLabel = session?.role === 'admin' ? 'Admin' : boardAccess ? BOARD_ACCESS_LABEL[boardAccess] : 'Member'

  const value: WorkspaceContextValue = {
    ready,
    status,
    route,
    navigate,
    goBackToBoards,
    session,
    signIn,
    signOut,
    changePassword,
    roleLabel,
    permissions,
    users,
    refreshUsers,
    createUser,
    resetUserPassword,
    setUserStatus,
    boards,
    refreshBoards,
    today,
    todayLoading,
    refreshToday,
    board,
    boardLoading,
    refreshBoard,
    refreshAll,
    refreshing,
    viewMode,
    setViewMode,
    filters,
    setFilters,
    clearFilters: () => setFilters(EMPTY_FILTERS),
    syncState,
    activeTaskId,
    activeTask,
    openTask,
    closeTask,
    quickAdd,
    requestQuickAdd,
    createTask,
    updateTask,
    moveTask,
    setTaskCompleted,
    setTaskCompletedAnywhere,
    deleteTask,
    logFocusSession,
    toggleTodayFocus,
    scheduleTask,
    triageOpen,
    openTriage,
    closeTriage,
    addColumn,
    renameColumn,
    moveColumn,
    deleteColumn,
    createBoard,
    renameBoard,
    deleteBoard,
    setShares,
    toasts,
    pushToast,
    dismissToast,
    undoBar,
    undoPendingDelete,
  }

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
}
