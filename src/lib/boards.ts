import {
  DEFAULT_COLUMNS,
  addColumnInBoard,
  clearScheduleInBoard,
  createTaskInBoard,
  deleteColumnInBoard,
  deleteTaskInBoard,
  logFocusSessionInBoard,
  moveColumnInBoard,
  moveTaskInBoard,
  renameColumnInBoard,
  scheduleTaskInBoard,
  setCompletedInBoard,
  summarizeBoard,
  toggleTodayFocusInBoard,
  updateTaskInBoard,
} from '@/lib/workspace/board-ops'
import { boardToJson, boardToMarkdown, boardExportFilename } from '@/lib/workspace/export'
import type {
  BoardAccess,
  BoardAccent,
  BoardShare,
  BoardSizeWarning,
  BoardSummary,
  BoardWithTasks,
  Task,
  TodayBoard,
  TodayFocusEntry,
  TodayPayload,
  TodayTask,
} from '@/lib/workspace/types'
import { boardAccessFor, canCreateBoard, canManageBoard, canMutateBoard } from './authz'
import { HttpError } from './http-error'
import { newId, nowIso } from './ids'
import {
  SCHEMA_VERSION,
  type BoardFile,
  type BoardIndexEntry,
  type MutationOp,
  type StoredUser,
  type TodayQuery,
} from './schemas'
import {
  BOARD_SIZE_WARNING_BYTES,
  loadBoardIndexFile,
  loadUsersFile,
  readBoardFile,
  removeBoardFile,
  updateBoardIndexFile,
  writeBoardFile,
  type LoadedBoardFile,
} from './store/files'
import { FileConflictError, FileNotFoundError, type StoredFile } from './store/transport'
import { toPublicUsers } from './users'

export const BOARD_FORBIDDEN_MESSAGE = 'You don’t have access to this board.'
export const BOARD_CONFLICT_MESSAGE = 'Updated elsewhere—loaded latest board'
const OWNER_ONLY_MESSAGE = 'Only the board owner can manage this board.'
const VIEW_ONLY_MESSAGE = 'You have view-only access to this board.'

export interface BoardPayload {
  board: BoardWithTasks
  sha: string
  access: BoardAccess
  sizeWarning: BoardSizeWarning | null
}

export interface BoardListPayload {
  boards: BoardSummary[]
  shas: Record<string, string>
}

export interface BoardExportResult {
  filename: string
  content: string
  format: 'json' | 'markdown'
}

function stripBoard(board: BoardFile): BoardWithTasks {
  const { schemaVersion: _schemaVersion, ...rest } = board
  return rest
}

function toBoardFile(board: BoardWithTasks): BoardFile {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: board.id,
    title: board.title,
    ownerId: board.ownerId,
    createdAt: board.createdAt,
    updatedAt: board.updatedAt,
    updatedBy: board.updatedBy,
    accent: board.accent ?? 'terracotta',
    shares: board.shares.map((share) => ({ ...share })),
    columns: board.columns,
    tasks: board.tasks,
  }
}

function toIndexEntry(board: Pick<BoardFile, 'id' | 'title' | 'ownerId' | 'accent' | 'createdAt' | 'updatedAt' | 'updatedBy' | 'shares'>): BoardIndexEntry {
  return {
    id: board.id,
    title: board.title,
    ownerId: board.ownerId,
    accent: board.accent ?? 'terracotta',
    createdAt: board.createdAt,
    updatedAt: board.updatedAt,
    updatedBy: board.updatedBy,
    shares: board.shares.map((share) => ({ ...share })),
  }
}

function sizeWarningFor(sizeBytes: number): BoardSizeWarning | null {
  return sizeBytes > BOARD_SIZE_WARNING_BYTES
    ? { sizeBytes, thresholdBytes: BOARD_SIZE_WARNING_BYTES }
    : null
}

function payloadFor(record: LoadedBoardFile, access: BoardAccess): BoardPayload {
  const sizeWarning = sizeWarningFor(record.sizeBytes)
  const board: BoardWithTasks = { ...stripBoard(record.board), access, sizeWarning }
  return { board, sha: record.sha, access, sizeWarning }
}

interface AccessibleBoard {
  record: LoadedBoardFile
  access: BoardAccess
}

