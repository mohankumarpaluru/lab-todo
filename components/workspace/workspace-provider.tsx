'use client'

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import {
  addColumnInBoard,
  clearScheduleInBoard,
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
import {
  MAX_FOCUS_STARS,
  createSessionTicket,
  readLocalRhythmHistory,
  recordLocalFocusDay,
  type RhythmHistoryMap,
  type SessionTicket,
  type ShutdownReceiptData,
} from '@/lib/workspace/focus-rhythm'
import { resolveOptimisticFailure } from '@/lib/workspace/optimistic'
import { BOARD_ACCESS_LABEL, permissionsFor, type Permissions } from '@/lib/workspace/permissions'
import type { WorkspaceStatus } from '@/lib/workspace/repository'
import { getRepository, resetRepository } from '@/lib/workspace/repository-instance'
import { soundEngine } from '@/lib/workspace/sound-engine'
import type {
  BoardAccent,
  BoardMode,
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
import type { KeycapEchoEvent } from './keycap-echo-hud'

/** The app is mounted under basePath /todo; raw full paths include it. */
export const APP_BASE_PATH = '/todo'

export type Route =
  | { name: 'login' }
  | { name: 'dashboard' }
  | { name: 'today' }
  | { name: 'board'; boardId: string }
  | { name: 'users' }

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

const INTENT_KEY = 'lab-todo:tomorrow-intent'
const OFF_CLOCK_KEY = 'lab-todo:off-clock'
const KEYCAP_HUD_KEY = 'lab-todo:keycap-hud'

/** Unprefixed App Router path (Next.js automatically prepends basePath '/todo'). */
export function routeToAppPath(route: Route): string {
  switch (route.name) {
    case 'login':
      return '/login'
    case 'today':
      return '/today'
    case 'board':
      return `/boards/${encodeURIComponent(route.boardId)}`
    case 'users':
      return '/admin/users'
    default:
      return '/'
  }
}

export function routeToPath(route: Route): string {
  const rel = routeToAppPath(route)
  return rel === '/' ? APP_BASE_PATH : `${APP_BASE_PATH}${rel}`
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
  captureOpen: boolean
  setCaptureOpen: (open: boolean) => void
  capturePrefill: string
  setCapturePrefill: (text: string) => void

  cursorTaskId: string | null
  setCursorTaskId: (taskId: string | null) => void

  createTask: (input: CreateTaskInput) => Promise<Task | null>
  updateTask: (boardId: string, taskId: string, patch: TaskPatch) => Promise<void>
  moveTask: (boardId: string, taskId: string, target: { columnId: string; index: number }) => Promise<boolean>
  setTaskCompleted: (boardId: string, taskId: string, completed: boolean) => Promise<void>
  setTaskCompletedAnywhere: (boardId: string, taskId: string, completed: boolean) => Promise<void>
  deleteTask: (boardId: string, taskId: string) => void

  logFocusSession: (
    boardId: string,
    taskId: string,
    input: { addedSeconds: number; completedPomodoros: number },
  ) => Promise<void>
  toggleTodayFocus: (boardId: string, taskId: string, isTodayFocus: boolean) => Promise<void>
  scheduleTask: (boardId: string, taskId: string, schedule: TaskSchedule) => Promise<void>
  clearSchedule: (boardId: string, taskId: string) => Promise<void>

  triageOpen: boolean
  openTriage: () => void
  closeTriage: () => void

  shutdownOpen: boolean
  openShutdown: () => void
  closeShutdown: () => void
  tomorrowIntent: string
  setTomorrowIntent: (intent: string) => void
  offClock: boolean
  offClockReceipt: ShutdownReceiptData | null
  clockOut: (receipt: ShutdownReceiptData) => void
  dismissOffClock: () => void

  rhythmHistory: RhythmHistoryMap
  recordRhythm: (delta: { focusSeconds?: number; tasksCompleted?: number; pomodoros?: number }) => void
  activeTicket: SessionTicket | null
  showTicket: (ticket: SessionTicket) => void
  dismissTicket: () => void

  keycapEcho: KeycapEchoEvent | null
  echoKey: (keyLabel: string, actionLabel: string) => void
  keycapHudEnabled: boolean
  setKeycapHudEnabled: (enabled: boolean) => void

  addColumn: (boardId: string, title: string) => Promise<void>
  renameColumn: (boardId: string, columnId: string, title: string) => Promise<void>
  moveColumn: (boardId: string, columnId: string, direction: -1 | 1) => Promise<void>
  deleteColumn: (boardId: string, columnId: string, moveTasksTo: string | null) => Promise<void>

  createBoard: (title: string, accent?: BoardAccent, mode?: BoardMode) => Promise<string>
  renameBoard: (
    boardId: string,
    title: string,
    accent?: BoardAccent,
    mode?: BoardMode,
    hideAdminsFromMembers?: boolean,
  ) => Promise<void>
  setBoardMode: (boardId: string, mode: BoardMode) => Promise<void>
  setBoardHideAdmins: (boardId: string, hideAdminsFromMembers: boolean) => Promise<void>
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
  const router = useRouter()
  const pathname = usePathname() ?? '/'
  const route = routeFromPath(pathname)

  const [ready, setReady] = useState(false)
  const [status, setStatus] = useState<WorkspaceStatus | null>(null)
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
  const [cursorTaskId, setCursorTaskId] = useState<string | null>(null)
  const [quickAdd, setQuickAdd] = useState<{ tick: number; columnId: string | null }>({ tick: 0, columnId: null })
  const [captureOpen, setCaptureOpen] = useState(false)
  const [capturePrefill, setCapturePrefill] = useState('')
  const [toasts, setToasts] = useState<Toast[]>([])
  const [undoBar, setUndoBar] = useState<UndoBar | null>(null)
  const [triageOpen, setTriageOpen] = useState(false)
  const [shutdownOpen, setShutdownOpen] = useState(false)
  const [tomorrowIntent, setTomorrowIntentState] = useState('')
  const [offClock, setOffClock] = useState(false)
  const [offClockReceipt, setOffClockReceipt] = useState<ShutdownReceiptData | null>(null)
  const [rhythmHistory, setRhythmHistory] = useState<RhythmHistoryMap>({})
  const [activeTicket, setActiveTicket] = useState<SessionTicket | null>(null)
  const [keycapEcho, setKeycapEcho] = useState<KeycapEchoEvent | null>(null)
  const [keycapHudEnabled, setKeycapHudEnabledState] = useState(true)

  const sessionRef = useRef<User | null>(null)
  const routeRef = useRef<Route>(route)
  const boardRef = useRef<BoardWithTasks | null>(null)
  const confirmedBoardRef = useRef<BoardWithTasks | null>(null)
  const boardsRef = useRef<BoardSummary[]>([])
  const usersRef = useRef<User[]>([])
  const todayRef = useRef<TodayPayload | null>(null)
  const boardSeq = useRef(0)
  const pendingWrites = useRef(0)
  const pendingDelete = useRef<PendingDelete | null>(null)
  const keycapTimerRef = useRef<number | null>(null)
  const keycapSeqRef = useRef(0)
  const audioFlagRef = useRef(false)
  const lastSyncedPathRef = useRef<string | null>(null)

  routeRef.current = route

  // Hydrate strictly ephemeral localStorage preferences after mount (SSR-safe).
  useEffect(() => {
    try {
      const savedIntent = window.localStorage.getItem(INTENT_KEY)
      if (savedIntent) setTomorrowIntentState(savedIntent)

      const savedOffClock = window.localStorage.getItem(OFF_CLOCK_KEY)
      if (savedOffClock) {
        const parsed = JSON.parse(savedOffClock) as { open?: boolean; receipt?: ShutdownReceiptData | null }
        if (parsed.open === true && parsed.receipt) {
          setOffClock(true)
          setOffClockReceipt(parsed.receipt)
        }
      }

      const savedHud = window.localStorage.getItem(KEYCAP_HUD_KEY)
      if (savedHud === 'off') setKeycapHudEnabledState(false)

      audioFlagRef.current = window.localStorage.getItem('lab-todo:focus-audio') === 'on'
      setRhythmHistory(readLocalRhythmHistory())
    } catch {
      // Ignore storage errors in private mode.
    }

    const onStorage = () => {
      try {
        audioFlagRef.current = window.localStorage.getItem('lab-todo:focus-audio') === 'on'
      } catch {
        audioFlagRef.current = false
      }
    }
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener('storage', onStorage)
      if (keycapTimerRef.current !== null) window.clearTimeout(keycapTimerRef.current)
    }
  }, [])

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

  function actorId(): string {
    return sessionRef.current?.id ?? 'unknown'
  }

  function canFetchWorkspaceData(): boolean {
    const user = sessionRef.current
    return Boolean(user && !user.mustChangePassword)
  }

  function beginBoardMutation(boardId: string): number {
    if (boardRef.current?.id !== boardId) return -1
    boardSeq.current += 1
    return boardSeq.current
  }

  function syncBoardSummary(next: BoardWithTasks) {
    const adminIds =
      sessionRef.current?.role === 'admin'
        ? new Set(usersRef.current.filter((candidate) => candidate.role === 'admin').map((candidate) => candidate.id))
        : undefined
    const summary = summarizeBoard(next, adminIds ? { adminIds } : undefined)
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

  const dismissToast = useCallback((id: string) => {
    setToasts((previous) => previous.filter((toast) => toast.id !== id))
  }, [])

  const pushToast = useCallback((input: Omit<Toast, 'id' | 'duration'> & { id?: string; duration?: number }) => {
    const id = input.id ?? createId('toast')
    const toast: Toast = { duration: 3200, ...input, id }
    setToasts((previous) => {
      if (previous.some((candidate) => candidate.id === id)) return previous
      return [...previous.slice(-2), toast]
    })
  }, [])

  const showTicket = useCallback((ticket: SessionTicket) => {
    setActiveTicket(ticket)
  }, [])

  const dismissTicket = useCallback(() => {
    setActiveTicket(null)
  }, [])

  const recordRhythm = useCallback((delta: { focusSeconds?: number; tasksCompleted?: number; pomodoros?: number }) => {
    const updated = recordLocalFocusDay(todayISO(), delta)
    setRhythmHistory(updated)
  }, [])

  const echoKey = useCallback(
    (keyLabel: string, actionLabel: string) => {
      if (!keycapHudEnabled) return
      keycapSeqRef.current += 1
      setKeycapEcho({ id: keycapSeqRef.current, keyLabel, actionLabel })
      if (keycapTimerRef.current !== null) window.clearTimeout(keycapTimerRef.current)
      keycapTimerRef.current = window.setTimeout(() => {
        setKeycapEcho(null)
      }, 1150)
    },
    [keycapHudEnabled],
  )

  const setKeycapHudEnabled = useCallback((enabled: boolean) => {
    setKeycapHudEnabledState(enabled)
    if (!enabled) setKeycapEcho(null)
    try {
      window.localStorage.setItem(KEYCAP_HUD_KEY, enabled ? 'on' : 'off')
    } catch {
      // Ignore storage errors.
    }
  }, [])

  const setTomorrowIntent = useCallback((intent: string) => {
    setTomorrowIntentState(intent)
    try {
      if (intent.trim()) window.localStorage.setItem(INTENT_KEY, intent)
      else window.localStorage.removeItem(INTENT_KEY)
    } catch {
      // Ignore storage errors.
    }
  }, [])

  const clockOut = useCallback((receipt: ShutdownReceiptData) => {
    setShutdownOpen(false)
    setOffClockReceipt(receipt)
    setOffClock(true)
    try {
      window.localStorage.setItem(OFF_CLOCK_KEY, JSON.stringify({ open: true, receipt }))
    } catch {
      // Ignore storage errors.
    }
  }, [])

  const dismissOffClock = useCallback(() => {
    setOffClock(false)
    try {
      window.localStorage.removeItem(OFF_CLOCK_KEY)
    } catch {
      // Ignore storage errors.
    }
  }, [])

  function clearSessionState() {
    if (pendingDelete.current) {
      clearTimeout(pendingDelete.current.timer)
      pendingDelete.current = null
    }
    boardSeq.current += 1
    lastSyncedPathRef.current = null
    resetRepository()
    setSessionState(null)
    setBoardsState([])
    setUsersState([])
    todayRef.current = null
    setToday(null)
    setBoardState(null)
    confirmedBoardRef.current = null
    setActiveTaskId(null)
    setCursorTaskId(null)
    setToasts([])
    setUndoBar(null)
    setTriageOpen(false)
    setShutdownOpen(false)
    setCaptureOpen(false)
    setCapturePrefill('')
    setActiveTicket(null)
    setKeycapEcho(null)
    setOffClock(false)
  }

  function expireSession() {
    clearSessionState()
    router.replace('/login')
    pushToast({ message: 'Your session ended. Sign in again.', tone: 'danger', duration: 4400 })
  }

  function maybeHandleAuthError(error: unknown): boolean {
    if (error instanceof WorkspaceError && error.status === 401) {
      expireSession()
      return true
    }
    return false
  }

  function reportError(error: unknown, fallback: string, onRetry?: () => void, preferFallback = false): boolean {
    if (maybeHandleAuthError(error)) return true
    const networkFailure = error instanceof WorkspaceError && error.status === 0
    const message =
      preferFallback && !networkFailure
        ? fallback
        : error instanceof WorkspaceError
          ? error.message
          : fallback
    const retryable = networkFailure && Boolean(onRetry)
    pushToast({
      message,
      tone: 'danger',
      duration: retryable ? 8000 : 4200,
      ...(retryable ? { actionLabel: 'Retry', onAction: onRetry } : null),
    })
    return false
  }

  // ------------------------------------------------------------------- loading

  async function loadBoard(boardId: string) {
    if (!canFetchWorkspaceData()) return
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
        router.replace('/')
      }
    } finally {
      if (seq === boardSeq.current) setBoardLoading(false)
    }
  }

  async function refreshBoards() {
    if (!canFetchWorkspaceData()) return
    try {
      setBoardsState(await getRepository().listBoards())
    } catch (error) {
      if (maybeHandleAuthError(error)) return
      if (error instanceof WorkspaceError && error.status === 0) return
    }
  }

  async function refreshUsers() {
    if (!canFetchWorkspaceData() || sessionRef.current?.role !== 'admin') return
    try {
      setUsersState(await getRepository().listUsers())
    } catch (error) {
      maybeHandleAuthError(error)
    }
  }

  async function refreshToday() {
    if (!canFetchWorkspaceData()) return
    setTodayLoading(true)
    try {
      const payload = await getRepository().getToday({
        day: todayISO(),
        tzOffset: new Date().getTimezoneOffset(),
      })
      todayRef.current = payload
      setToday(payload)
    } catch (error) {
      if (maybeHandleAuthError(error)) return
      if (error instanceof WorkspaceError && error.status === 0) return
    } finally {
      setTodayLoading(false)
    }
  }

  function refreshTodayInBackground() {
    if (canFetchWorkspaceData() && todayRef.current) void refreshToday()
  }

  async function refreshBoard() {
    if (!canFetchWorkspaceData()) return
    const current = boardRef.current
    if (!current || pendingWrites.current > 0) return
    const seq = boardSeq.current
    try {
      const next = await getRepository().getBoard(current.id)
      if (next === current) return
      applyBoardResult(next, seq)
    } catch (error) {
      if (maybeHandleAuthError(error)) return
      if (error instanceof WorkspaceError && error.status === 0) return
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

  const navigate = useCallback(
    (next: Route) => {
      setActiveTaskId(null)
      setCursorTaskId(null)
      setTriageOpen(false)
      setShutdownOpen(false)
      void commitPendingDelete()
      router.push(routeToAppPath(next))
    },
    // commitPendingDelete reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [router],
  )

  const goBackToBoards = useCallback(() => navigate({ name: 'dashboard' }), [navigate])

  // --------------------------------------------------------------------- boot

  useEffect(() => {
    let cancelled = false
    const repo = getRepository()
    const initial = routeFromPath(pathname)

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
        if (initial.name !== 'login') router.replace('/login')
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
        user.role === 'admin' ? repo.listUsers().catch(() => [] as User[]) : Promise.resolve([] as User[]),
        repo.getToday({ day: todayISO(), tzOffset: new Date().getTimezoneOffset() }).catch(() => null),
      ])
      if (cancelled) return
      setBoardsState(boardList)
      setUsersState(userList)
      if (todayPayload) {
        todayRef.current = todayPayload
        setToday(todayPayload)
      }

      if (initial.name === 'login') {
        lastSyncedPathRef.current = '/'
        router.replace('/')
        setReady(true)
        return
      }

      lastSyncedPathRef.current = routeToAppPath(initial)

      if (initial.name === 'board') {
        const seq = ++boardSeq.current
        setBoardLoading(true)
        try {
          const next = await repo.getBoard(initial.boardId)
          if (cancelled || seq !== boardSeq.current) return
          confirmedBoardRef.current = next
          setBoardState(next)
        } catch {
          if (cancelled) return
          lastSyncedPathRef.current = '/'
          router.replace('/')
        } finally {
          if (!cancelled) setBoardLoading(false)
        }
      }

      setReady(true)
    })()

    return () => {
      cancelled = true
    }
    // Boot runs once on mount; route synchronization after boot runs in the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Sync route-specific data whenever App Router pathname changes after boot.
  useEffect(() => {
    if (!ready) return
    const currentRoute = routeFromPath(pathname)
    const appPath = routeToAppPath(currentRoute)

    if (status && !status.configured) return
    if (!session) {
      if (currentRoute.name !== 'login') router.replace('/login')
      return
    }
    if (session.mustChangePassword) return

    if (currentRoute.name === 'login') {
      router.replace('/')
      return
    }

    if (lastSyncedPathRef.current === appPath) return
    lastSyncedPathRef.current = appPath

    setActiveTaskId(null)
    setCursorTaskId(null)
    setTriageOpen(false)
    setShutdownOpen(false)
    void commitPendingDelete()

    if (currentRoute.name === 'board') {
      if (boardRef.current?.id !== currentRoute.boardId) {
        setFilters(EMPTY_FILTERS)
        setBoardState(null)
        confirmedBoardRef.current = null
        void loadBoard(currentRoute.boardId)
      }
    } else {
      boardSeq.current += 1
      setBoardState(null)
      confirmedBoardRef.current = null
      setBoardLoading(false)
    }

    if (currentRoute.name === 'dashboard') {
      void refreshBoards()
      void refreshToday()
    } else if (currentRoute.name === 'today') {
      void refreshToday()
    } else if (currentRoute.name === 'users') {
      void refreshUsers()
    }
    // Helpers read refs; only run on auth/path transitions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, pathname, session, status])

  // Android PWA shortcuts (`?capture=1`) and Web Share Target (`shareTitle`, `shareText`, `shareUrl`).
  // Clears params immediately via replaceState and strictly ignores when user has no editable board (Viewers).
  useEffect(() => {
    if (!ready || !session || session.mustChangePassword || !today) return
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const captureFlag = params.get('capture')
    const shareTitle = params.get('shareTitle')?.trim() ?? ''
    const shareText = params.get('shareText')?.trim() ?? ''
    const shareUrl = params.get('shareUrl')?.trim() ?? ''
    if (!captureFlag && !shareTitle && !shareText && !shareUrl) return

    for (const key of ['capture', 'shareTitle', 'shareText', 'shareUrl']) params.delete(key)
    const nextSearch = params.toString()
    const cleaned = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', cleaned)

    const shouldOpen = captureFlag === '1' || Boolean(shareTitle || shareText || shareUrl)
    if (!shouldOpen) return

    const hasEditable = today.boards.some((item) => item.editable)
    if (!hasEditable) return

    const parts: string[] = []
    if (shareTitle) parts.push(shareTitle)
    if (shareText && shareText !== shareTitle) parts.push(shareText)
    if (shareUrl && !parts.some((part) => part.includes(shareUrl))) parts.push(shareUrl)
    setCapturePrefill(parts.join(' ').slice(0, 240))
    setCaptureOpen(true)
  }, [ready, session, today, pathname])

  // ------------------------------------------------------- freshness on refocus

  useEffect(() => {
    if (!ready || !session || session.mustChangePassword || route.name === 'login') return
    let last = 0
    let debounceTimer: number | null = null
    const runRefresh = () => {
      if (document.visibilityState !== 'visible') return
      const now = Date.now()
      if (now - last < 1500) return
      last = now
      if (pendingWrites.current > 0 || refreshing) return
      if (routeRef.current.name === 'board') void refreshBoard()
      else if (routeRef.current.name === 'dashboard') void refreshBoards()
      void refreshToday()
    }
    const scheduleRefresh = () => {
      if (document.visibilityState !== 'visible') {
        if (debounceTimer !== null) {
          window.clearTimeout(debounceTimer)
          debounceTimer = null
        }
        return
      }
      if (debounceTimer !== null) window.clearTimeout(debounceTimer)
      // Wait 400ms after wake/alt-tab so Zscaler proxy socket resets settle cleanly.
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null
        runRefresh()
      }, 400)
    }
    document.addEventListener('visibilitychange', scheduleRefresh)
    window.addEventListener('focus', scheduleRefresh)
    return () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer)
      document.removeEventListener('visibilitychange', scheduleRefresh)
      window.removeEventListener('focus', scheduleRefresh)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, session, route.name, refreshing])

  // ------------------------------------------------------------------- session

  async function signIn(username: string, password: string) {
    const user = await getRepository().signIn(username, password)
    setSessionState(user)
    if (user.mustChangePassword) {
      setReady(true)
      return
    }
    await Promise.all([
      user.role === 'admin' ? refreshUsers() : Promise.resolve(),
      refreshBoards(),
      refreshToday(),
    ])
    lastSyncedPathRef.current = '/'
    router.replace('/')
  }

  async function signOut() {
    await commitPendingDelete()
    try {
      await getRepository().signOut()
    } catch {
      // Clear local state even when the network call fails.
    }
    clearSessionState()
    router.replace('/login')
  }

  async function changePassword(currentPassword: string, newPassword: string) {
    const wasForced = sessionRef.current?.mustChangePassword ?? false
    const updated = await track(() => getRepository().changePassword(currentPassword, newPassword))
    setSessionState(updated)
    if (wasForced) {
      await Promise.all([
        updated.role === 'admin' ? refreshUsers() : Promise.resolve(),
        refreshBoards(),
        refreshToday(),
      ])
      lastSyncedPathRef.current = '/'
      router.replace('/')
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

  async function createBoard(title: string, accent?: BoardAccent, mode?: BoardMode): Promise<string> {
    const created = await track(() => getRepository().createBoard(title, accent, mode))
    setBoardsState([summarizeBoard(created), ...boardsRef.current])
    refreshTodayInBackground()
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

  function applyUpdatedBoardSettings(boardId: string, updated: BoardWithTasks) {
    const active = boardRef.current
    if (active?.id === boardId) {
      boardSeq.current += 1
      confirmedBoardRef.current = updated
      setBoardState(updated)
    } else if (confirmedBoardRef.current?.id === boardId) {
      confirmedBoardRef.current = updated
    }
    syncBoardSummary(updated)
    if (updated.mode !== 'team') {
      setFilters((previous) => (previous.assigneeIds.length > 0 ? { ...previous, assigneeIds: [] } : previous))
    }
    refreshTodayInBackground()
  }

  async function renameBoard(
    boardId: string,
    title: string,
    accent?: BoardAccent,
    mode?: BoardMode,
    hideAdminsFromMembers?: boolean,
  ) {
    try {
      const updated = await track(() =>
        getRepository().renameBoard(boardId, title, accent, mode, hideAdminsFromMembers),
      )
      applyUpdatedBoardSettings(boardId, updated)
    } catch (error) {
      await handleBoardSettingsFailure(error, boardId, 'That board could not be updated.')
    }
  }

  async function setBoardMode(boardId: string, mode: BoardMode) {
    try {
      const updated = await track(() => getRepository().setBoardMode(boardId, mode))
      applyUpdatedBoardSettings(boardId, updated)
    } catch (error) {
      await handleBoardSettingsFailure(error, boardId, 'Board mode could not be updated.')
    }
  }

  async function setBoardHideAdmins(boardId: string, hideAdminsFromMembers: boolean) {
    try {
      const updated = await track(() => getRepository().setBoardHideAdmins(boardId, hideAdminsFromMembers))
      applyUpdatedBoardSettings(boardId, updated)
    } catch (error) {
      await handleBoardSettingsFailure(error, boardId, 'Visibility settings could not be updated.')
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
        router.push('/')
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
      applyUpdatedBoardSettings(boardId, updated)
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

  function handleBoardMutationFailure(
    error: unknown,
    boardId: string,
    seq: number,
    fallbackMessage: string,
    onRetry?: () => void,
    preferFallback = false,
  ): void {
    if (maybeHandleAuthError(error)) return

    const conflict = error instanceof WorkspaceConflictError
    if (conflict) pushToast({ message: CONFLICT_TOAST, tone: 'danger', duration: 4400 })
    else reportError(error, fallbackMessage, onRetry, preferFallback)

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
    preferFallback = false,
  ): Promise<boolean> {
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
      reportError(error, fallbackMessage, undefined, preferFallback)
      return false
    }

    try {
      const result = await track(call)
      if (seq >= 0) applyBoardResult(result, seq)
      return true
    } catch (error) {
      handleBoardMutationFailure(
        error,
        boardId,
        seq,
        fallbackMessage,
        () => {
          void runBoardMutation(boardId, mutate, call, fallbackMessage, preferFallback)
        },
        preferFallback,
      )
      return false
    }
  }

  async function createTask(input: CreateTaskInput): Promise<Task | null> {
    const seq = beginBoardMutation(input.boardId)
    try {
      const result = await track(() => getRepository().createTask(input))
      if (seq >= 0) applyBoardResult(result.board, seq)
      else syncBoardSummary(result.board)
      refreshTodayInBackground()
      return result.task
    } catch (error) {
      handleBoardMutationFailure(error, input.boardId, seq, 'That task could not be created.', () => {
        void createTask(input)
      })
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

  async function moveTask(
    boardId: string,
    taskId: string,
    target: { columnId: string; index: number },
  ): Promise<boolean> {
    const now = new Date().toISOString()
    return runBoardMutation(
      boardId,
      (current) => moveTaskInBoard(current, taskId, target, actorId(), now),
      () => getRepository().moveTask(boardId, taskId, target),
      "Couldn't move the task",
      true,
    )
  }

  function findTaskMeta(boardId: string, taskId: string): { title: string; boardTitle: string; duration: number; wasCompleted: boolean } | null {
    if (boardRef.current?.id === boardId) {
      const found = boardRef.current.tasks.find((item) => item.id === taskId)
      if (found) {
        return {
          title: found.title,
          boardTitle: boardRef.current.title,
          duration: found.timeSpentSeconds ?? 0,
          wasCompleted: found.completed,
        }
      }
    }
    const todayHit =
      todayRef.current?.tasks.find((item) => item.boardId === boardId && item.id === taskId) ??
      todayRef.current?.attachable.find((item) => item.boardId === boardId && item.id === taskId) ??
      todayRef.current?.completedToday.find((item) => item.boardId === boardId && item.id === taskId)
    if (todayHit) {
      return {
        title: todayHit.title,
        boardTitle: todayHit.boardTitle,
        duration: todayHit.timeSpentSeconds ?? 0,
        wasCompleted: todayHit.completed,
      }
    }
    return null
  }

  async function setTaskCompleted(boardId: string, taskId: string, completed: boolean) {
    const meta = findTaskMeta(boardId, taskId)
    const now = new Date().toISOString()
    const ok = await runBoardMutation(
      boardId,
      (current) => setCompletedInBoard(current, taskId, completed, actorId(), now, createId('col')),
      () => getRepository().setTaskCompleted(boardId, taskId, completed),
      'That task could not be updated.',
    )
    if (ok && completed && meta && !meta.wasCompleted) {
      soundEngine.playCompleteTick(audioFlagRef.current)
      recordRhythm({ tasksCompleted: 1 })
      showTicket(
        createSessionTicket({
          taskTitle: meta.title,
          boardTitle: meta.boardTitle,
          durationSeconds: meta.duration,
          mode: 'pomodoro',
          kind: 'task_done',
        }),
      )
    }
    refreshTodayInBackground()
  }

  async function setTaskCompletedAnywhere(boardId: string, taskId: string, completed: boolean) {
    if (boardRef.current?.id === boardId) {
      await setTaskCompleted(boardId, taskId, completed)
      return
    }
    const meta = findTaskMeta(boardId, taskId)
    try {
      const result = await track(() => getRepository().setTaskCompleted(boardId, taskId, completed))
      if (boardRef.current?.id === boardId) applyBoardResult(result, boardSeq.current)
      else syncBoardSummary(result)
      if (completed && meta && !meta.wasCompleted) {
        soundEngine.playCompleteTick(audioFlagRef.current)
        recordRhythm({ tasksCompleted: 1 })
        showTicket(
          createSessionTicket({
            taskTitle: meta.title,
            boardTitle: meta.boardTitle,
            durationSeconds: meta.duration,
            mode: 'pomodoro',
            kind: 'task_done',
          }),
        )
      }
      refreshTodayInBackground()
    } catch (error) {
      handleBoardMutationFailure(error, boardId, -1, 'That task could not be updated.')
    }
  }

  async function logFocusSession(
    boardId: string,
    taskId: string,
    input: { addedSeconds: number; completedPomodoros: number },
  ) {
    const now = new Date().toISOString()
    const ok = await runBoardMutation(
      boardId,
      (current) => logFocusSessionInBoard(current, taskId, input, actorId(), now),
      () => getRepository().logFocusSession(boardId, taskId, input),
      'That focus session could not be saved.',
    )
    if (ok) {
      recordRhythm({ focusSeconds: input.addedSeconds, pomodoros: input.completedPomodoros })
    }
    refreshTodayInBackground()
  }

  function countOpenStarred(): number {
    const seen = new Set<string>()
    for (const task of todayRef.current?.tasks ?? []) {
      if (!task.completed && task.isTodayFocus) seen.add(`${task.boardId}:${task.id}`)
    }
    for (const task of todayRef.current?.attachable ?? []) {
      if (!task.completed && task.isTodayFocus) seen.add(`${task.boardId}:${task.id}`)
    }
    if (boardRef.current) {
      for (const task of boardRef.current.tasks) {
        const key = `${boardRef.current.id}:${task.id}`
        if (!task.completed && task.isTodayFocus) seen.add(key)
        else if (task.completed || !task.isTodayFocus) seen.delete(key)
      }
    }
    return seen.size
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
          return (task.dueDate !== null && task.dueDate <= current.day) || task.scheduledDate === current.day
        })
        .map((task) => (matches(task) ? { ...task, isTodayFocus: false } : task))
    }
    const attachable = current.attachable.map((task) => (matches(task) ? { ...task, isTodayFocus } : task))
    const next: TodayPayload = { ...current, tasks, attachable }
    todayRef.current = next
    setToday(next)
  }

  async function toggleTodayFocus(boardId: string, taskId: string, isTodayFocus: boolean) {
    if (isTodayFocus) {
      const existing =
        (boardRef.current?.id === boardId && boardRef.current.tasks.find((t) => t.id === taskId)?.isTodayFocus) ||
        todayRef.current?.tasks.find((t) => t.boardId === boardId && t.id === taskId)?.isTodayFocus ||
        todayRef.current?.attachable.find((t) => t.boardId === boardId && t.id === taskId)?.isTodayFocus
      if (!existing && countOpenStarred() >= MAX_FOCUS_STARS) {
        pushToast({
          message: `Today’s Focus holds up to ${MAX_FOCUS_STARS} tasks.`,
          detail: 'Unpin one slot first.',
          duration: 3200,
        })
        return
      }
    }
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

  function patchTodayClearSchedule(boardId: string, taskId: string) {
    const current = todayRef.current
    if (!current) return
    const matches = (task: { boardId: string; id: string }) => task.boardId === boardId && task.id === taskId
    const strip = <T extends { scheduledDate?: string; scheduledStartMinute?: number; scheduledDurationMinutes?: number }>(
      task: T,
    ): T => {
      const next = { ...task }
      delete next.scheduledDate
      delete next.scheduledStartMinute
      delete next.scheduledDurationMinutes
      return next
    }
    const tasks = current.tasks
      .map((task) => (matches(task) ? strip(task) : task))
      .filter((task) => {
        if (!matches(task)) return true
        const dueTodayOrOverdue = task.dueDate !== null && task.dueDate <= current.day
        return Boolean(task.isTodayFocus) || dueTodayOrOverdue || task.completed
      })
    const attachable = current.attachable.map((task) => (matches(task) ? strip(task) : task))
    const next: TodayPayload = { ...current, tasks, attachable }
    todayRef.current = next
    setToday(next)
  }

  async function clearSchedule(boardId: string, taskId: string) {
    patchTodayClearSchedule(boardId, taskId)
    const now = new Date().toISOString()
    await runBoardMutation(
      boardId,
      (current) => clearScheduleInBoard(current, taskId, actorId(), now),
      () => getRepository().clearSchedule(boardId, taskId),
      'That block could not be removed.',
    )
    refreshTodayInBackground()
  }

  function openTriage() {
    if (!canFetchWorkspaceData()) return
    setTriageOpen(true)
    void refreshToday()
  }

  function closeTriage() {
    setTriageOpen(false)
  }

  function openShutdown() {
    if (!canFetchWorkspaceData()) return
    setShutdownOpen(true)
    void refreshToday()
  }

  function closeShutdown() {
    setShutdownOpen(false)
  }

  function deleteTask(boardId: string, taskId: string) {
    const current = boardRef.current
    if (!current || current.id !== boardId) return
    const task = current.tasks.find((candidate) => candidate.id === taskId)
    if (!task) return

    void commitPendingDelete()

    const snapshot: Task = { ...task, tags: [...task.tags] }
    const removed = deleteTaskInBoard(current, taskId)
    if (removed === current) return
    const stamped = { ...removed, updatedAt: new Date().toISOString(), updatedBy: actorId() }
    beginBoardMutation(boardId)
    setBoardState(stamped)
    syncBoardSummary(stamped)
    setActiveTaskId((openId) => (openId === taskId ? null : openId))
    setCursorTaskId((cur) => (cur === taskId ? null : cur))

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
    if (!canFetchWorkspaceData()) return
    setRefreshing(true)
    try {
      await commitPendingDelete()
      const [boardList, userList, todayPayload] = await Promise.all([
        getRepository().listBoards(),
        sessionRef.current?.role === 'admin' ? getRepository().listUsers() : Promise.resolve(usersRef.current),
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
    captureOpen,
    setCaptureOpen,
    capturePrefill,
    setCapturePrefill,
    cursorTaskId,
    setCursorTaskId,
    createTask,
    updateTask,
    moveTask,
    setTaskCompleted,
    setTaskCompletedAnywhere,
    deleteTask,
    logFocusSession,
    toggleTodayFocus,
    scheduleTask,
    clearSchedule,
    triageOpen,
    openTriage,
    closeTriage,
    shutdownOpen,
    openShutdown,
    closeShutdown,
    tomorrowIntent,
    setTomorrowIntent,
    offClock,
    offClockReceipt,
    clockOut,
    dismissOffClock,
    rhythmHistory,
    recordRhythm,
    activeTicket,
    showTicket,
    dismissTicket,
    keycapEcho,
    echoKey,
    keycapHudEnabled,
    setKeycapHudEnabled,
    addColumn,
    renameColumn,
    moveColumn,
    deleteColumn,
    createBoard,
    renameBoard,
    setBoardMode,
    setBoardHideAdmins,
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
