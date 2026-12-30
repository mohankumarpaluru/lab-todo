import type { Board, BoardMember, BoardWithTasks, Task, User } from './types'

export const UNASSIGNED_FILTER_ID = '__unassigned__'

export function isTeamMode(board: Pick<Board, 'mode'> | null | undefined): boolean {
  return board?.mode === 'team'
}

export function memberCountForBoard(board: Pick<Board, 'shares'>): number {
  return 1 + board.shares.length
}

/** Active owner + editor members who may receive new task assignments on a Team board. */
export function getAssignableMembers(
  board: Pick<BoardWithTasks, 'ownerId' | 'shares' | 'members'> | null | undefined,
  users: User[] = [],
): BoardMember[] {
  if (!board) return []
  if (board.members && board.members.length > 0) {
    return board.members.filter((member) => member.assignable)
  }
  const byId = new Map(users.map((user) => [user.id, user]))
  const out: BoardMember[] = []
  const owner = byId.get(board.ownerId)
  if (owner && owner.status === 'active') {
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
    if (!user || user.status !== 'active') continue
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

/** Full active roster (owner + shares) with fallback to the global users list when needed. */
export function resolveRosterMembers(
  board: Pick<BoardWithTasks, 'ownerId' | 'shares' | 'members'> | null | undefined,
  users: User[] = [],
): BoardMember[] {
  if (!board) return []
  if (board.members && board.members.length > 0) return board.members
  const byId = new Map(users.map((user) => [user.id, user]))
  const out: BoardMember[] = []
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
      isAssignable: active.assignable,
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

  return {
    id,
    displayName: 'Former member',
    username: 'former',
    label: 'Former member',
    isAssignable: false,
  }
}

export function formatAssigneeOptionLabel(assignee: Pick<ResolvedAssignee, 'displayName' | 'label'>): string {
  return assignee.label ? `${assignee.displayName} (${assignee.label})` : assignee.displayName
}