/** Unauthorized and nonexistent boards both return the same 403 so IDs cannot be probed. */
async function loadAccessibleBoard(user: StoredUser, boardId: string): Promise<AccessibleBoard> {
  const record = await readBoardFile(boardId)
  if (!record) throw new HttpError(403, BOARD_FORBIDDEN_MESSAGE)
  const access = boardAccessFor(user, record.board)
  if (!access) throw new HttpError(403, BOARD_FORBIDDEN_MESSAGE)
  return { record, access }
}

function conflictError(record: LoadedBoardFile, access: BoardAccess): HttpError {
  const payload = payloadFor(record, access)
  return new HttpError(409, BOARD_CONFLICT_MESSAGE, {
    code: 'conflict',
    details: { board: payload.board, sha: payload.sha },
  })
}

/** Builds a 409 that carries the latest accessible board state and its sha. */
async function latestConflict(user: StoredUser, boardId: string, known?: AccessibleBoard): Promise<HttpError> {
  if (known) return conflictError(known.record, known.access)
  const record = await readBoardFile(boardId)
  const access = record ? boardAccessFor(user, record.board) : null
  if (record && access) return conflictError(record, access)
  return new HttpError(409, BOARD_CONFLICT_MESSAGE, { code: 'conflict' })
}

function recordFromWritten(board: BoardFile, written: StoredFile): LoadedBoardFile {
  return { board, sha: written.sha, sizeBytes: written.size, content: written.content }
}

// -------------------------------------------------------------------- queries

export async function listBoardsForUser(user: StoredUser): Promise<BoardListPayload> {
  const index = await loadBoardIndexFile()
  const shas: Record<string, string> = {}
  const boards: BoardSummary[] = []

  for (const entry of index.entries) {
    // The index lets us skip reading board files for boards this member cannot open.
    if (!boardAccessFor(user, entry)) continue
    const record = await readBoardFile(entry.id)
    if (!record) continue
    const access = boardAccessFor(user, record.board)
    if (!access) continue
    const board = stripBoard(record.board)
    boards.push(summarizeBoard({ ...board, access }))
    shas[entry.id] = record.sha
  }

  boards.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  return { boards, shas }
}

export async function getBoardForUser(user: StoredUser, boardId: string): Promise<BoardPayload> {
  const { record, access } = await loadAccessibleBoard(user, boardId)
  return payloadFor(record, access)
}

// -------------------------------------------------------------------- writes

export interface CreateBoardParams {
  title: string
  accent?: BoardAccent
}

export async function createBoardForUser(user: StoredUser, input: CreateBoardParams): Promise<BoardPayload> {
  if (!canCreateBoard(user)) throw new HttpError(403, 'Administrator access is required to create boards.')

  const now = nowIso()
  const title = input.title.trim().replace(/\s+/g, ' ')
  if (!title) throw new HttpError(422, 'Board title is required.')
  if (title.length > 80) throw new HttpError(422, 'Board title must be 80 characters or fewer.')

  let boardFile: BoardFile | null = null
  let written: StoredFile | null = null
  for (let attempt = 0; attempt < 5 && !boardFile; attempt += 1) {
    const candidate: BoardFile = {
      schemaVersion: SCHEMA_VERSION,
      id: newId('board'),
      title,
      ownerId: user.id,
      createdAt: now,
      updatedAt: now,
      updatedBy: user.id,
      accent: input.accent ?? 'terracotta',
      shares: [],
      columns: DEFAULT_COLUMNS.map((column) => ({ id: newId('col'), title: column.title, isDone: column.isDone })),
      tasks: [],
    }
    try {
      // Two-file safety: write boards/{id}.json first, then update boards/index.json.
      written = await writeBoardFile(candidate, null, `Create board ${candidate.id}`)
      boardFile = candidate
    } catch (error) {
      if (error instanceof FileConflictError && attempt < 4) continue
      throw error
    }
  }
  if (!boardFile || !written) throw new FileConflictError('Could not allocate a new board id.')

  const createdFile = boardFile
  try {
    await updateBoardIndexFile((entries) => ({
      entries: [...entries.filter((entry) => entry.id !== createdFile.id), toIndexEntry(createdFile)],
      result: undefined,
    }))
  } catch (error) {
    // Roll back the orphaned board file so a failed create leaves no trace.
    try {
      await removeBoardFile(createdFile.id, written.sha, `Roll back board ${createdFile.id}`)
    } catch {
      // Best effort only.
    }
    throw error
  }

  return payloadFor(recordFromWritten(createdFile, written), 'owner')
}

