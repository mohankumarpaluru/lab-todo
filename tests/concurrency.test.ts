import { beforeAll, describe, expect, it } from 'vitest'
import { GET as boardGET } from '@/app/api/boards/[id]/route'
import { POST as mutationsPOST } from '@/app/api/boards/[id]/mutations/route'
import { serializeJson } from '@/src/lib/store/files'
import { FileConflictError } from '@/src/lib/store/transport'
import { setFileTransportForTests } from '@/src/lib/store'
import {
  RequestCapture,
  apiRequest,
  fileContent,
  fileSha,
  loginWithPassword,
  resetServerState,
  routeContext,
  seedBoard,
  seedUsers,
} from './helpers/api'
import { createTransport, type FakeGitHubServer } from './helpers/fake-github'

let github: FakeGitHubServer
let cookie: string
let sharedCookie: string

beforeAll(async () => {
  github = resetServerState()
  await seedUsers(github, [
    { id: 'user-owner', username: 'owner', password: 'owner-password-123' },
    { id: 'user-shared', username: 'shared', password: 'shared-password-123' },
  ])
  const login = await loginWithPassword('owner', 'owner-password-123')
  expect(login.response.status).toBe(200)
  cookie = login.cookie
  const sharedLogin = await loginWithPassword('shared', 'shared-password-123')
  expect(sharedLogin.response.status).toBe(200)
  sharedCookie = sharedLogin.cookie
})

function createTask(boardId: string, expectedSha: string, title: string) {
  return mutationsPOST(
    apiRequest(`/boards/${boardId}/mutations`, {
      method: 'POST',
      cookie,
      body: { expectedSha, op: { type: 'task.create', columnId: `${boardId}-todo`, title } },
    }),
    routeContext(boardId),
  )
}

async function getBoard(id: string, ifNoneMatch?: string) {
  const request = apiRequest(`/boards/${id}`, {
    cookie,
    headers: ifNoneMatch ? { 'If-None-Match': `"${ifNoneMatch}"` } : undefined,
  })
  return boardGET(request, routeContext(id))
}

