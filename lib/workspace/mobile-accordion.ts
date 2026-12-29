import { columnTasks } from './board-ops'
import type { Column, Task } from './types'

export const MOBILE_ACCORDION_KEY_PREFIX = 'lab-todo:mobile-cols:'
export const MOVE_SHEET_HISTORY_KEY = 'labTodoMoveSheet'

export type MobileMoveAction =
  | { type: 'column'; columnId: string }
  | { type: 'top' }
  | { type: 'up' }
  | { type: 'down' }

/** Done starts collapsed based strictly on the column's data-model flag, never its title. */
export function defaultCollapsedForColumn(column: Pick<Column, 'isDone'>): boolean {
  return column.isDone
}

export function isColumnCollapsed(
  column: Pick<Column, 'id' | 'isDone'>,
  overrides: Record<string, boolean>,
): boolean {
  if (Object.prototype.hasOwnProperty.call(overrides, column.id)) {
    return overrides[column.id]
  }
  return defaultCollapsedForColumn(column)
}

export function mobileAccordionStorageKey(boardId: string): string {
  return `${MOBILE_ACCORDION_KEY_PREFIX}${boardId}`
}

export function readCollapsedMap(boardId: string): Record<string, boolean> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(mobileAccordionStorageKey(boardId))
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, boolean> = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'boolean') out[key] = value
    }
    return out
  } catch {
    return {}
  }
}

export function writeCollapsedMap(boardId: string, map: Record<string, boolean>): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(mobileAccordionStorageKey(boardId), JSON.stringify(map))
  } catch {
    // Storage failures (private mode / quota) fall back to defaults gracefully.
  }
}

/**
 * Computes the target `{ columnId, index }` for `moveTask` against the full board ordering.
 * Returns `null` when the requested move would be a no-op.
 */
export function computeMoveTarget(
  allTasks: Task[],
  taskId: string,
  action: MobileMoveAction,
): { columnId: string; index: number } | null {
  const task = allTasks.find((candidate) => candidate.id === taskId)
  if (!task) return null

  if (action.type === 'column') {
    if (action.columnId === task.columnId) return null
    const dest = columnTasks(allTasks, action.columnId, taskId)
    return { columnId: action.columnId, index: dest.length }
  }

  const col = columnTasks(allTasks, task.columnId)
  const currentIndex = col.findIndex((candidate) => candidate.id === taskId)
  if (currentIndex < 0) return null

  if (action.type === 'top') {
    if (currentIndex === 0) return null
    return { columnId: task.columnId, index: 0 }
  }
  if (action.type === 'up') {
    if (currentIndex === 0) return null
    return { columnId: task.columnId, index: currentIndex - 1 }
  }
  if (currentIndex >= col.length - 1) return null
  return { columnId: task.columnId, index: currentIndex + 1 }
}

/** Preserves existing Next.js/browser `history.state` fields while attaching our sheet marker. */
export function buildMoveSheetHistoryState(currentState: unknown, token: string): Record<string, unknown> {
  if (currentState && typeof currentState === 'object' && !Array.isArray(currentState)) {
    return { ...(currentState as Record<string, unknown>), [MOVE_SHEET_HISTORY_KEY]: token }
  }
  return { [MOVE_SHEET_HISTORY_KEY]: token }
}

export function isActiveMoveSheetState(currentState: unknown, token: string): boolean {
  if (!currentState || typeof currentState !== 'object' || Array.isArray(currentState)) return false
  return (currentState as Record<string, unknown>)[MOVE_SHEET_HISTORY_KEY] === token
}
