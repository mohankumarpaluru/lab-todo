import { WorkspaceError } from './errors'
import type {
  Board,
  BoardMode,
  BoardShare,
  BoardSummary,
  BoardWithTasks,
  Column,
  CreateTaskInput,
  Priority,
  Task,
  TaskPatch,
  TaskSchedule,
} from './types'

export function resolveBoardMode(board: Pick<Board, 'mode'> | null | undefined): BoardMode {
  return board?.mode === 'team' ? 'team' : 'individual'
}

export function isSoloBoard(board: Pick<Board, 'shares'>): boolean {
  return board.shares.length === 0
}

export const DEFAULT_COLUMNS: Array<Pick<Column, 'title' | 'isDone'>> = [
  { title: 'Backlog', isDone: false },
  { title: 'Todo', isDone: false },
  { title: 'In Progress', isDone: false },
  { title: 'Done', isDone: true },
]

const PRIORITY_VALUES: Priority[] = ['low', 'medium', 'high']
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

export function createId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`
}

function byOrder(a: Task, b: Task): number {
  return a.order - b.order || a.createdAt.localeCompare(b.createdAt)
}

function cloneTasks(tasks: Task[]): Task[] {
  return tasks.map((task) => ({ ...task, tags: [...task.tags] }))
}

/** Gives every column a gap-free 0..n-1 order so inserts and drops stay simple. */
export function normalizeTaskOrder(tasks: Task[]): Task[] {
  const grouped = new Map<string, Task[]>()
  for (const task of tasks) {
    const list = grouped.get(task.columnId) ?? []
    list.push(task)
    grouped.set(task.columnId, list)
  }
  const ordered: Task[] = []
  for (const list of grouped.values()) {
    list.sort(byOrder)
    list.forEach((task, index) => {
      task.order = index
    })
    ordered.push(...list)
  }
  return ordered
}

export function columnTasks(tasks: Task[], columnId: string, excludeTaskId?: string): Task[] {
  return tasks
    .filter((task) => task.columnId === columnId && task.id !== excludeTaskId)
    .sort(byOrder)
}

export function firstNonDoneColumn(columns: Column[]): Column | undefined {
  return columns.find((column) => !column.isDone)
}

export function normalizeTags(tags: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of tags) {
    const tag = raw.trim().replace(/^#+/, '').toLowerCase().slice(0, 24)
    if (!tag || seen.has(tag)) continue
    seen.add(tag)
    out.push(tag)
    if (out.length === 8) break
  }
  return out
}

export function normalizeDueDate(value: string | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null
  if (!DATE_ONLY.test(value)) throw new WorkspaceError('Enter a valid due date.')
  const parsed = new Date(`${value}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) throw new WorkspaceError('Enter a valid due date.')
  return value
}

function normalizeTitle(value: string, label: string, max: number): string {
  const title = value.trim().replace(/\s+/g, ' ')
  if (!title) throw new WorkspaceError(`${label} is required.`)
  if (title.length > max) throw new WorkspaceError(`${label} must be ${max} characters or fewer.`)
  return title
}

export function summarizeBoard(
  board: BoardWithTasks,
  options?: { adminIds?: ReadonlySet<string> },
): BoardSummary {
  const doneCount = board.tasks.filter((task) => task.completed).length
  let focusSeconds = 0
  let pomodoroCount = 0
  let adminAssignedTaskCount = 0
  for (const task of board.tasks) {
    focusSeconds += task.timeSpentSeconds ?? 0
    pomodoroCount += task.pomodoroCount ?? 0
    if (options?.adminIds && task.assigneeId && options.adminIds.has(task.assigneeId)) {
      adminAssignedTaskCount += 1
    }
  }
  return {
    id: board.id,
    title: board.title,
    ownerId: board.ownerId,
    createdAt: board.createdAt,
    updatedAt: board.updatedAt,
    updatedBy: board.updatedBy,
    shares: board.shares.map((share) => ({ ...share })),
    accent: board.accent,
    mode: resolveBoardMode(board),
    ...(board.hideAdminsFromMembers !== undefined ? { hideAdminsFromMembers: board.hideAdminsFromMembers } : null),
    ...(board.canAssignTasks !== undefined ? { canAssignTasks: board.canAssignTasks } : null),
    ...(board.defaultAssigneeId !== undefined ? { defaultAssigneeId: board.defaultAssigneeId } : null),
    ...(board.members !== undefined ? { members: board.members.map((member) => ({ ...member })) } : null),
    ...(options?.adminIds ? { adminAssignedTaskCount } : null),
    access: board.access,
    columns: board.columns.map((column) => ({ ...column })),
    totalCount: board.tasks.length,
    doneCount,
    openCount: board.tasks.length - doneCount,
    focusSeconds,
    pomodoroCount,
  }
}