export interface UpdateBoardParams {
  expectedSha: string
  title?: string
  accent?: BoardAccent
  shares?: Array<{ userId: string; role: 'editor' | 'viewer' }>
}

export async function updateBoardForUser(
  user: StoredUser,
  boardId: string,
  input: UpdateBoardParams,
): Promise<BoardPayload> {
  const { record, access } = await loadAccessibleBoard(user, boardId)
  if (!canManageBoard(user, record.board)) throw new HttpError(403, OWNER_ONLY_MESSAGE)
  if (record.sha !== input.expectedSha) throw await latestConflict(user, boardId, { record, access })

  const next: BoardFile = {
    ...record.board,
    shares: record.board.shares.map((share) => ({ ...share })),
    columns: [...record.board.columns],
    tasks: [...record.board.tasks],
  }

  if (input.title !== undefined) {
    const title = input.title.trim().replace(/\s+/g, ' ')
    if (!title) throw new HttpError(422, 'Board title is required.')
    if (title.length > 80) throw new HttpError(422, 'Board title must be 80 characters or fewer.')
    next.title = title
  }
  if (input.accent !== undefined) next.accent = input.accent

  if (input.shares !== undefined) {
    const { users } = await loadUsersFile()
    const known = new Map(users.map((candidate) => [candidate.id, candidate]))
    const seen = new Set<string>()
    const shares: BoardShare[] = []
    for (const share of input.shares) {
      if (!known.has(share.userId)) throw new HttpError(422, 'That user no longer exists.')
      if (share.userId === record.board.ownerId) {
        throw new HttpError(422, 'The board owner already has full access.')
      }
      if (seen.has(share.userId)) continue
      seen.add(share.userId)
      shares.push({ userId: share.userId, role: share.role })
    }
    next.shares = shares
  }

  next.updatedAt = nowIso()
  next.updatedBy = user.id

  let written: StoredFile
  try {
    // Strict optimistic concurrency: GitHub receives the sha the client loaded.
    written = await writeBoardFile(next, input.expectedSha, `Update board ${boardId}`)
  } catch (error) {
    if (error instanceof FileConflictError) throw await latestConflict(user, boardId)
    throw error
  }

  await updateBoardIndexFile((entries) => {
    const entry = toIndexEntry(next)
    const exists = entries.some((candidate) => candidate.id === next.id)
    return {
      entries: exists ? entries.map((candidate) => (candidate.id === next.id ? entry : candidate)) : [...entries, entry],
      result: undefined,
    }
  })

  return payloadFor(recordFromWritten(next, written), access)
}

export async function deleteBoardForUser(user: StoredUser, boardId: string, expectedSha: string): Promise<void> {
  const { record, access } = await loadAccessibleBoard(user, boardId)
  if (!canManageBoard(user, record.board)) throw new HttpError(403, OWNER_ONLY_MESSAGE)
  if (record.sha !== expectedSha) throw await latestConflict(user, boardId, { record, access })

  // Two-file safety: remove from boards/index.json first, then delete the board file.
  await updateBoardIndexFile((entries) => ({
    entries: entries.filter((entry) => entry.id !== boardId),
    result: undefined,
  }))

  let shaToRemove: string | null = record.sha
  for (let attempt = 0; attempt < 4 && shaToRemove; attempt += 1) {
    try {
      await removeBoardFile(boardId, shaToRemove, `Delete board ${boardId}`)
      shaToRemove = null
    } catch (error) {
      if (error instanceof FileNotFoundError) {
        shaToRemove = null
      } else if (error instanceof FileConflictError) {
        // The file changed after it was unlisted; clean up using its current sha.
        const latest = await readBoardFile(boardId)
        shaToRemove = latest ? latest.sha : null
      } else {
        throw error
      }
    }
  }
}

export interface BoardMutationResult extends BoardPayload {
  task?: Task
}

