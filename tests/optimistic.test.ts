import { describe, expect, it } from 'vitest'
import { ApiWorkspaceRepository } from '@/lib/workspace/api-repository'
import { WorkspaceConflictError } from '@/lib/workspace/errors'
import { resolveOptimisticFailure } from '@/lib/workspace/optimistic'
import type { BoardWithTasks, Task } from '@/lib/workspace/types'

const NOW = '2026-01-01T00:00:00.000Z'

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    boardId: 'b1',
    columnId: 'b1-todo',
    title: 'Task',
    description: '',
    priority: 'medium',
    tags: [],
    dueDate: null,
    completed: false,
    previousColumnId: null,
    order: 0,
    createdBy: 'user-1',
    updatedBy: 'user-1',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  }
}

function makeBoard(overrides: Partial<BoardWithTasks> = {}): BoardWithTasks {
  return {
    id: 'b1',
    title: 'Board',
    ownerId: 'user-1',
    createdAt: NOW,
    updatedAt: NOW,
    updatedBy: 'user-1',
    shares: [],
    accent: 'terracotta',
    columns: [{ id: 'b1-todo', title: 'Todo', isDone: false }],
    tasks: [makeTask()],
    ...overrides,
  }
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('optimistic UI failure resolution', () => {
  it('adopts the server board on 409, restores the confirmed board on network errors, and ignores superseded failures', () => {
    const confirmed = makeBoard({ title: 'Confirmed' })
    const conflict = makeBoard({ title: 'Server latest', tasks: [] })

    expect(
      resolveOptimisticFailure({
        boardId: 'b1',
        activeBoardId: 'b1',
        isLatest: true,
        confirmedBoard: confirmed,
        conflictBoard: conflict,
      }),
    ).toEqual({ board: conflict, reason: 'conflict' })

    expect(
      resolveOptimisticFailure({
        boardId: 'b1',
        activeBoardId: 'b1',
        isLatest: true,
        confirmedBoard: confirmed,
      }),
    ).toEqual({ board: confirmed, reason: 'rollback' })

    // A newer optimistic mutation is in flight; its own settlement decides the UI.
    expect(
      resolveOptimisticFailure({
        boardId: 'b1',
        activeBoardId: 'b1',
        isLatest: false,
        confirmedBoard: confirmed,
      }),
    ).toBeNull()

    // The user already navigated to a different board.
    expect(
      resolveOptimisticFailure({
        boardId: 'b1',
        activeBoardId: 'b2',
        isLatest: true,
        confirmedBoard: confirmed,
      }),
    ).toBeNull()
  })
})

describe('client write queue and conflict handling', () => {
  it('queues rapid edits per board and chains each returned sha into the next request', async () => {
    const board = makeBoard()
    let currentSha = 'sha-1'
    let mutationCount = 0
    let releaseFirst: () => void = () => undefined
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })
    const mutationBodies: Array<{ expectedSha: string; op: { type: string } }> = []

    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET') {
        return jsonResponse({ board, sha: currentSha, access: 'owner', sizeWarning: null })
      }
      const body = JSON.parse(String(init?.body)) as { expectedSha: string; op: { type: string } }
      mutationBodies.push(body)
      mutationCount += 1
      if (mutationCount === 1) await firstGate
      currentSha = `sha-${mutationCount + 1}`
      return jsonResponse({
        board: { ...board, title: `After ${mutationCount}` },
        sha: currentSha,
        access: 'owner',
        sizeWarning: null,
      })
    }) as typeof fetch

    const repo = new ApiWorkspaceRepository({ baseUrl: 'http://app.test/todo/api', fetchImpl })
    const first = repo.setTaskCompleted('b1', 'task-1', true)
    const second = repo.setTaskCompleted('b1', 'task-1', false)
    releaseFirst()
    await Promise.all([first, second])

    expect(mutationBodies).toHaveLength(2)
    expect(mutationBodies[0].expectedSha).toBe('sha-1')
    // The second edit was computed while the first was in flight, yet it uses
    // the sha returned by the first instead of self-conflicting.
    expect(mutationBodies[1].expectedSha).toBe('sha-2')
  })

  it('surfaces 409 conflicts with the latest board and adopts its sha for the next edit', async () => {
    const base = makeBoard()
    const serverLatest = makeBoard({ title: 'Server latest', tasks: [] })
    const expectedShas: string[] = []
    let mutations = 0

    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET') {
        return jsonResponse({ board: base, sha: 'sha-1', access: 'owner', sizeWarning: null })
      }
      const body = JSON.parse(String(init?.body)) as { expectedSha: string }
      expectedShas.push(body.expectedSha)
      mutations += 1
      if (mutations === 1) {
        return jsonResponse(
          {
            error: 'Updated elsewhere—loaded latest board',
            code: 'conflict',
            board: serverLatest,
            sha: 'sha-9',
          },
          409,
        )
      }
      return jsonResponse({ board: { ...base, title: 'Saved' }, sha: 'sha-10', access: 'owner', sizeWarning: null })
    }) as typeof fetch

    const repo = new ApiWorkspaceRepository({ baseUrl: 'http://app.test/todo/api', fetchImpl })

    let caught: unknown
    try {
      await repo.setTaskCompleted('b1', 'task-1', true)
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(WorkspaceConflictError)
    const conflict = caught as WorkspaceConflictError
    expect(conflict.message).toBe('Updated elsewhere—loaded latest board')
    expect(conflict.board?.title).toBe('Server latest')
    expect(conflict.sha).toBe('sha-9')

    await repo.setTaskCompleted('b1', 'task-1', true)
    expect(expectedShas).toEqual(['sha-1', 'sha-9'])
  })

  it('maps network failures to a WorkspaceError and 401 responses to a session error', async () => {
    const offline = new ApiWorkspaceRepository({
      baseUrl: 'http://app.test/todo/api',
      fetchImpl: (async () => {
        throw new TypeError('Failed to fetch')
      }) as typeof fetch,
    })
    await expect(offline.updateTask('b1', 'task-1', { title: 'Changed' })).rejects.toMatchObject({
      status: 0,
      code: 'network',
    })

    const expired = new ApiWorkspaceRepository({
      baseUrl: 'http://app.test/todo/api',
      fetchImpl: (async () => jsonResponse({ error: 'Sign in to continue.' }, 401)) as typeof fetch,
    })
    await expect(expired.listBoards()).rejects.toMatchObject({ status: 401 })
  })
})
