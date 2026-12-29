import type { BoardAccess } from './types'

export interface Permissions {
  canEditTasks: boolean
  canManageColumns: boolean
  canManageBoard: boolean
  canCreateBoard: boolean
  canManageUsers: boolean
  isViewer: boolean
}

/**
 * Client-side projection of the server's permission policy. It only drives which
 * controls are shown — every request is authorized again on the server.
 */
export function permissionsFor(session: { role: 'admin' | 'user' } | null, access: BoardAccess | null): Permissions {
  const isAdmin = session?.role === 'admin'
  return {
    canEditTasks: access === 'owner' || access === 'editor',
    canManageColumns: access === 'owner' || access === 'editor',
    canManageBoard: access === 'owner',
    canCreateBoard: isAdmin,
    canManageUsers: isAdmin,
    isViewer: access === 'viewer',
  }
}

export const BOARD_ACCESS_LABEL: Record<BoardAccess, string> = {
  owner: 'Board Owner',
  editor: 'Editor',
  viewer: 'Viewer',
}

export const ROLE_META: Record<BoardAccess, { label: string; summary: string }> = {
  owner: { label: 'Board Owner', summary: 'Manage boards, columns, sharing and tasks' },
  editor: { label: 'Editor', summary: 'Create and edit tasks and columns, no board settings' },
  viewer: { label: 'Viewer', summary: 'Read-only. Filter and export stay active' },
}