/** Keeps completedAt in lockstep with completion state. */
function applyCompletedState(task: Task, completed: boolean, now: string): void {
  if (completed) {
    if (!task.completedAt) task.completedAt = now
  } else if (task.completedAt !== undefined) {
    delete task.completedAt
  }
  task.completed = completed
}

export function moveTaskInBoard(
  board: BoardWithTasks,
  taskId: string,
  target: { columnId: string; index: number },
  actorId: string,
  now: string,
): BoardWithTasks {
  const tasks = cloneTasks(board.tasks)
  const task = tasks.find((candidate) => candidate.id === taskId)
  const toColumn = board.columns.find((column) => column.id === target.columnId)
  if (!task || !toColumn) return board

  const sourceColumnId = task.columnId
  const fromColumn = board.columns.find((column) => column.id === sourceColumnId)
  const originalIndex = columnTasks(tasks, sourceColumnId).findIndex((candidate) => candidate.id === taskId)
  const others = columnTasks(tasks, toColumn.id, taskId)
  const index = Math.max(0, Math.min(target.index, others.length))

  if (sourceColumnId === toColumn.id && index === originalIndex) return board

  if (toColumn.isDone) {
    if (!fromColumn?.isDone) task.previousColumnId = sourceColumnId
    applyCompletedState(task, true, now)
  } else {
    applyCompletedState(task, false, now)
    if (fromColumn?.isDone) task.previousColumnId = null
  }

  task.columnId = toColumn.id
  task.updatedBy = actorId
  task.updatedAt = now

  others.splice(index, 0, task)
  others.forEach((candidate, position) => {
    candidate.order = position
  })

  if (sourceColumnId !== toColumn.id) {
    columnTasks(tasks, sourceColumnId, taskId).forEach((candidate, position) => {
      candidate.order = position
    })
  }

  return { ...board, tasks: normalizeTaskOrder(tasks) }
}

export function setCompletedInBoard(
  board: BoardWithTasks,
  taskId: string,
  completed: boolean,
  actorId: string,
  now: string,
  newColumnId?: string,
): BoardWithTasks {
  const tasks = cloneTasks(board.tasks)
  const task = tasks.find((candidate) => candidate.id === taskId)
  if (!task) return board
  if (task.completed === completed) return board

  let columns = [...board.columns]
  const sourceColumn = columns.find((column) => column.id === task.columnId)

  if (completed) {
    let doneColumn = columns.find((column) => column.isDone)
    if (!doneColumn) {
      doneColumn = { id: newColumnId ?? createId('col'), title: 'Done', isDone: true }
      columns = [...columns, doneColumn]
    }
    if (!sourceColumn?.isDone) task.previousColumnId = sourceColumn?.id ?? null
    applyCompletedState(task, true, now)
    task.columnId = doneColumn.id
    const done = columnTasks(tasks, doneColumn.id, taskId)
    done.unshift(task)
    done.forEach((candidate, position) => {
      candidate.order = position
    })
  } else {
    const previous = task.previousColumnId
      ? columns.find((column) => column.id === task.previousColumnId && !column.isDone)
      : undefined
    const target = previous ?? firstNonDoneColumn(columns)
    applyCompletedState(task, false, now)
    task.previousColumnId = null
    if (target) {
      task.columnId = target.id
      const list = columnTasks(tasks, target.id, taskId)
      list.unshift(task)
      list.forEach((candidate, position) => {
        candidate.order = position
      })
    }
  }

  if (sourceColumn) {
    columnTasks(tasks, sourceColumn.id, taskId).forEach((candidate, position) => {
      candidate.order = position
    })
  }

  task.updatedBy = actorId
  task.updatedAt = now
  return { ...board, columns, tasks: normalizeTaskOrder(tasks) }
}