export async function applyBoardMutation(
  user: StoredUser,
  boardId: string,
  input: { expectedSha: string; op: MutationOp },
): Promise<BoardMutationResult> {
  const { record, access } = await loadAccessibleBoard(user, boardId)
  if (!canMutateBoard(user, record.board)) throw new HttpError(403, VIEW_ONLY_MESSAGE)
  if (record.sha !== input.expectedSha) throw await latestConflict(user, boardId, { record, access })

  const current = stripBoard(record.board)
  const now = nowIso()
  const { board: next, task } = applyOp(current, input.op, user.id, now)

  // No-op edits (e.g. saving an unchanged field) do not consume a write.
  if (next === current) {
    const payload = payloadFor(record, access)
    return task ? { ...payload, task } : payload
  }

  const stamped: BoardWithTasks = { ...next, updatedAt: now, updatedBy: user.id }
  const nextFile = toBoardFile(stamped)

  let written: StoredFile
  try {
    written = await writeBoardFile(nextFile, input.expectedSha, `Update board ${boardId}`)
  } catch (error) {
    if (error instanceof FileConflictError) throw await latestConflict(user, boardId)
    throw error
  }

  const payload = payloadFor(recordFromWritten(nextFile, written), access)
  return task ? { ...payload, task } : payload
}

function applyOp(
  current: BoardWithTasks,
  op: MutationOp,
  actorId: string,
  now: string,
): { board: BoardWithTasks; task?: Task } {
  switch (op.type) {
    case 'column.add':
      return { board: addColumnInBoard(current, op.title, newId('col'), now, actorId) }
    case 'column.rename':
      return { board: renameColumnInBoard(current, op.columnId, op.title, now, actorId) }
    case 'column.move':
      return { board: moveColumnInBoard(current, op.columnId, op.direction, now, actorId) }
    case 'column.delete':
      return { board: deleteColumnInBoard(current, op.columnId, op.moveTasksTo, actorId, now) }
    case 'task.create': {
      const created = createTaskInBoard(
        current,
        {
          boardId: current.id,
          columnId: op.columnId,
          title: op.title,
          description: op.description,
          priority: op.priority,
          tags: op.tags,
          dueDate: op.dueDate,
        },
        actorId,
        now,
      )
      return { board: created.board, task: created.task }
    }
    case 'task.update':
      return { board: updateTaskInBoard(current, op.taskId, op.patch, actorId, now) }
    case 'task.delete':
      return { board: deleteTaskInBoard(current, op.taskId) }
    case 'task.move':
      return { board: moveTaskInBoard(current, op.taskId, { columnId: op.columnId, index: op.index }, actorId, now) }
    case 'task.setCompleted':
      return { board: setCompletedInBoard(current, op.taskId, op.completed, actorId, now, newId('col')) }
    case 'logFocusSession':
      return {
        board: logFocusSessionInBoard(
          current,
          op.taskId,
          { addedSeconds: op.addedSeconds, completedPomodoros: op.completedPomodoros },
          actorId,
          now,
        ),
      }
    case 'toggleTodayFocus':
      return { board: toggleTodayFocusInBoard(current, op.taskId, op.isTodayFocus, actorId, now) }
    case 'scheduleTask':
      return {
        board: scheduleTaskInBoard(
          current,
          op.taskId,
          {
            scheduledDate: op.scheduledDate,
            scheduledStartMinute: op.scheduledStartMinute,
            scheduledDurationMinutes: op.scheduledDurationMinutes,
          },
          actorId,
          now,
        ),
      }
    case 'clearSchedule':
      return { board: clearScheduleInBoard(current, op.taskId, actorId, now) }
    default: {
      const exhaustive: never = op
      throw new HttpError(422, `Unsupported mutation: ${String(exhaustive)}`)
    }
  }
}

// -------------------------------------------------------------- cross-board today

const ATTACHABLE_LIMIT = 200
const PRIORITY_ORDER: Record<Task['priority'], number> = { high: 0, medium: 1, low: 2 }

/**
 * Resolves the UTC instant range covering `day` in the caller's timezone.
 * `tzOffset` is `Date.prototype.getTimezoneOffset()` (minutes behind UTC), so
 * local midnight sits at UTC + offset.
 */
export function todayRange(day: string, tzOffsetMinutes: number): { start: number; end: number } {
  const [year, month, date] = day.split('-').map(Number)
  const start = Date.UTC(year, month - 1, date) + tzOffsetMinutes * 60_000
  return { start, end: start + 86_400_000 }
}

function isoInRange(iso: string | undefined, range: { start: number; end: number }): boolean {
  if (!iso) return false
  const time = Date.parse(iso)
  return !Number.isNaN(time) && time >= range.start && time < range.end
}