describe('optimistic concurrency and GitHub persistence', () => {
  it('advances the sha on a normal write, forwards the exact client sha to GitHub and serves ETag refreshes', async () => {
    seedBoard(github, { id: 'board-write', title: 'Write Board', ownerId: 'user-owner' })

    const loaded = await RequestCapture.from(await getBoard('board-write'))
    expect(loaded.status).toBe(200)
    const sha1 = String(loaded.json.sha)
    expect(sha1).toBe(fileSha(github, 'boards/board-write.json'))

    const first = await RequestCapture.from(await createTask('board-write', sha1, 'First task'))
    expect(first.status).toBe(200)
    const sha2 = String(first.json.sha)
    expect(sha2).not.toBe(sha1)

    const board = first.json.board as { tasks: Array<{ title: string }>; access: string; sizeWarning: unknown }
    expect(board.tasks[0].title).toBe('First task')
    expect(board.access).toBe('owner')
    expect(board.sizeWarning).toBeNull()

    // The GitHub PUT used the sha the client loaded — not a freshly re-fetched one.
    const puts = github.requests.filter((request) => request.method === 'PUT' && request.path === 'boards/board-write.json')
    expect(puts).toHaveLength(1)
    expect(puts[0].body?.sha).toBe(sha1)

    // Conditional refresh: raw sha or stale ETag gets 200; matching scoped ETag gets 304.
    const rawShaRead = await RequestCapture.from(await getBoard('board-write', sha2))
    expect(rawShaRead.status).toBe(200)
    const scopedEtag = rawShaRead.headers.get('etag')?.replace(/^"|"$/g, '') ?? ''
    expect(scopedEtag).toContain(sha2)
    expect(scopedEtag).toContain('user-owner')
    expect(scopedEtag).toContain('owner')

    const staleRead = await RequestCapture.from(await getBoard('board-write', sha1))
    expect(staleRead.status).toBe(200)
    expect(staleRead.json.sha).toBe(sha2)
    expect((staleRead.json.board as { tasks: Array<{ title: string }> }).tasks[0].title).toBe('First task')

    const notModified = await getBoard('board-write', scopedEtag)
    expect(notModified.status).toBe(304)
    expect(notModified.headers.get('cache-control')).toBe('no-store')
    expect(await notModified.text()).toBe('')
  })

  it('scopes board ETags by user id and effective access role so 304 never leaks access', async () => {
    seedBoard(github, {
      id: 'board-etag',
      title: 'ETag Board',
      ownerId: 'user-owner',
      shares: [{ userId: 'user-shared', role: 'editor' }],
    })

    const ownerRead = await RequestCapture.from(await getBoard('board-etag'))
    expect(ownerRead.status).toBe(200)
    const ownerEtag = ownerRead.headers.get('etag') ?? ''
    expect(ownerEtag).toContain('owner')

    // Sending owner's ETag as the shared editor must return 200 with editor access, never 304.
    const editorWithOwnerEtag = await RequestCapture.from(
      await boardGET(
        apiRequest('/boards/board-etag', { cookie: sharedCookie, headers: { 'If-None-Match': ownerEtag } }),
        routeContext('board-etag'),
      ),
    )
    expect(editorWithOwnerEtag.status).toBe(200)
    expect(editorWithOwnerEtag.json.access).toBe('editor')
    const editorEtag = editorWithOwnerEtag.headers.get('etag') ?? ''
    expect(editorEtag).not.toBe(ownerEtag)

    // Same user & same role matches and receives 304.
    const editorRefresh = await boardGET(
      apiRequest('/boards/board-etag', { cookie: sharedCookie, headers: { 'If-None-Match': editorEtag } }),
      routeContext('board-etag'),
    )
    expect(editorRefresh.status).toBe(304)

    // Downgrade the share from editor to viewer; the old editor ETag must return 200 with viewer access.
    const raw = JSON.parse(fileContent(github, 'boards/board-etag.json')) as Record<string, unknown>
    raw.shares = [{ userId: 'user-shared', role: 'viewer' }]
    github.putFile('boards/board-etag.json', serializeJson(raw))

    const viewerWithOldEtag = await RequestCapture.from(
      await boardGET(
        apiRequest('/boards/board-etag', { cookie: sharedCookie, headers: { 'If-None-Match': editorEtag } }),
        routeContext('board-etag'),
      ),
    )
    expect(viewerWithOldEtag.status).toBe(200)
    expect(viewerWithOldEtag.json.access).toBe('viewer')
    expect(viewerWithOldEtag.headers.get('etag')).not.toBe(editorEtag)
  })

  it('rejects a stale sha with 409, returning the latest board and sha without overwriting', async () => {
    seedBoard(github, { id: 'board-stale', title: 'Stale Board', ownerId: 'user-owner' })
    const sha1 = fileSha(github, 'boards/board-stale.json')

    const first = await RequestCapture.from(await createTask('board-stale', sha1, 'First'))
    expect(first.status).toBe(200)
    const sha2 = String(first.json.sha)

    const stale = await RequestCapture.from(await createTask('board-stale', sha1, 'Second (stale)'))
    expect(stale.status).toBe(409)
    expect(stale.json.code).toBe('conflict')
    expect(stale.json.error).toBe('Updated elsewhere—loaded latest board')
    expect(stale.json.sha).toBe(sha2)
    const conflictBoard = stale.json.board as { tasks: Array<{ title: string }>; access: string }
    expect(conflictBoard.tasks.map((task) => task.title)).toEqual(['First'])
    expect(conflictBoard.access).toBe('owner')

    // No overwrite happened on GitHub.
    expect(fileSha(github, 'boards/board-stale.json')).toBe(sha2)
    const stored = JSON.parse(fileContent(github, 'boards/board-stale.json')) as { tasks: Array<{ title: string }> }
    expect(stored.tasks.map((task) => task.title)).toEqual(['First'])
    const puts = github.requests.filter((request) => request.method === 'PUT' && request.path === 'boards/board-stale.json')
    expect(puts).toHaveLength(1)
  })

  it('returns 409 with the latest state when another writer lands between the read and the write', async () => {
    seedBoard(github, { id: 'board-race', title: 'Race Board', ownerId: 'user-owner' })
    const sha1 = fileSha(github, 'boards/board-race.json')
    const underlying = createTransport(github)
    let injected = false

    setFileTransportForTests({
      read: (path) => underlying.read(path),
      remove: (path, options) => underlying.remove(path, options),
      write: async (path, content, options) => {
        if (!injected && path === 'boards/board-race.json') {
          injected = true
          const existing = github.getFile(path)
          if (existing) {
            const other = JSON.parse(existing.content) as { title: string }
            other.title = 'Changed elsewhere'
            github.putFile(path, serializeJson(other))
          }
        }
        return underlying.write(path, content, options)
      },
    })

    try {
      const res = await RequestCapture.from(await createTask('board-race', sha1, 'My edit'))
      expect(injected).toBe(true)
      expect(res.status).toBe(409)
      expect(res.json.code).toBe('conflict')
      const conflictBoard = res.json.board as { title: string; tasks: unknown[] }
      expect(conflictBoard.title).toBe('Changed elsewhere')
      expect(conflictBoard.tasks).toEqual([])
      expect(res.json.sha).toBe(fileSha(github, 'boards/board-race.json'))

      const stored = JSON.parse(fileContent(github, 'boards/board-race.json')) as { title: string; tasks: unknown[] }
      expect(stored.title).toBe('Changed elsewhere')
      expect(stored.tasks).toEqual([])
    } finally {
      setFileTransportForTests(createTransport(github))
    }
  })

  it('lets writes to different boards run concurrently and resolves a same-board race with one winner', async () => {
    seedBoard(github, { id: 'board-par-a', title: 'Parallel A', ownerId: 'user-owner' })
    seedBoard(github, { id: 'board-par-b', title: 'Parallel B', ownerId: 'user-owner' })
    const shaA = fileSha(github, 'boards/board-par-a.json')
    const shaB = fileSha(github, 'boards/board-par-b.json')

    const [resA, resB] = await Promise.all([createTask('board-par-a', shaA, 'A task'), createTask('board-par-b', shaB, 'B task')])
    const capA = await RequestCapture.from(resA)
    const capB = await RequestCapture.from(resB)
    expect(capA.status).toBe(200)
    expect(capB.status).toBe(200)
    expect(capA.json.sha).not.toBe(capB.json.sha)
    expect(JSON.parse(fileContent(github, 'boards/board-par-a.json')).tasks[0].title).toBe('A task')
    expect(JSON.parse(fileContent(github, 'boards/board-par-b.json')).tasks[0].title).toBe('B task')

    // Same board, same sha, fired together: exactly one write succeeds.
    seedBoard(github, { id: 'board-par-same', title: 'Parallel Same', ownerId: 'user-owner' })
    const sha = fileSha(github, 'boards/board-par-same.json')
    const [raceOne, raceTwo] = await Promise.all([
      createTask('board-par-same', sha, 'Race A'),
      createTask('board-par-same', sha, 'Race B'),
    ])
    const captures = [await RequestCapture.from(raceOne), await RequestCapture.from(raceTwo)]
    expect(captures.map((entry) => entry.status).sort((a, b) => a - b)).toEqual([200, 409])

    const winner = captures.find((entry) => entry.status === 200)
    const loser = captures.find((entry) => entry.status === 409)
    expect(winner).toBeDefined()
    expect(loser).toBeDefined()
    expect(loser?.json.sha).toBe(winner?.json.sha)

    const stored = JSON.parse(fileContent(github, 'boards/board-par-same.json')) as { tasks: Array<{ title: string }> }
    expect(stored.tasks).toHaveLength(1)
    expect(stored.tasks[0].title).toBe((winner?.json.board as { tasks: Array<{ title: string }> }).tasks[0].title)
  })

  it('refuses mismatched or create-only shas at the GitHub transport layer', async () => {
    const transport = createTransport(github)
    github.putFile('boards/transport-check.json', '{"a":1}')

    await expect(
      transport.write('boards/transport-check.json', '{"a":2}', { expectedSha: 'stale-sha', message: 'test' }),
    ).rejects.toBeInstanceOf(FileConflictError)
    expect(github.getFile('boards/transport-check.json')?.content).toBe('{"a":1}')

    await expect(
      transport.write('boards/transport-check.json', '{"a":3}', { expectedSha: null, message: 'test' }),
    ).rejects.toBeInstanceOf(FileConflictError)
    expect(github.getFile('boards/transport-check.json')?.content).toBe('{"a":1}')

    await expect(
      transport.remove('boards/transport-check.json', { expectedSha: 'stale-sha', message: 'test' }),
    ).rejects.toBeInstanceOf(FileConflictError)
    expect(github.getFile('boards/transport-check.json')?.content).toBe('{"a":1}')
  })

  it('flags boards whose stored JSON exceeds 800 KB', async () => {
    const now = new Date().toISOString()
    const tasks = Array.from({ length: 45 }, (_, index) => ({
      id: `task-large-${String(index).padStart(2, '0')}`,
      boardId: 'board-huge',
      columnId: 'board-huge-todo',
      title: `Large task ${index}`,
      description: 'x'.repeat(19_000),
      priority: 'medium',
      tags: ['bulk'],
      dueDate: null,
      completed: false,
      previousColumnId: null,
      order: index,
      createdBy: 'user-owner',
      updatedBy: 'user-owner',
      createdAt: now,
      updatedAt: now,
    }))
    const seeded = seedBoard(github, { id: 'board-huge', title: 'Huge Board', ownerId: 'user-owner', tasks })
    expect(Buffer.byteLength(seeded.content, 'utf8')).toBeGreaterThan(800 * 1024)

    const res = await RequestCapture.from(await getBoard('board-huge'))
    expect(res.status).toBe(200)
    const warning = res.json.sizeWarning as { sizeBytes: number; thresholdBytes: number } | null
    expect(warning).not.toBeNull()
    expect(warning?.thresholdBytes).toBe(800 * 1024)
    expect(warning?.sizeBytes ?? 0).toBeGreaterThan(800 * 1024)
    expect((res.json.board as { sizeWarning: unknown }).sizeWarning).toEqual(warning)
  })
})