export function createTaskInBoard(
  board: BoardWithTasks,
  input: CreateTaskInput,
  actorId: string,
  now: string,
  options?: { activeNonAdminEditorIds?: string[] },
): { board: BoardWithTasks; task: Task } {
  const column = board.columns.find((candidate) => candidate.id === input.columnId)
  if (!column) throw new WorkspaceError('That column no longer exists.')
  const title = normalizeTitle(input.title, 'Task title', 200)
  const priority: Priority = input.priority && PRIORITY_VALUES.includes(input.priority) ? input.priority : 'medium'

  const mode = resolveBoardMode(board)
  let defaultAssigneeId: string | null
  if (board.hideAdminsFromMembers) {
    if (mode === 'individual') {
      defaultAssigneeId = null
    } else if (input.assigneeId !== undefined) {
      defaultAssigneeId = input.assigneeId
    } else if (options?.activeNonAdminEditorIds?.length === 1) {
      defaultAssigneeId = options.activeNonAdminEditorIds[0]
    } else {
      defaultAssigneeId = null
    }
  } else {
    defaultAssigneeId =
      mode === 'individual' || board.shares.length === 0 ? board.ownerId : (input.assigneeId ?? null)
  }

  const tasks = cloneTasks(board.tasks)
  const task: Task = {
    id: createId('task'),
    boardId: board.id,
    columnId: column.id,
    title,
    description: input.description ?? '',
    priority,
    tags: normalizeTags(input.tags ?? []),
    dueDate: normalizeDueDate(input.dueDate ?? null),
    completed: column.isDone,
    ...(column.isDone ? { completedAt: now } : null),
    previousColumnId: column.isDone ? firstNonDoneColumn(board.columns)?.id ?? null : null,
    order: columnTasks(tasks, column.id).length,
    assigneeId: defaultAssigneeId,
    createdBy: actorId,
    updatedBy: actorId,
    createdAt: now,
    updatedAt: now,
  }
  tasks.push(task)
  return { board: { ...board, tasks: normalizeTaskOrder(tasks) }, task }
}

export function updateTaskInBoard(
  board: BoardWithTasks,
  taskId: string,
  patch: TaskPatch,
  actorId: string,
  now: string,
): BoardWithTasks {
  const tasks = cloneTasks(board.tasks)
  const task = tasks.find((candidate) => candidate.id === taskId)
  if (!task) throw new WorkspaceError('That task no longer exists.')

  const next: TaskPatch = {}
  if (patch.title !== undefined) next.title = normalizeTitle(patch.title, 'Task title', 200)
  if (patch.description !== undefined) {
    if (patch.description.length > 20_000) throw new WorkspaceError('Descriptions are limited to 20,000 characters.')
    next.description = patch.description
  }
  if (patch.priority !== undefined) {
    if (!PRIORITY_VALUES.includes(patch.priority)) throw new WorkspaceError('Choose a valid priority.')
    next.priority = patch.priority
  }
  if (patch.tags !== undefined) next.tags = normalizeTags(patch.tags)
  if (patch.dueDate !== undefined) next.dueDate = normalizeDueDate(patch.dueDate)
  if (patch.assigneeId !== undefined) next.assigneeId = patch.assigneeId

  const changed = (Object.keys(next) as Array<keyof TaskPatch>).some((key) => {
    const before = task[key]
    const after = next[key]
    if (key === 'assigneeId') return (before ?? null) !== (after ?? null)
    if (Array.isArray(before) && Array.isArray(after)) return before.join('\u0000') !== after.join('\u0000')
    return before !== after
  })
  if (!changed) return board

  Object.assign(task, next, { updatedBy: actorId, updatedAt: now })
  return { ...board, tasks }
}

/**
 * Applies board mode, share, and hide-admins transitions deterministically:
 * 1) Always unassign open tasks belonging to removed members or editors downgraded to viewer
 *    (regardless of current mode so stale assignees never leak after team -> individual).
 *    Completed tasks preserve their assigneeId for historical attribution (unless step 2 applies).
 * 2) When hideAdminsFromMembers is true, clear assigneeId on ALL tasks (open AND completed)
 *    assigned to any admin so hidden admins hold zero assignments.
 * 3) When switching individual -> team with hideAdminsFromMembers off, backfill missing assigneeId
 *    with board.ownerId AFTER steps 1–2.
 * 4) When switching team -> individual, preserve remaining non-admin assigneeId values.
 */