function toTodayTask(board: BoardWithTasks, role: BoardAccess, task: Task): TodayTask {
  const column = board.columns.find((candidate) => candidate.id === task.columnId)
  return {
    ...task,
    boardTitle: board.title,
    boardAccent: board.accent ?? 'terracotta',
    boardRole: role,
    columnTitle: column?.title ?? '',
    editable: role !== 'viewer',
  }
}

function compareTodayTasks(a: TodayTask, b: TodayTask): number {
  if (a.dueDate !== b.dueDate) {
    if (!a.dueDate) return 1
    if (!b.dueDate) return -1
    return a.dueDate.localeCompare(b.dueDate)
  }
  const priority = PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]
  if (priority !== 0) return priority
  return a.title.localeCompare(b.title)
}

/**
 * Aggregates one day across every board the member can open. Boards without
 * access are skipped before their file is read, so nothing leaks.
 */
export async function getTodayForUser(user: StoredUser, query: TodayQuery = {}): Promise<TodayPayload> {
  const day = query.day ?? new Date().toISOString().slice(0, 10)
  const range = todayRange(day, query.tzOffset ?? 0)
  const index = await loadBoardIndexFile()

  const boards: TodayBoard[] = []
  const tasks: TodayTask[] = []
  const attachable: TodayTask[] = []
  const completedToday: TodayTask[] = []
  const focusEntries: Array<{ task: TodayFocusEntry; updatedAt: string }> = []
  let focusSeconds = 0
  let pomodoros = 0

  for (const entry of index.entries) {
    if (!boardAccessFor(user, entry)) continue
    const record = await readBoardFile(entry.id)
    if (!record) continue
    const role = boardAccessFor(user, record.board)
    if (!role) continue

    const board = stripBoard(record.board)
    boards.push({
      id: board.id,
      name: board.title,
      accent: board.accent ?? 'terracotta',
      role,
      sha: record.sha,
      editable: role !== 'viewer',
    })

    for (const task of board.tasks) {
      const view = toTodayTask(board, role, task)
      if (!task.completed) {
        const overdue = task.dueDate !== null && task.dueDate < day
        const dueToday = task.dueDate === day
        const starred = task.isTodayFocus === true
        const scheduledToday = task.scheduledDate === day
        if (overdue || dueToday || starred || scheduledToday) tasks.push(view)
        attachable.push(view)
      } else if (isoInRange(task.completedAt, range)) {
        completedToday.push(view)
      }

      const seconds = task.timeSpentSeconds ?? 0
      if (seconds > 0 && isoInRange(task.updatedAt, range)) {
        const taskPomodoros = task.pomodoroCount ?? 0
        focusSeconds += seconds
        pomodoros += taskPomodoros
        focusEntries.push({
          updatedAt: task.updatedAt,
          task: {
            boardId: board.id,
            boardTitle: board.title,
            boardAccent: board.accent ?? 'terracotta',
            taskId: task.id,
            title: task.title,
            seconds,
            pomodoros: taskPomodoros,
            completed: task.completed,
          },
        })
      }
    }
  }

  boards.sort((a, b) => a.name.localeCompare(b.name))
  tasks.sort(compareTodayTasks)
  completedToday.sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
  attachable.sort((a, b) => {
    const starred = Number(Boolean(b.isTodayFocus)) - Number(Boolean(a.isTodayFocus))
    return starred || compareTodayTasks(a, b)
  })
  focusEntries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

  return {
    day,
    boards,
    tasks,
    attachable: attachable.slice(0, ATTACHABLE_LIMIT),
    completedToday,
    focus: {
      seconds: focusSeconds,
      pomodoros,
      entries: focusEntries.map((item) => item.task),
    },
  }
}

export async function exportBoardForUser(
  user: StoredUser,
  boardId: string,
  format: 'json' | 'markdown',
): Promise<BoardExportResult> {
  const { record } = await loadAccessibleBoard(user, boardId)
  const board = stripBoard(record.board)
  const { users } = await loadUsersFile()
  const publicUsers = toPublicUsers(users)
  const content = format === 'json' ? boardToJson(board, publicUsers) : boardToMarkdown(board, publicUsers)
  return { filename: boardExportFilename(board, format), content, format }
}
