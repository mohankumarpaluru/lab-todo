import { describe, expect, it } from 'vitest'
import { ApiWorkspaceRepository, didMutationLand } from '@/lib/workspace/api-repository'
import type { BoardWithTasks } from '@/lib/workspace/types'

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...(headers ?? {}) },
  })
}

function makeBoard(overrides: Partial<BoardWithTasks> = {}): BoardWithTasks {
  return {
    id: 'b1',
    title: 'Core',
    ownerId: 'u1',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    updatedBy: 'u1',
    accent: 'terracotta',
    shares: [],
    columns: [{ id: 'c1', title: 'Todo', isDone: false }],
    tasks: [],
    ...overrides,
  }
}

describe('ApiWorkspaceRepository network resilience', () => {
  it('retries transient GET failures (network drop, 502, 503, 504, 429) up to 2 times and succeeds', async () => {
    let calls = 0
    const repo = new ApiWorkspaceRepository({
      baseUrl: 'http://app.test/todo/api',
      getRetryDelaysMs: [0, 0],
      random: () => 0.5,
      fetchImpl: (async () => {
        calls += 1
        if (calls === 1) throw new TypeError('Failed to fetch')
        if (calls === 2) return jsonResponse({ error: 'bad gateway' }, 503)
        return jsonResponse({ boards: [] }, 200)
      }) as typeof fetch,
    })

    const boards = await repo.listBoards()
    expect(boards).toEqual([])
    expect(calls).toBe(3)
  })

  it('does not retry non-transient 401/403/404/500 GET responses', async () => {
    for (const status of [401, 403, 404, 500]) {
      let calls = 0
      const repo = new ApiWorkspaceRepository({
        baseUrl: 'http://app.test/todo/api',
        getRetryDelaysMs: [0, 0],
        fetchImpl: (async () => {
          calls += 1
          return jsonResponse({ error: 'nope' }, status)
        }) as typeof fetch,
      })
      await expect(repo.listBoards()).rejects.toMatchObject({ status })
      expect(calls).toBe(1)
    }
  })

  it('differentiates offline vs. online proxy drop vs. timeout error messages', async () => {
    const offlineRepo = new ApiWorkspaceRepository({
      baseUrl: 'http://app.test/todo/api',
      getRetryDelaysMs: [],
      isOnline: () => false,
      fetchImpl: (async () => {
        throw new TypeError('Failed to fetch')
      }) as typeof fetch,
    })
    await expect(offlineRepo.listBoards()).rejects.toMatchObject({
      status: 0,
      code: 'network',
      message: expect.stringMatching(/offline/i),
    })

    const proxyRepo = new ApiWorkspaceRepository({
      baseUrl: 'http://app.test/todo/api',
      getRetryDelaysMs: [],
      isOnline: () => true,
      fetchImpl: (async () => {
        throw new TypeError('Failed to fetch')
      }) as typeof fetch,
    })
    await expect(proxyRepo.listBoards()).rejects.toMatchObject({
      status: 0,
      code: 'network',
      message: expect.stringMatching(/proxy or timeout/i),
    })

    const timeoutRepo = new ApiWorkspaceRepository({
      baseUrl: 'http://app.test/todo/api',
      getRetryDelaysMs: [],
      timeoutMs: 15,
      isOnline: () => true,
      fetchImpl: (async (_input, init) => {
        await new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('aborted')
            err.name = 'AbortError'
            reject(err)
          })
        })
        return jsonResponse({})
      }) as typeof fetch,
    })
    await expect(timeoutRepo.listBoards()).rejects.toMatchObject({
      status: 0,
      code: 'network',
      message: expect.stringMatching(/timed out/i),
    })
  })

  it('requires latestSha !== previousSha inside didMutationLand', () => {
    const prev = makeBoard({
      tasks: [
        {
          id: 't1',
          boardId: 'b1',
          columnId: 'c1',
          title: 'Ship R2',
          description: '',
          priority: 'high',
          tags: [],
          dueDate: null,
          completed: false,
          previousColumnId: null,
          order: 0,
          createdBy: 'u1',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
          updatedBy: 'u1',
        },
      ],
    })
    const same = didMutationLand({
      previousBoard: prev,
      previousSha: 'sha-1',
      latestBoard: prev,
      latestSha: 'sha-1',
      op: { type: 'task.setCompleted', taskId: 't1', completed: false },
    })
    expect(same.landed).toBe(false)
  })

  it('reconciles a dropped write that actually landed without a blind second POST', async () => {
    const initial = makeBoard()
    const createdTask = {
      id: 't-landed',
      boardId: 'b1',
      columnId: 'c1',
      title: 'Fix Zscaler drop',
      description: '',
      priority: 'medium' as const,
      tags: [],
      dueDate: null,
      completed: false,
      previousColumnId: null,
      order: 0,
      createdBy: 'u1',
      createdAt: '2026-01-01T00:01:00Z',
      updatedAt: '2026-01-01T00:01:00Z',
      updatedBy: 'u1',
    }
    const updated = makeBoard({ tasks: [createdTask] })
    const calls: string[] = []

    const repo = new ApiWorkspaceRepository({
      baseUrl: 'http://app.test/todo/api',
      reconcileDelayMs: 0,
      getRetryDelaysMs: [],
      isOnline: () => true,
      fetchImpl: (async (input, init) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        calls.push(`${method} ${url}`)
        if (method === 'GET' && calls.length === 1) return jsonResponse({ board: initial, sha: 'sha-1' })
        if (method === 'POST') throw new TypeError('Socket reset')
        return jsonResponse({ board: updated, sha: 'sha-2' })
      }) as typeof fetch,
    })

    await repo.getBoard('b1')
    const result = await repo.createTask({ boardId: 'b1', columnId: 'c1', title: 'Fix Zscaler drop' })
    expect(result.task.id).toBe('t-landed')
    expect(calls.filter((c) => c.startsWith('POST'))).toHaveLength(1)
  })

  it('adopts a fresher sha when an unlanded dropped write finishes, and keeps the queue unblocked', async () => {
    const initial = makeBoard()
    const otherEdit = makeBoard({ title: 'Edited elsewhere' })
    const finalBoard = makeBoard({ title: 'Renamed cleanly' })
    const expectedShas: string[] = []
    let postCount = 0

    const repo = new ApiWorkspaceRepository({
      baseUrl: 'http://app.test/todo/api',
      reconcileDelayMs: 0,
      getRetryDelaysMs: [],
      isOnline: () => true,
      fetchImpl: (async (_input, init) => {
        const method = init?.method ?? 'GET'
        if (method === 'GET') {
          if (postCount === 0) return jsonResponse({ board: initial, sha: 'sha-1' })
          // Verify GET returns a newer sha where the dropped write did NOT land.
          return jsonResponse({ board: otherEdit, sha: 'sha-2' })
        }
        const body = JSON.parse(String(init?.body ?? '{}')) as { expectedSha: string }
        expectedShas.push(body.expectedSha)
        postCount += 1
        if (postCount === 1) throw new TypeError('Proxy reset')
        return jsonResponse({ board: finalBoard, sha: 'sha-3' })
      }) as typeof fetch,
    })

    await repo.getBoard('b1')
    await expect(
      repo.createTask({ boardId: 'b1', columnId: 'c1', title: 'Never landed' }),
    ).rejects.toMatchObject({ status: 0, code: 'network' })

    // Retry / subsequent queued mutation should use the freshly adopted sha-2 without stalling or 409.
    const renamed = await repo.renameBoard('b1', 'Renamed cleanly')
    expect(renamed.title).toBe('Renamed cleanly')
    expect(expectedShas).toEqual(['sha-1', 'sha-2'])
  })
})
