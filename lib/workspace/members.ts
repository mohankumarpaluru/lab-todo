import type { Board, BoardMember, BoardWithTasks, Task, User } from './types'

export const UNASSIGNED_FILTER_ID = '__unassigned__'

export function isTeamMode(board: Pick<Board, 'mode'> | null | undefined): boolean {
  return board?.mode === 'team'
}

export function memberCountForBoard(
  board: Pick<Board, 'shares'> & { members?: BoardMember[] },
): number {
  if (board.members !== undefined) return board.members.length
  return 1 + board.shares.length
}

export function shouldShowAssigneePicker(
  board: (Pick<Board, 'mode' | 'shares' | 'canAssignTasks'> & { members?: BoardMember[] }) | null | undefined,
): boolean {
  if (!board) return false
  if (board.canAssignTasks !== undefined) return board.canAssignTasks
  return isTeamMode(board) && board.shares.length > 0
}

/** Active non-hidden owner + editor members who may receive new task assignments on a Team board. */
export function getAssignableMembers(
  board: (Pick<BoardWithTasks, 'ownerId' | 'shares' | 'members' | 'hideAdminsFromMembers'>) | null | undefined,
  users: User[] = [],
): BoardMember[] {
  if (!board) return []
  if (board.members !== undefined) {
    return board.members.filter((member) => member.assignable && !member.hidden)
  }
  const byId = new Map(users.map((user) => [user.id, user]))
  const hideAdmins = Boolean(board.hideAdminsFromMembers)
  const out: BoardMember[] = []
  const owner = byId.get(board.ownerId)
  if (owner && owner.status === 'active' && !(hideAdmins && owner.role === 'admin')) {
    out.push({
      id: owner.id,
      username: owner.username,
      displayName: owner.displayName,
      role: 'owner',
      status: owner.status,
      assignable: true,
    })
  }
  for (const share of board.shares) {
    if (share.role !== 'editor') continue
    const user = byId.get(share.userId)
    if (!user || user.status !== 'active' || (hideAdmins && user.role === 'admin')) continue
    out.push({
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      role: 'editor',
      status: user.status,
      assignable: true,
    })
  }
  return out
}

/** Viewer-projected roster (never falls back to global users once `board.members` is supplied). */
export function resolveRosterMembers(
  board: (Pick<BoardWithTasks, 'ownerId' | 'shares' | 'members'>) | null | undefined,
  users: User[] = [],
): BoardMember[] {
  if (!board) return []
  if (board.members !== undefined) return board.members
  const byId = new Map(users.map((user) => [user.id, user]))
  const out: BoardMember[] = []
  if (board.ownerId) {
    const owner = byId.get(board.ownerId)
    out.push({
      id: board.ownerId,
      username: owner?.username ?? 'owner',
      displayName: owner?.displayName ?? 'Board owner',
      role: 'owner',
      status: owner?.status ?? 'active',
      assignable: (owner?.status ?? 'active') === 'active',
      ...(owner?.status === 'disabled' ? { label: 'Disabled' as const } : null),
    })
  }
  for (const share of board.shares) {
    const user = byId.get(share.userId)
    const status = user?.status ?? 'active'
    const label = status === 'disabled' ? 'Disabled' : share.role === 'viewer' ? 'Viewer' : undefined
    out.push({
      id: share.userId,
      username: user?.username ?? 'unknown',
      displayName: user?.displayName ?? 'Unknown user',
      role: share.role,
      status,
      assignable: share.role === 'editor' && status === 'active',
      ...(label ? { label } : null),
    })
  }
  return out
}

export interface ResolvedAssignee {
  id: string
  displayName: string
  username: string
  label?: 'Former member' | 'Viewer' | 'Disabled'
  isAssignable: boolean
}

export function resolveAssigneeDisplay(
  task: Pick<Task, 'assigneeId'>,
  board: Pick<BoardWithTasks, 'ownerId' | 'shares' | 'members' | 'knownAssignees'> | null | undefined,
  users: User[] = [],
): ResolvedAssignee | null {
  const id = task.assigneeId
  if (!id || !board) return null

  const roster = resolveRosterMembers(board, users)
  const active = roster.find((member) => member.id === id)
  if (active) {
    return {
      id: active.id,
      displayName: active.displayName,
      username: active.username,
      label: active.label,
      isAssignable: active.assignable && !active.hidden,
    }
  }

  const historical = board.knownAssignees?.find((member) => member.id === id)
  if (historical) {
    return {
      id: historical.id,
      displayName: historical.displayName,
      username: historical.username,
      label: historical.label ?? (historical.status === 'disabled' ? 'Disabled' : 'Former member'),
      isAssignable: false,
    }
  }

  // Only fall back to global users when no server projection was supplied.
  if (board.members === undefined) {
    const user = users.find((candidate) => candidate.id === id)
    if (user) {
      return {
        id: user.id,
        displayName: user.displayName,
        username: user.username,
        label: user.status === 'disabled' ? 'Disabled' : 'Former member',
        isAssignable: false,
      }
    }
  }

  return {
    id,
    displayName: 'Former member',
    username: 'former',
    label: 'Former member',
    isAssignable: false,
  }
}

export interface ResolvedAuthor {
  displayName: string
  username: string
}

/**
 * Resolves task/board author names from board-scoped projections so non-admins
 * never need /api/users. Returns null when the actor ID is redacted ('').
 */
export function resolveAuthorDisplay(
  authorId: string | null | undefined,
  board: Pick<BoardWithTasks, 'ownerId' | 'shares' | 'members' | 'knownAssignees' | 'knownAuthors'> | null | undefined,
  users: User[] = [],
): ResolvedAuthor | null {
  if (!authorId) return null

  if (board) {
    const member = board.members?.find((item) => item.id === authorId)
    if (member) return { displayName: member.displayName, username: member.username }

    const assignee = board.knownAssignees?.find((item) => item.id === authorId)
    if (assignee) return { displayName: assignee.displayName, username: assignee.username }

    const author = board.knownAuthors?.find((item) => item.id === authorId)
    if (author) return { displayName: author.displayName, username: author.username }
  }

  if (!board || board.members === undefined) {
    const user = users.find((candidate) => candidate.id === authorId)
    if (user) return { displayName: user.displayName, username: user.username }
  }

  return { displayName: 'Former member', username: 'former' }
}

export function formatAssigneeOptionLabel(assignee: Pick<ResolvedAssignee, 'displayName' | 'label'>): string {
  return assignee.label ? `${assignee.displayName} (${assignee.label})` : assignee.displayName
}
