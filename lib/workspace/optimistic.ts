import type { BoardWithTasks } from './types'

export interface FailureResolutionInput {
  /** Board the failed mutation targeted. */
  boardId: string
  /** Board currently open in the UI. */
  activeBoardId: string | null
  /** True when this mutation is still the newest optimistic change for the board. */
  isLatest: boolean
  /** Last server-confirmed board state shown before the optimistic edit. */
  confirmedBoard: BoardWithTasks | null
  /** Latest board returned with a 409 conflict, when the server supplied one. */
  conflictBoard?: BoardWithTasks | null
}

export interface FailureResolution {
  board: BoardWithTasks
  reason: 'conflict' | 'rollback'
}

/**
 * Decides what the client should show after a failed board mutation.
 * A 409 adopts the server's latest board; any other failure restores the last
 * confirmed state so the optimistic change never lingers. Returns null when a
 * newer optimistic mutation is already in flight (its own result will settle).
 */
export function resolveOptimisticFailure(input: FailureResolutionInput): FailureResolution | null {
  if (input.activeBoardId !== input.boardId) return null
  if (!input.isLatest) return null
  if (input.conflictBoard && input.conflictBoard.id === input.boardId) {
    return { board: input.conflictBoard, reason: 'conflict' }
  }
  if (input.confirmedBoard && input.confirmedBoard.id === input.boardId) {
    return { board: input.confirmedBoard, reason: 'rollback' }
  }
  return null
}