export function applyBoardSettingsTransition(
  board: { ownerId: string; mode?: BoardMode; hideAdminsFromMembers?: boolean; shares: BoardShare[]; tasks: Task[] },
  nextMode: BoardMode,
  nextShares: BoardShare[],
  actorId: string,
  now: string,
  options?: { nextHideAdmins?: boolean; adminIds?: ReadonlySet<string> },
): Task[] {
  const prevMode = resolveBoardMode(board)
  const nextHideAdmins = options?.nextHideAdmins ?? Boolean(board.hideAdminsFromMembers)
  const adminIds = options?.adminIds
  const prevEditors = new Set(board.shares.filter((share) => share.role === 'editor').map((share) => share.userId))
  const nextEditors = new Set(nextShares.filter((share) => share.role === 'editor').map((share) => share.userId))
  const nextShareIds = new Set(nextShares.map((share) => share.userId))

  const strippedOpenAssignees = new Set<string>()
  for (const prevShare of board.shares) {
    const removed = !nextShareIds.has(prevShare.userId)
    const downgraded = prevEditors.has(prevShare.userId) && !nextEditors.has(prevShare.userId)
    if (removed || downgraded) strippedOpenAssignees.add(prevShare.userId)
  }

  const shouldBackfillOwner = prevMode === 'individual' && nextMode === 'team' && !nextHideAdmins
  const tasks = cloneTasks(board.tasks)
  let changed = false

  for (const task of tasks) {
    let taskChanged = false
    if (!task.completed && task.assigneeId && strippedOpenAssignees.has(task.assigneeId)) {
      task.assigneeId = null
      taskChanged = true
    }
    if (nextHideAdmins && adminIds && task.assigneeId && adminIds.has(task.assigneeId)) {
      task.assigneeId = null
      taskChanged = true
    }
    if (shouldBackfillOwner && !task.assigneeId) {
      task.assigneeId = board.ownerId
      taskChanged = true
    }
    if (taskChanged) {
      task.updatedBy = actorId
      task.updatedAt = now
      changed = true
    }
  }

  return changed ? tasks : board.tasks
}

export function deleteTaskInBoard(board: BoardWithTasks, taskId: string): BoardWithTasks {
  if (!board.tasks.some((task) => task.id === taskId)) return board
  const tasks = cloneTasks(board.tasks).filter((task) => task.id !== taskId)
  return { ...board, tasks: normalizeTaskOrder(tasks) }
}

export function restoreTaskInBoard(board: BoardWithTasks, task: Task): BoardWithTasks {
  if (board.tasks.some((candidate) => candidate.id === task.id)) return board
  const column = board.columns.find((candidate) => candidate.id === task.columnId) ?? board.columns[0]
  if (!column) return board
  const tasks = cloneTasks(board.tasks)
  const restored: Task = { ...task, columnId: column.id, completed: column.isDone, tags: [...task.tags] }
  if (column.isDone && !restored.completedAt) restored.completedAt = task.updatedAt
  if (!column.isDone) delete restored.completedAt
  tasks.push(restored)
  return { ...board, tasks: normalizeTaskOrder(tasks) }
}

/**
 * Adds focus time to a task's running totals. `addedSeconds` and
 * `completedPomodoros` are increments, never replacements, so concurrent
 * sessions accumulate.
 */
export function logFocusSessionInBoard(
  board: BoardWithTasks,
  taskId: string,
  input: { addedSeconds: number; completedPomodoros: number },
  actorId: string,
  now: string,
): BoardWithTasks {
  const tasks = cloneTasks(board.tasks)
  const task = tasks.find((candidate) => candidate.id === taskId)
  if (!task) throw new WorkspaceError('That task no longer exists.')
  const addedSeconds = Math.max(0, Math.trunc(input.addedSeconds))
  const completedPomodoros = Math.max(0, Math.trunc(input.completedPomodoros))
  if (addedSeconds === 0 && completedPomodoros === 0) return board
  task.timeSpentSeconds = (task.timeSpentSeconds ?? 0) + addedSeconds
  task.pomodoroCount = (task.pomodoroCount ?? 0) + completedPomodoros
  task.updatedBy = actorId
  task.updatedAt = now
  return { ...board, tasks }
}

export function toggleTodayFocusInBoard(
  board: BoardWithTasks,
  taskId: string,
  isTodayFocus: boolean,
  actorId: string,
  now: string,
): BoardWithTasks {
  const tasks = cloneTasks(board.tasks)
  const task = tasks.find((candidate) => candidate.id === taskId)
  if (!task) throw new WorkspaceError('That task no longer exists.')
  if (Boolean(task.isTodayFocus) === isTodayFocus) return board
  task.isTodayFocus = isTodayFocus
  task.updatedBy = actorId
  task.updatedAt = now
  return { ...board, tasks }
}

