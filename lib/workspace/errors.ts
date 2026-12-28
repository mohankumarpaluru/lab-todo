import type { BoardWithTasks } from './types'

export interface WorkspaceErrorOptions {
  status?: number
  code?: string
}

export class WorkspaceError extends Error {
  readonly status?: number
  readonly code?: string

  constructor(message: string, options?: WorkspaceErrorOptions) {
    super(message)
    this.name = 'WorkspaceError'
    this.status = options?.status
    this.code = options?.code
  }
}

/** A board mutation was rejected because the client's sha was stale. Carries the server's latest state. */
export class WorkspaceConflictError extends WorkspaceError {
  readonly board?: BoardWithTasks
  readonly sha?: string

  constructor(message: string, options?: { board?: BoardWithTasks; sha?: string }) {
    super(message, { status: 409, code: 'conflict' })
    this.name = 'WorkspaceConflictError'
    this.board = options?.board
    this.sha = options?.sha
  }
}
