import { beforeAll, describe, expect, it } from 'vitest'
import { GET as boardGET, PATCH as boardPATCH, DELETE as boardDELETE } from '@/app/api/boards/[id]/route'
import { GET as exportGET } from '@/app/api/boards/[id]/export/route'
import { POST as mutationsPOST } from '@/app/api/boards/[id]/mutations/route'
import { GET as boardsGET, POST as boardsPOST } from '@/app/api/boards/route'
import { GET as usersGET, POST as usersPOST } from '@/app/api/users/route'
import { PATCH as userPATCH } from '@/app/api/users/[id]/route'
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
import type { FakeGitHubServer } from './helpers/fake-github'

const FORBIDDEN_MESSAGE = 'You don’t have access to this board.'

let github: FakeGitHubServer
let cookies: Record<string, string>

beforeAll(async () => {
  github = resetServerState()
  await seedUsers(github, [
    { id: 'user-ada', username: 'ada', password: 'ada-password-123', role: 'admin' },
    { id: 'user-olive', username: 'olive', password: 'olive-password-123' },
    { id: 'user-ed', username: 'eddie', password: 'editor-password-123' },
    { id: 'user-val', username: 'val', password: 'viewer-password-123' },
    { id: 'user-uma', username: 'uma', password: 'unassigned-password-123' },
  ])
  seedBoard(github, {
    id: 'board-b',
    title: 'Team Roadmap',
    ownerId: 'user-olive',
    shares: [
      { userId: 'user-ed', role: 'editor' },
      { userId: 'user-val', role: 'viewer' },
    ],
  })

  const credentials: Array<[string, string]> = [
    ['ada', 'ada-password-123'],
    ['olive', 'olive-password-123'],
    ['ed', 'editor-password-123'],
    ['val', 'viewer-password-123'],
    ['uma', 'unassigned-password-123'],
  ]
  cookies = {}
  for (const [name, password] of credentials) {
    const login = await loginWithPassword(name === 'ed' ? 'eddie' : name, password)
    expect(login.response.status).toBe(200)
    cookies[name] = login.cookie
  }
})

function capture(response: Response): Promise<RequestCapture> {
  return RequestCapture.from(response)
}

function boardGet(id: string, cookie?: string) {
  return boardGET(apiRequest(`/boards/${id}`, { cookie }), routeContext(id))
}

function taskCreateMutate(cookie: string | undefined, boardId: string, title: string) {
  const sha = fileSha(github, `boards/${boardId}.json`)
  const request = apiRequest(`/boards/${boardId}/mutations`, {
    method: 'POST',
    cookie,
    body: { expectedSha: sha, op: { type: 'task.create', columnId: `${boardId}-todo`, title } },
  })
  return mutationsPOST(request, routeContext(boardId))
}

