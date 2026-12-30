import { createHash } from 'node:crypto'
import {
  DEFAULT_COLUMNS,
  addColumnInBoard,
  applyBoardSettingsTransition,
  clearScheduleInBoard,
  createTaskInBoard,
  deleteColumnInBoard,
  deleteTaskInBoard,
  logFocusSessionInBoard,
  moveColumnInBoard,
  moveTaskInBoard,
  renameColumnInBoard,
  resolveBoardMode,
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
  BoardMember,
  BoardMode,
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
export const HIDDEN_ADMIN_ASSIGNEE_MESSAGE = 'Hidden admins cannot be assigned tasks on this board.'
const OWNER_ONLY_MESSAGE = 'Only the board owner can manage this board.'
const VIEW_ONLY_MESSAGE = 'You have view-only access to this board.'

export interface BoardPayload {
  board: BoardWithTasks
  sha: string
  access: BoardAccess
  sizeWarning: BoardSizeWarning | null
  membersHash: string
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
    mode: resolveBoardMode(board),
    ...(board.hideAdminsFromMembers ? { hideAdminsFromMembers: true } : null),
    shares: board.shares.map((share) => ({ ...share })),
    columns: board.columns,
    tasks: board.tasks,
  }
}

function toIndexEntry(
  board: Pick<
    BoardFile,
    'id' | 'title' | 'ownerId' | 'accent' | 'mode' | 'hideAdminsFromMembers' | 'createdAt' | 'updatedAt' | 'updatedBy' | 'shares'
  >,
): BoardIndexEntry {
  return {
    id: board.id,
    title: board.title,
    ownerId: board.ownerId,
    accent: board.accent ?? 'terracotta',
    mode: resolveBoardMode(board),
    ...(board.hideAdminsFromMembers ? { hideAdminsFromMembers: true } : null),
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

function adminIdSet(users: StoredUser[]): Set<string> {
  const ids = new Set<string>()
  for (const user of users) {
    if (user.role === 'admin') ids.add(user.id)
  }
  return ids
}

function activeNonAdminEditorIdsFor(
  board: Pick<BoardFile, 'shares'>,
  users: StoredUser[],
  adminIds: ReadonlySet<string>,
): string[] {
  const byId = new Map(users.map((candidate) => [candidate.id, candidate]))
  return board.shares
    .filter((share) => {
      if (share.role !== 'editor') return false
      const member = byId.get(share.userId)
      return Boolean(member && member.status === 'active' && !adminIds.has(member.id))
    })
    .map((share) => share.userId)
}

function projectTaskForViewer<T extends Task>(
  task: T,
  hideFromViewer: boolean,
  adminIds: ReadonlySet<string>,
): T {
  if (!hideFromViewer) return task
  const maskedAssignee =
    task.assigneeId !== undefined && task.assigneeId !== null && adminIds.has(task.assigneeId)
      ? null
      : task.assigneeId
  return {
    ...task,
    ...(task.assigneeId !== undefined ? { assigneeId: maskedAssignee } : null),
    createdBy: adminIds.has(task.createdBy) ? '' : task.createdBy,
    updatedBy: adminIds.has(task.updatedBy) ? '' : task.updatedBy,
  }
}

function projectBoardForViewer(
  record: LoadedBoardFile,
  access: BoardAccess,
  viewer: StoredUser,
  users: StoredUser[],
): BoardPayload {
  const raw = record.board
  const byId = new Map(users.map((candidate) => [candidate.id, candidate]))
  const adminIds = adminIdSet(users)
  const hideAdmins = Boolean(raw.hideAdminsFromMembers)
  const viewerIsAdmin = viewer.role === 'admin'
  const hideFromViewer = hideAdmins && !viewerIsAdmin
  const mode = resolveBoardMode(raw)
  const activeNonAdminEditorIds = activeNonAdminEditorIdsFor(raw, users, adminIds)
  const canAssignTasks =
    mode === 'team' && (hideAdmins ? activeNonAdminEditorIds.length >= 1 : raw.shares.length > 0)
  const defaultAssigneeId =
    mode === 'team' && hideAdmins && activeNonAdminEditorIds.length === 1
      ? activeNonAdminEditorIds[0]
      : null

  const members: BoardMember[] = []
  const memberIds = new Set<string>()

  const ownerIsHidden = hideAdmins && adminIds.has(raw.ownerId)
  if (!(hideFromViewer && adminIds.has(raw.ownerId))) {
    const owner = byId.get(raw.ownerId)
    const ownerStatus = owner?.status ?? 'active'
    members.push({
      id: raw.ownerId,
      username: owner?.username ?? 'owner',
      displayName: owner?.displayName ?? 'Board owner',
      role: 'owner',
      status: ownerStatus,
      assignable: ownerStatus === 'active' && !ownerIsHidden,
      ...(ownerStatus === 'disabled' ? { label: 'Disabled' as const } : null),
      ...(ownerIsHidden && viewerIsAdmin ? { hidden: true } : null),
    })
    memberIds.add(raw.ownerId)
  }

  for (const share of raw.shares) {
    const isHiddenAdmin = hideAdmins && adminIds.has(share.userId)
    if (hideFromViewer && adminIds.has(share.userId)) continue
    const member = byId.get(share.userId)
    const status = member?.status ?? 'active'
    const label = status === 'disabled' ? 'Disabled' : share.role === 'viewer' ? 'Viewer' : undefined
    members.push({
      id: share.userId,
      username: member?.username ?? 'unknown',
      displayName: member?.displayName ?? 'Unknown user',
      role: share.role,
      status,
      assignable: share.role === 'editor' && status === 'active' && !isHiddenAdmin,
      ...(label ? { label } : null),
      ...(isHiddenAdmin && viewerIsAdmin ? { hidden: true } : null),
    })
    memberIds.add(share.userId)
  }

  const knownAssignees: BoardMember[] = []
  const seenHistorical = new Set<string>()
  for (const task of raw.tasks) {
    const id = task.assigneeId
    if (!id || memberIds.has(id) || seenHistorical.has(id)) continue
    if (hideFromViewer && adminIds.has(id)) continue
    seenHistorical.add(id)
    const user = byId.get(id)
    const status = user?.status ?? 'active'
    knownAssignees.push({
      id,
      username: user?.username ?? 'former',
      displayName: user?.displayName ?? 'Former member',
      role: 'former',
      status,
      assignable: false,
      label: status === 'disabled' ? 'Disabled' : 'Former member',
      ...(hideAdmins && adminIds.has(id) && viewerIsAdmin ? { hidden: true } : null),
    })
  }

  // Non-hidden task/board authors not in members or knownAssignees so non-admins never need /api/users.
  const knownAuthors: BoardMember[] = []
  const seenAuthors = new Set<string>()
  const authorCandidates: string[] = [raw.updatedBy]
  for (const task of raw.tasks) {
    authorCandidates.push(task.createdBy, task.updatedBy)
  }
  for (const id of authorCandidates) {
    if (!id || memberIds.has(id) || seenHistorical.has(id) || seenAuthors.has(id)) continue
    if (hideFromViewer && adminIds.has(id)) continue
    seenAuthors.add(id)
    const user = byId.get(id)
    const status = user?.status ?? 'active'
    knownAuthors.push({
      id,
      username: user?.username ?? 'former',
      displayName: user?.displayName ?? 'Former member',
      role: 'former',
      status,
      assignable: false,
      label: status === 'disabled' ? 'Disabled' : 'Former member',
      ...(hideAdmins && adminIds.has(id) && viewerIsAdmin ? { hidden: true } : null),
    })
  }

  const projectedOwnerId = hideFromViewer && adminIds.has(raw.ownerId) ? '' : raw.ownerId
  const projectedUpdatedBy = hideFromViewer && adminIds.has(raw.updatedBy) ? '' : raw.updatedBy
  const projectedShares = hideFromViewer
    ? raw.shares.filter((share) => !adminIds.has(share.userId)).map((share) => ({ ...share }))
    : raw.shares.map((share) => ({ ...share }))
  const projectedTasks = hideFromViewer
    ? raw.tasks.map((task) => projectTaskForViewer(task, true, adminIds))
    : raw.tasks

  const membersHash = createHash('sha256')
    .update(
      JSON.stringify({
        hideAdmins: viewerIsAdmin ? hideAdmins : false,
        canAssignTasks,
        defaultAssigneeId,
        ownerId: projectedOwnerId,
        shares: projectedShares,
        members,
        knownAssignees,
        knownAuthors,
      }),
    )
    .digest('hex')
    .slice(0, 12)

  const sizeWarning = sizeWarningFor(record.sizeBytes)
  const stripped = stripBoard(raw)
  const { hideAdminsFromMembers: _rawHideAdmins, ...withoutHideFlag } = stripped
  const board: BoardWithTasks = {
    ...withoutHideFlag,
    ownerId: projectedOwnerId,
    updatedBy: projectedUpdatedBy,
    shares: projectedShares,
    tasks: projectedTasks,
    mode,
    ...(viewerIsAdmin && hideAdmins ? { hideAdminsFromMembers: true } : null),
    canAssignTasks,
    defaultAssigneeId,
    access,
    sizeWarning,
    members,
    knownAssignees,
    knownAuthors,
  }
  return { board, sha: record.sha, access, sizeWarning, membersHash }
}

function payloadFor(record: LoadedBoardFile, access: BoardAccess, viewer: StoredUser, users: StoredUser[] = []): BoardPayload {
  return projectBoardForViewer(record, access, viewer, users)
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

function conflictError(record: LoadedBoardFile, access: BoardAccess, viewer: StoredUser, users: StoredUser[] = []): HttpError {
  const payload = payloadFor(record, access, viewer, users)
  return new HttpError(409, BOARD_CONFLICT_MESSAGE, {
    code: 'conflict',
    details: { board: payload.board, sha: payload.sha },
  })
}

/** Builds a 409 that carries the latest accessible board state and its sha. */
async function latestConflict(user: StoredUser, boardId: string, known?: AccessibleBoard): Promise<HttpError> {
  const { users } = await loadUsersFile()
  if (known) return conflictError(known.record, known.access, user, users)
  const record = await readBoardFile(boardId)
  const access = record ? boardAccessFor(user, record.board) : null
  if (record && access) return conflictError(record, access, user, users)
  return new HttpError(409, BOARD_CONFLICT_MESSAGE, { code: 'conflict' })
}

function recordFromWritten(board: BoardFile, written: StoredFile): LoadedBoardFile {
  return { board, sha: written.sha, sizeBytes: written.size, content: written.content }
}

// -------------------------------------------------------------------- queries

export async function listBoardsForUser(user: StoredUser): Promise<BoardListPayload> {
  const [index, { users }] = await Promise.all([loadBoardIndexFile(), loadUsersFile()])
  const adminIds = user.role === 'admin' ? adminIdSet(users) : undefined
  const shas: Record<string, string> = {}
  const boards: BoardSummary[] = []

  for (const entry of index.entries) {
    // The index lets us skip reading board files for boards this member cannot open.
    if (!boardAccessFor(user, entry)) continue
    const record = await readBoardFile(entry.id)
    if (!record) continue
    const access = boardAccessFor(user, record.board)
    if (!access) continue
    const projected = projectBoardForViewer(record, access, user, users)
    boards.push(summarizeBoard(projected.board, adminIds ? { adminIds } : undefined))
    shas[entry.id] = record.sha
  }

  boards.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  return { boards, shas }
}

export async function getBoardForUser(user: StoredUser, boardId: string): Promise<BoardPayload> {
  const { record, access } = await loadAccessibleBoard(user, boardId)
  const { users } = await loadUsersFile()
  return payloadFor(record, access, user, users)
}

// -------------------------------------------------------------------- writes

export interface CreateBoardParams {
  title: string
  accent?: BoardAccent
  mode?: BoardMode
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
      mode: input.mode ?? 'individual',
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

  return payloadFor(recordFromWritten(createdFile, written), 'owner', user, [user])
}

export interface UpdateBoardParams {
  expectedSha: string
  title?: string
  accent?: BoardAccent
  mode?: BoardMode
  hideAdminsFromMembers?: boolean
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

  const { users } = await loadUsersFile()
  const adminIds = adminIdSet(users)
  const prevMode = resolveBoardMode(record.board)
  const nextMode = input.mode ?? prevMode
  const nextHideAdmins = input.hideAdminsFromMembers ?? Boolean(record.board.hideAdminsFromMembers)

  const next: BoardFile = {
    ...record.board,
    mode: nextMode,
    shares: record.board.shares.map((share) => ({ ...share })),
    columns: [...record.board.columns],
    tasks: [...record.board.tasks],
  }
  if (nextHideAdmins) next.hideAdminsFromMembers = true
  else delete next.hideAdminsFromMembers

  if (input.title !== undefined) {
    const title = input.title.trim().replace(/\s+/g, ' ')
    if (!title) throw new HttpError(422, 'Board title is required.')
    if (title.length > 80) throw new HttpError(422, 'Board title must be 80 characters or fewer.')
    next.title = title
  }
  if (input.accent !== undefined) next.accent = input.accent

  if (input.shares !== undefined) {
    const known = new Map(users.map((candidate) => [candidate.id, candidate]))
    const existingShareIds = new Set(record.board.shares.map((share) => share.userId))
    const seen = new Set<string>()
    const shares: BoardShare[] = []
    for (const share of input.shares) {
      const targetUser = known.get(share.userId)
      if (!targetUser) throw new HttpError(422, 'That user no longer exists.')
      if (share.userId === record.board.ownerId) {
        throw new HttpError(422, 'The board owner already has full access.')
      }
      if (!existingShareIds.has(share.userId) && targetUser.status !== 'active') {
        throw new HttpError(422, 'That account is disabled and can’t be added to a board.')
      }
      if (seen.has(share.userId)) continue
      seen.add(share.userId)
      shares.push({ userId: share.userId, role: share.role })
    }
    next.shares = shares
  }

  const now = nowIso()
  // Deterministic ordering:
  // 1) Cleanup removed/downgraded open tasks (regardless of mode)
  // 2) Clear ALL admin assignments (open + completed) when hideAdminsFromMembers is true
  // 3) Backfill missing assignees with ownerId on individual -> team ONLY when admins are visible
  next.tasks = applyBoardSettingsTransition(record.board, nextMode, next.shares, user.id, now, {
    nextHideAdmins,
    adminIds,
  })
  next.updatedAt = now
  next.updatedBy = user.id

  let written: StoredFile
  try {
    // Strict optimistic concurrency: storage receives the sha the client loaded.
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

  return payloadFor(recordFromWritten(next, written), access, user, users)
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
  const mode = resolveBoardMode(current)
  const hideAdmins = Boolean(current.hideAdminsFromMembers)
  let usersForPayload: StoredUser[] | undefined

  // Explicit mode/assignee validation rules.
  if (input.op.type === 'task.update' && input.op.patch.assigneeId !== undefined && mode === 'individual') {
    throw new HttpError(422, 'Task assignment is only available on Team boards.')
  }

  const requestedAssigneeId =
    input.op.type === 'task.create' &&
    input.op.assigneeId !== undefined &&
    ((hideAdmins && Boolean(input.op.assigneeId)) || (mode === 'team' && current.shares.length > 0))
      ? input.op.assigneeId
      : input.op.type === 'task.update' && input.op.patch.assigneeId !== undefined
        ? input.op.patch.assigneeId
        : undefined

  let adminIds: Set<string> | undefined
  let activeNonAdminEditorIds: string[] | undefined

  if (requestedAssigneeId || hideAdmins) {
    const { users } = await loadUsersFile()
    usersForPayload = users
    adminIds = adminIdSet(users)
    activeNonAdminEditorIds = activeNonAdminEditorIdsFor(current, users, adminIds)
  }

  if (requestedAssigneeId) {
    const users = usersForPayload!
    const targetUser = users.find((candidate) => candidate.id === requestedAssigneeId)
    if (hideAdmins && (adminIds?.has(requestedAssigneeId) || targetUser?.role === 'admin')) {
      throw new HttpError(422, HIDDEN_ADMIN_ASSIGNEE_MESSAGE)
    }
    if (!targetUser || targetUser.status !== 'active') {
      throw new HttpError(422, 'Only active board members can be assigned tasks.')
    }
    const isOwner = targetUser.id === current.ownerId
    const isEditor = current.shares.some((share) => share.userId === targetUser.id && share.role === 'editor')
    if (!isOwner && !isEditor) {
      throw new HttpError(422, 'Only the board owner or active editors can be assigned tasks.')
    }
  }

  const now = nowIso()
  const { board: next, task } = applyOp(current, input.op, user.id, now, activeNonAdminEditorIds)

  if (!usersForPayload) {
    usersForPayload = (await loadUsersFile()).users
    adminIds = adminIdSet(usersForPayload)
  }
  const hideFromViewer = hideAdmins && user.role !== 'admin'
  const projectedTask = task ? projectTaskForViewer(task, hideFromViewer, adminIds ?? new Set()) : undefined

  // No-op edits (e.g. saving an unchanged field) do not consume a write.
  if (next === current) {
    const payload = payloadFor(record, access, user, usersForPayload)
    return projectedTask ? { ...payload, task: projectedTask } : payload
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

  const payload = payloadFor(recordFromWritten(nextFile, written), access, user, usersForPayload)
  return projectedTask ? { ...payload, task: projectedTask } : payload
}

function applyOp(
  current: BoardWithTasks,
  op: MutationOp,
  actorId: string,
  now: string,
  activeNonAdminEditorIds?: string[],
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
          assigneeId:
            current.hideAdminsFromMembers
              ? resolveBoardMode(current) === 'team'
                ? op.assigneeId
                : null
              : resolveBoardMode(current) === 'team'
                ? op.assigneeId
                : current.ownerId,
        },
        actorId,
        now,
        { activeNonAdminEditorIds },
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

function isTaskVisibleInPersonalViews(board: BoardWithTasks, userId: string, task: Task): boolean {
  if (resolveBoardMode(board) === 'team') {
    return task.assigneeId === userId
  }
  return board.ownerId === userId
}

/**
 * Aggregates one day across every board the member can open. Boards without
 * access are skipped before their file is read, so nothing leaks.
 * - Individual boards contribute tasks/focus only to their owner.
 * - Team boards contribute only tasks explicitly assigned to the signed-in user.
 * - `searchable` keeps open tasks across all accessible boards for Cmd+K search.
 */
export async function getTodayForUser(user: StoredUser, query: TodayQuery = {}): Promise<TodayPayload> {
  const day = query.day ?? new Date().toISOString().slice(0, 10)
  const range = todayRange(day, query.tzOffset ?? 0)
  const [index, { users }] = await Promise.all([loadBoardIndexFile(), loadUsersFile()])
  const adminIds = adminIdSet(users)

  const boards: TodayBoard[] = []
  const tasks: TodayTask[] = []
  const attachable: TodayTask[] = []
  const searchable: TodayTask[] = []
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
    const hideAdmins = Boolean(board.hideAdminsFromMembers)
    const hideBoardFromAdminToday = hideAdmins && user.role === 'admin'
    const hideFromViewer = hideAdmins && user.role !== 'admin'

    if (!hideBoardFromAdminToday) {
      boards.push({
        id: board.id,
        name: board.title,
        accent: board.accent ?? 'terracotta',
        mode: resolveBoardMode(board),
        role,
        sha: record.sha,
        editable: role !== 'viewer',
      })
    }

    for (const task of board.tasks) {
      const view = projectTaskForViewer(toTodayTask(board, role, task), hideFromViewer, adminIds)
      if (!task.completed) {
        searchable.push(view)
      }
      if (hideBoardFromAdminToday) continue
      if (!isTaskVisibleInPersonalViews(board, user.id, task)) continue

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
  const sortAttachable = (a: TodayTask, b: TodayTask) => {
    const starred = Number(Boolean(b.isTodayFocus)) - Number(Boolean(a.isTodayFocus))
    return starred || compareTodayTasks(a, b)
  }
  attachable.sort(sortAttachable)
  searchable.sort(sortAttachable)
  focusEntries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

  return {
    day,
    boards,
    tasks,
    attachable: attachable.slice(0, ATTACHABLE_LIMIT),
    searchable: searchable.slice(0, ATTACHABLE_LIMIT),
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
  const { record, access } = await loadAccessibleBoard(user, boardId)
  const { users } = await loadUsersFile()
  const projected = projectBoardForViewer(record, access, user, users)
  const visibleUsers =
    user.role !== 'admin' && record.board.hideAdminsFromMembers
      ? users.filter((candidate) => candidate.role !== 'admin')
      : users
  const publicUsers = toPublicUsers(visibleUsers)
  const content =
    format === 'json'
      ? boardToJson(projected.board, publicUsers)
      : boardToMarkdown(projected.board, publicUsers)
  return { filename: boardExportFilename(projected.board, format), content, format }
}
