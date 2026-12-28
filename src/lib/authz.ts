import type { BoardAccess, BoardShare, UserRole, UserStatus } from '@/lib/workspace/types'

/**
 * Central permission policy for the workspace. Every route handler and server
 * page calls these helpers; UI permission flags are only a projection of this.
 *
 * Policy defaults:
 * - Only administrators create boards and manage users (`canCreateBoard`).
 * - Administrators do not implicitly see or edit other people's boards: access
 *   comes from ownership or an explicit share.
 * - Board owners manage the board, its columns/tasks, sharing and deletion.
 * - Editors create, edit, move, complete and delete tasks and columns.
 * - Viewers read, search, filter and export only.
 */

export interface AuthzUser {
  id: string
  role: UserRole
  status: UserStatus
}

export interface BoardScope {
  ownerId: string
  shares: BoardShare[]
}

export function isActive(user: AuthzUser | null | undefined): boolean {
  return Boolean(user && user.status === 'active')
}

export function isAdmin(user: AuthzUser | null | undefined): boolean {
  return isActive(user) && user?.role === 'admin'
}

export function canManageUsers(user: AuthzUser | null | undefined): boolean {
  return isAdmin(user)
}

/** Isolated so board creation can be relaxed later without touching routes. */
export function canCreateBoard(user: AuthzUser | null | undefined): boolean {
  return isAdmin(user)
}

/** Resolves the member's effective access on a board, or null when they have none. */
export function boardAccessFor(user: AuthzUser | null | undefined, board: BoardScope | null | undefined): BoardAccess | null {
  if (!user || !board || !isActive(user)) return null
  if (board.ownerId === user.id) return 'owner'
  const share = board.shares.find((candidate) => candidate.userId === user.id)
  if (!share) return null
  return share.role === 'editor' ? 'editor' : 'viewer'
}

export function canReadBoard(user: AuthzUser | null | undefined, board: BoardScope | null | undefined): boolean {
  return boardAccessFor(user, board) !== null
}

export function canExportBoard(user: AuthzUser | null | undefined, board: BoardScope | null | undefined): boolean {
  return canReadBoard(user, board)
}

export function canMutateBoard(user: AuthzUser | null | undefined, board: BoardScope | null | undefined): boolean {
  const access = boardAccessFor(user, board)
  return access === 'owner' || access === 'editor'
}

/** Rename, accent, sharing and deletion are owner-only. */
export function canManageBoard(user: AuthzUser | null | undefined, board: BoardScope | null | undefined): boolean {
  return boardAccessFor(user, board) === 'owner'
}

export function canShareBoard(user: AuthzUser | null | undefined, board: BoardScope | null | undefined): boolean {
  return canManageBoard(user, board)
}

export function canDeleteBoard(user: AuthzUser | null | undefined, board: BoardScope | null | undefined): boolean {
  return canManageBoard(user, board)
}