describe('role and permission matrix (server-enforced)', () => {
  it('enforces board reads for admin, board owner, editor, viewer, unassigned and unauthenticated callers', async () => {
    const unauth = await capture(await boardGet('board-b'))
    expect(unauth.status).toBe(401)

    const expected: Record<string, number> = { ada: 403, olive: 200, ed: 200, val: 200, uma: 403 }
    const forbiddenResponses: RequestCapture[] = []

    for (const [name, status] of Object.entries(expected)) {
      const res = await capture(await boardGet('board-b', cookies[name]))
      expect(res.status, name).toBe(status)

      if (status === 403) {
        forbiddenResponses.push(res)
        expect(res.json.error).toBe(FORBIDDEN_MESSAGE)
        expect(res.text).not.toContain('Team Roadmap')
        expect(res.json).not.toHaveProperty('board')
        expect(res.json).not.toHaveProperty('sha')
        expect(res.json).not.toHaveProperty('access')
      } else {
        expect((res.json.board as { title: string }).title).toBe('Team Roadmap')
        expect(res.json.access).toBe(name === 'olive' ? 'owner' : name === 'ed' ? 'editor' : 'viewer')
        expect(res.json.sha).toBe(fileSha(github, 'boards/board-b.json'))
      }
    }
    expect(forbiddenResponses).toHaveLength(2)

    // A nonexistent board id returns the same 403 body as an unauthorized one.
    const missing = await capture(await boardGet('board-missing', cookies.olive))
    expect(missing.status).toBe(403)
    expect(missing.json).toEqual(forbiddenResponses[0].json)

    // Admin default visibility: only owned or explicitly shared boards are listed.
    const adminList = await capture(await boardsGET(apiRequest('/boards', { cookie: cookies.ada })))
    expect(adminList.status).toBe(200)
    expect((adminList.json.boards as Array<{ id: string }>).some((board) => board.id === 'board-b')).toBe(false)

    const ownerList = await capture(await boardsGET(apiRequest('/boards', { cookie: cookies.olive })))
    const summary = (ownerList.json.boards as Array<{ id: string; access?: string }>).find((board) => board.id === 'board-b')
    expect(summary?.access).toBe('owner')

    const unauthList = await boardsGET(apiRequest('/boards'))
    expect(unauthList.status).toBe(401)
  })

  it('enforces board mutations: owners and editors only, viewers rejected with 403 and zero metadata', async () => {
    const before = fileSha(github, 'boards/board-b.json')
    const beforeContent = fileContent(github, 'boards/board-b.json')

    const unauth = await mutationsPOST(
      apiRequest('/boards/board-b/mutations', {
        method: 'POST',
        body: {
          expectedSha: before,
          op: { type: 'task.create', columnId: 'board-b-todo', title: 'Unauthenticated edit' },
        },
      }),
      routeContext('board-b'),
    )
    expect(unauth.status).toBe(401)

    for (const name of ['ada', 'val', 'uma']) {
      const res = await capture(await taskCreateMutate(cookies[name], 'board-b', `Blocked by ${name}`))
      expect(res.status, name).toBe(403)
      expect(res.text).not.toContain('Team Roadmap')
      expect(res.json).not.toHaveProperty('board')
      expect(res.json).not.toHaveProperty('sha')
    }

    // Nothing was written by the rejected attempts.
    expect(fileSha(github, 'boards/board-b.json')).toBe(before)
    expect(fileContent(github, 'boards/board-b.json')).toBe(beforeContent)

    const byOwner = await capture(await taskCreateMutate(cookies.olive, 'board-b', 'Owner edit'))
    expect(byOwner.status).toBe(200)
    expect(byOwner.json.access).toBe('owner')

    const byEditor = await capture(await taskCreateMutate(cookies.ed, 'board-b', 'Editor edit'))
    expect(byEditor.status).toBe(200)
    expect(byEditor.json.access).toBe('editor')

    const stored = JSON.parse(fileContent(github, 'boards/board-b.json')) as { tasks: Array<{ title: string }> }
    expect(stored.tasks.map((task) => task.title)).toEqual(expect.arrayContaining(['Owner edit', 'Editor edit']))
    expect(stored.tasks.some((task) => task.title.startsWith('Blocked'))).toBe(false)
  })

  it('limits sharing changes to the board owner', async () => {
    seedBoard(github, { id: 'board-share', title: 'Shareable Board', ownerId: 'user-olive' })

    const unauth = await boardPATCH(
      apiRequest('/boards/board-share', {
        method: 'PATCH',
        body: { expectedSha: fileSha(github, 'boards/board-share.json'), shares: [{ userId: 'user-val', role: 'viewer' }] },
      }),
      routeContext('board-share'),
    )
    expect(unauth.status).toBe(401)

    for (const name of ['ada', 'ed', 'val', 'uma']) {
      const res = await capture(
        await boardPATCH(
          apiRequest('/boards/board-share', {
            method: 'PATCH',
            cookie: cookies[name],
            body: { expectedSha: fileSha(github, 'boards/board-share.json'), shares: [{ userId: 'user-val', role: 'viewer' }] },
          }),
          routeContext('board-share'),
        ),
      )
      expect(res.status, name).toBe(403)
      expect(res.text).not.toContain('Shareable Board')
      expect(res.json).not.toHaveProperty('board')
      expect(res.json).not.toHaveProperty('sha')
    }
    expect(JSON.parse(fileContent(github, 'boards/board-share.json')).shares).toEqual([])

    const owner = await capture(
      await boardPATCH(
        apiRequest('/boards/board-share', {
          method: 'PATCH',
          cookie: cookies.olive,
          body: { expectedSha: fileSha(github, 'boards/board-share.json'), shares: [{ userId: 'user-val', role: 'viewer' }] },
        }),
        routeContext('board-share'),
      ),
    )
    expect(owner.status).toBe(200)
    expect((owner.json.board as { shares: unknown }).shares).toEqual([{ userId: 'user-val', role: 'viewer' }])

    const index = JSON.parse(fileContent(github, 'boards/index.json')) as {
      boards: Array<{ id: string; shares: Array<{ userId: string; role: string }> }>
    }
    expect(index.boards.find((entry) => entry.id === 'board-share')?.shares).toEqual([
      { userId: 'user-val', role: 'viewer' },
    ])
  })

  it('limits board deletion to the owner and removes the index entry before the board file', async () => {
    seedBoard(github, { id: 'board-del', title: 'Doomed Board', ownerId: 'user-olive' })

    const deleteAs = async (cookie?: string) => {
      const sha = fileSha(github, 'boards/board-del.json')
      const request = apiRequest('/boards/board-del', { method: 'DELETE', cookie, headers: { 'x-expected-sha': sha } })
      return capture(await boardDELETE(request, routeContext('board-del')))
    }

    expect((await deleteAs()).status).toBe(401)
    for (const name of ['ada', 'ed', 'val', 'uma']) {
      const res = await deleteAs(cookies[name])
      expect(res.status, name).toBe(403)
      expect(res.text).not.toContain('Doomed Board')
      expect(github.getFile('boards/board-del.json')).toBeDefined()
    }

    const ok = await deleteAs(cookies.olive)
    expect(ok.status).toBe(200)
    expect(ok.json).toEqual({ ok: true })
    expect(github.getFile('boards/board-del.json')).toBeUndefined()
    const index = JSON.parse(fileContent(github, 'boards/index.json')) as { boards: Array<{ id: string }> }
    expect(index.boards.some((entry) => entry.id === 'board-del')).toBe(false)
  })

  it('allows export for every member with board access and rejects everyone else', async () => {
    const exportAs = async (cookie?: string, format = 'markdown') =>
      capture(await exportGET(apiRequest(`/boards/board-b/export?format=${format}`, { cookie }), routeContext('board-b')))

    expect((await exportAs()).status).toBe(401)

    for (const name of ['ada', 'uma']) {
      const res = await exportAs(cookies[name])
      expect(res.status, name).toBe(403)
      expect(res.text).not.toContain('Team Roadmap')
    }

    for (const name of ['olive', 'ed', 'val']) {
      const res = await exportAs(cookies[name])
      expect(res.status, name).toBe(200)
      expect(String(res.json.content)).toContain('# Team Roadmap')
      expect(String(res.json.filename)).toMatch(/^team-roadmap-\d{4}-\d{2}-\d{2}\.md$/)
    }

    const viewerJson = await exportAs(cookies.val, 'json')
    expect(viewerJson.status).toBe(200)
    expect(JSON.parse(String(viewerJson.json.content)).format).toBe('lab-todo.board.v1')
  })

  it('restricts board creation and user administration to administrators', async () => {
    const createBoard = (cookie?: string, title = 'Admin board') =>
      boardsPOST(apiRequest('/boards', { method: 'POST', cookie, body: { title } }))

    expect((await createBoard()).status).toBe(401)
    for (const name of ['olive', 'ed', 'val', 'uma']) {
      const res = await capture(await createBoard(cookies[name], `Blocked ${name}`))
      expect(res.status, name).toBe(403)
      expect(res.json).not.toHaveProperty('board')
    }

    const created = await capture(await createBoard(cookies.ada, 'Admin Owned Board'))
    expect(created.status).toBe(201)
    const board = created.json.board as { id: string; ownerId: string; accent: string }
    expect(board.ownerId).toBe('user-ada')
    expect(created.json.access).toBe('owner')
    expect(board.accent).toBe('terracotta')

    const adminList = await capture(await boardsGET(apiRequest('/boards', { cookie: cookies.ada })))
    expect((adminList.json.boards as Array<{ id: string }>).some((entry) => entry.id === board.id)).toBe(true)
    const unassignedList = await capture(await boardsGET(apiRequest('/boards', { cookie: cookies.uma })))
    expect((unassignedList.json.boards as Array<{ id: string }>).some((entry) => entry.id === board.id)).toBe(false)

    const createUser = (cookie?: string, username = 'newbie') =>
      usersPOST(
        apiRequest('/users', {
          method: 'POST',
          cookie,
          body: { username, temporaryPassword: 'temporary-pass-1', role: 'user' },
        }),
      )

    expect((await createUser()).status).toBe(401)
    for (const name of ['olive', 'ed', 'val', 'uma']) {
      const res = await capture(await createUser(cookies[name], `blocked-${name}`))
      expect(res.status, name).toBe(403)
      expect(res.json).not.toHaveProperty('user')
    }

    const createdUser = await capture(await createUser(cookies.ada, 'newbie'))
    expect(createdUser.status).toBe(201)
    const user = createdUser.json.user as { id: string; username: string; mustChangePassword: boolean }
    expect(user.username).toBe('newbie')
    expect(user.mustChangePassword).toBe(true)
    expect(createdUser.text).not.toContain('passwordHash')

    const updateUser = (cookie: string | undefined, body: Record<string, unknown>) =>
      userPATCH(apiRequest('/users/user-uma', { method: 'PATCH', cookie, body }), routeContext('user-uma'))

    expect((await updateUser(undefined, { status: 'disabled' })).status).toBe(401)
    for (const name of ['olive', 'ed', 'val']) {
      const res = await updateUser(cookies[name], { status: 'disabled' })
      expect(res.status, name).toBe(403)
    }

    const disabled = await capture(await updateUser(cookies.ada, { status: 'disabled' }))
    expect(disabled.status).toBe(200)
    expect((disabled.json.user as { status: string }).status).toBe('disabled')
    const reenabled = await updateUser(cookies.ada, { status: 'active' })
    expect(reenabled.status).toBe(200)

    // Only admins can read the global user directory (boards deliver scoped member projections).
    expect((await usersGET(apiRequest('/users', { cookie: cookies.ada }))).status).toBe(200)
    expect((await usersGET(apiRequest('/users', { cookie: cookies.olive }))).status).toBe(403)
    expect((await usersGET(apiRequest('/users'))).status).toBe(401)
  })
})