export function scheduleTaskInBoard(
  board: BoardWithTasks,
  taskId: string,
  schedule: TaskSchedule,
  actorId: string,
  now: string,
): BoardWithTasks {
  if (!DATE_ONLY.test(schedule.scheduledDate)) throw new WorkspaceError('Enter a valid schedule date.')
  const start = schedule.scheduledStartMinute
  const duration = schedule.scheduledDurationMinutes
  if (!Number.isInteger(start) || start < 0 || start > 1439) throw new WorkspaceError('Choose a valid start time.')
  if (!Number.isInteger(duration) || duration < 15 || duration > 180) {
    throw new WorkspaceError('Block length must be between 15 and 180 minutes.')
  }
  if (start + duration > 1440) throw new WorkspaceError('A block must end before midnight.')

  const tasks = cloneTasks(board.tasks)
  const task = tasks.find((candidate) => candidate.id === taskId)
  if (!task) throw new WorkspaceError('That task no longer exists.')
  if (
    task.scheduledDate === schedule.scheduledDate &&
    task.scheduledStartMinute === start &&
    task.scheduledDurationMinutes === duration
  ) {
    return board
  }
  task.scheduledDate = schedule.scheduledDate
  task.scheduledStartMinute = start
  task.scheduledDurationMinutes = duration
  task.updatedBy = actorId
  task.updatedAt = now
  return { ...board, tasks }
}

export function clearScheduleInBoard(
  board: BoardWithTasks,
  taskId: string,
  actorId: string,
  now: string,
): BoardWithTasks {
  const tasks = cloneTasks(board.tasks)
  const task = tasks.find((candidate) => candidate.id === taskId)
  if (!task) throw new WorkspaceError('That task no longer exists.')
  if (
    task.scheduledDate === undefined &&
    task.scheduledStartMinute === undefined &&
    task.scheduledDurationMinutes === undefined
  ) {
    return board
  }
  delete task.scheduledDate
  delete task.scheduledStartMinute
  delete task.scheduledDurationMinutes
  task.updatedBy = actorId
  task.updatedAt = now
  return { ...board, tasks }
}

export function addColumnInBoard(board: BoardWithTasks, title: string, columnId: string, now: string, actorId: string): BoardWithTasks {
  const name = normalizeTitle(title, 'Column name', 40)
  return {
    ...board,
    columns: [...board.columns, { id: columnId, title: name, isDone: false }],
    updatedAt: now,
    updatedBy: actorId,
  }
}

export function renameColumnInBoard(board: BoardWithTasks, columnId: string, title: string, now: string, actorId: string): BoardWithTasks {
  const name = normalizeTitle(title, 'Column name', 40)
  if (!board.columns.some((column) => column.id === columnId)) throw new WorkspaceError('That column no longer exists.')
  return {
    ...board,
    columns: board.columns.map((column) => (column.id === columnId ? { ...column, title: name } : column)),
    updatedAt: now,
    updatedBy: actorId,
  }
}

export function moveColumnInBoard(board: BoardWithTasks, columnId: string, direction: -1 | 1, now: string, actorId: string): BoardWithTasks {
  const index = board.columns.findIndex((column) => column.id === columnId)
  const swapWith = index + direction
  if (index < 0 || swapWith < 0 || swapWith >= board.columns.length) return board
  const columns = [...board.columns]
  ;[columns[index], columns[swapWith]] = [columns[swapWith], columns[index]]
  return { ...board, columns, updatedAt: now, updatedBy: actorId }
}

export function deleteColumnInBoard(
  board: BoardWithTasks,
  columnId: string,
  moveTasksTo: string | null,
  actorId: string,
  now: string,
): BoardWithTasks {
  if (board.columns.length <= 1) throw new WorkspaceError('A board needs at least one column.')
  const target = board.columns.find((column) => column.id === columnId)
  if (!target) throw new WorkspaceError('That column no longer exists.')

  const moving = board.tasks.filter((task) => task.columnId === columnId)
  const destination = moveTasksTo ? board.columns.find((column) => column.id === moveTasksTo) : undefined
  if (moving.length > 0 && (!destination || destination.id === columnId)) {
    throw new WorkspaceError('Choose where to move this column\u2019s tasks.')
  }

  const tasks = cloneTasks(board.tasks)
  if (destination) {
    let order = tasks.filter((task) => task.columnId === destination.id).length
    const fallbackPrevious = firstNonDoneColumn(board.columns.filter((column) => column.id !== columnId))?.id ?? null
    for (const task of tasks.filter((candidate) => candidate.columnId === columnId).sort(byOrder)) {
      task.columnId = destination.id
      task.order = order++
      applyCompletedState(task, destination.isDone, now)
      task.previousColumnId = destination.isDone ? (task.previousColumnId && task.previousColumnId !== columnId ? task.previousColumnId : fallbackPrevious) : null
      task.updatedBy = actorId
      task.updatedAt = now
    }
  }

  return {
    ...board,
    columns: board.columns.filter((column) => column.id !== columnId),
    tasks: normalizeTaskOrder(tasks),
    updatedAt: now,
    updatedBy: actorId,
  }
}
