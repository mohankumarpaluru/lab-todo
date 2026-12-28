import { beforeAll, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { POST as loginRoute } from '@/app/api/auth/login/route'
import { POST as logoutRoute } from '@/app/api/auth/logout/route'
import { GET as sessionRoute } from '@/app/api/auth/session/route'
import { GET as boardRoute, PATCH as boardPatchRoute } from '@/app/api/boards/[id]/route'
import { GET as exportRoute } from '@/app/api/boards/[id]/export/route'
import { POST as mutationsRoute } from '@/app/api/boards/[id]/mutations/route'
import { GET as boardsRoute, POST as boardsPostRoute } from '@/app/api/boards/route'
import { GET as statusRoute } from '@/app/api/status/route'
import { GET as usersRoute } from '@/app/api/users/route'
import { MarkdownContent, safeUrlTransform } from '@/components/workspace/markdown-content'
import {
  API_BASE,
  APP_ORIGIN,
  RequestCapture,
  TEST_PAT,
  TEST_SESSION_SECRET,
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

let github: FakeGitHubServer
let cookie: string

beforeAll(async () => {
  github = resetServerState()
  await seedUsers(github, [{ id: 'user-sec', username: 'sec', password: 'security-pass-123', role: 'admin' }])
  seedBoard(github, { id: 'board-sec', title: 'Secret Board', ownerId: 'user-sec' })
  const login = await loginWithPassword('sec', 'security-pass-123')
  expect(login.response.status).toBe(200)
  cookie = login.cookie
})

describe('request hardening', () => {
  it('rejects mutating requests whose Origin is missing or does not match APP_ORIGIN', async () => {
    const sha = fileSha(github, 'boards/board-sec.json')
    const op = { type: 'task.create', columnId: 'board-sec-todo', title: 'CSRF task' }
    const send = (origin?: string | null) =>
      mutationsRoute(
        apiRequest('/boards/board-sec/mutations', { method: 'POST', cookie, origin, body: { expectedSha: sha, op } }),
        routeContext('board-sec'),
      )

    const missingOrigin = await send(null)
    expect(missingOrigin.status).toBe(403)
    expect((await missingOrigin.json()).error).toContain('origin')

    const evilOrigin = await send('https://evil.example')
    expect(evilOrigin.status).toBe(403)
    expect((await evilOrigin.json()).error).toBe('Request origin is not allowed.')

    // Rejected CSRF attempts never reach GitHub.
    expect(fileSha(github, 'boards/board-sec.json')).toBe(sha)
    expect(github.requests.filter((request) => request.method === 'PUT' && request.path === 'boards/board-sec.json')).toHaveLength(0)

    const evilLogout = await logoutRoute(
      apiRequest('/auth/logout', { method: 'POST', origin: 'https://evil.example', cookie, body: {} }),
    )
    expect(evilLogout.status).toBe(403)

    const evilBoardDelete = await boardPatchRoute(
      apiRequest('/boards/board-sec', {
        method: 'PATCH',
        cookie,
        origin: 'https://evil.example',
        body: { expectedSha: sha, title: 'Hijacked' },
      }),
      routeContext('board-sec'),
    )
    expect(evilBoardDelete.status).toBe(403)

    const allowed = await send()
    expect(allowed.status).toBe(200)
  })

  it('sets Cache-Control: no-store on every API response', async () => {
    const responses: Response[] = [
      await statusRoute(),
      await loginRoute(
        apiRequest('/auth/login', { method: 'POST', body: { username: 'sec', password: 'wrong-password-1' } }),
      ),
      await sessionRoute(apiRequest('/auth/session', { cookie })),
      await boardsRoute(apiRequest('/boards', { cookie })),
      await boardRoute(apiRequest('/boards/board-sec', { cookie }), routeContext('board-sec')),
      await mutationsRoute(
        apiRequest('/boards/board-sec/mutations', { method: 'POST', cookie, body: {} }),
        routeContext('board-sec'),
      ),
      await exportRoute(apiRequest('/boards/board-sec/export', { cookie }), routeContext('board-sec')),
      await boardRoute(apiRequest('/boards/board-missing', { cookie }), routeContext('board-missing')),
    ]
    expect(responses.map((response) => response.status)).toEqual([200, 401, 200, 200, 200, 422, 200, 403])
    for (const response of responses) {
      expect(response.headers.get('cache-control')).toBe('no-store')
      await response.text()
    }
  })

  it('validates every input with Zod and returns 422 for malformed payloads', async () => {
    const sha = fileSha(github, 'boards/board-sec.json')
    const postMutation = (body: unknown) =>
      mutationsRoute(
        apiRequest('/boards/board-sec/mutations', { method: 'POST', cookie, body }),
        routeContext('board-sec'),
      )

    expect((await loginRoute(apiRequest('/auth/login', { method: 'POST', body: { username: 'sec' } }))).status).toBe(422)
    expect(
      (
        await loginRoute(
          apiRequest('/auth/login', { method: 'POST', body: { username: 'sec', password: 'x', rememberMe: true } }),
        )
      ).status,
    ).toBe(422)

    expect(
      (await boardsPostRoute(apiRequest('/boards', { method: 'POST', cookie, body: { title: '   ' } }))).status,
    ).toBe(422)
    expect(
      (
        await boardsPostRoute(
          apiRequest('/boards', { method: 'POST', cookie, body: { title: 'Fine', accent: 'rainbow' } }),
        )
      ).status,
    ).toBe(422)

    expect((await postMutation({ op: { type: 'task.create', columnId: 'board-sec-todo', title: 'x' } })).status).toBe(422)
    expect((await postMutation({ expectedSha: sha, op: { type: 'board.nuke' } })).status).toBe(422)
    expect(
      (
        await postMutation({
          expectedSha: sha,
          op: { type: 'task.create', columnId: 'board-sec-todo', title: 'x', createdAt: 'tomorrow' },
        })
      ).status,
    ).toBe(422)
    expect(
      (
        await postMutation({
          expectedSha: sha,
          op: { type: 'column.move', columnId: 'board-sec-todo', direction: 2 },
        })
      ).status,
    ).toBe(422)

    expect(
      (
        await boardPatchRoute(
          apiRequest('/boards/board-sec', { method: 'PATCH', cookie, body: { expectedSha: sha } }),
          routeContext('board-sec'),
        )
      ).status,
    ).toBe(422)
    expect(
      (
        await boardPatchRoute(
          apiRequest('/boards/board-sec', {
            method: 'PATCH',
            cookie,
            body: { expectedSha: sha, shares: [{ userId: 'user-sec', role: 'admin' }] },
          }),
          routeContext('board-sec'),
        )
      ).status,
    ).toBe(422)

    expect((await boardRoute(apiRequest('/boards/NOT_A_BOARD', { cookie }), routeContext('NOT_A_BOARD'))).status).toBe(422)
    expect(
      (await exportRoute(apiRequest('/boards/board-sec/export?format=xml', { cookie }), routeContext('board-sec')))
        .status,
    ).toBe(422)

    const wrongContentType = await mutationsRoute(
      new Request(`${API_BASE}/boards/board-sec/mutations`, {
        method: 'POST',
        headers: {
          Cookie: cookie,
          Origin: APP_ORIGIN,
          'Content-Type': 'text/plain',
        },
        body: 'hello',
      }),
      routeContext('board-sec'),
    )
    expect(wrongContentType.status).toBe(415)

    const malformedJson = await mutationsRoute(
      new Request(`${API_BASE}/boards/board-sec/mutations`, {
        method: 'POST',
        headers: {
          Cookie: cookie,
          Origin: APP_ORIGIN,
          'Content-Type': 'application/json',
        },
        body: '{not json',
      }),
      routeContext('board-sec'),
    )
    expect(malformedJson.status).toBe(422)
  })

  it('keeps stored-file corruption failures generic', async () => {
    const id = 'board-broken'
    seedBoard(github, { id, title: 'Broken Board', ownerId: 'user-sec' })
    // Replace the file with JSON that violates the stored Zod schema.
    github.putFile(
      `boards/${id}.json`,
      JSON.stringify({ schemaVersion: 1, id, title: '', ownerId: 'user-sec', accent: 'not-an-accent' }),
    )

    const res = await RequestCapture.from(await boardRoute(apiRequest(`/boards/${id}`, { cookie }), routeContext(id)))
    expect(res.status).toBe(500)
    expect(res.json.error).toBe('Stored workspace data could not be read.')
    expect(res.text).not.toContain('accent')
    expect(res.text).not.toContain('schema')

    // Restore a valid file so later tests see a healthy board list.
    seedBoard(github, { id, title: 'Restored Board', ownerId: 'user-sec' })
  })
})

describe('Markdown XSS sanitization', () => {
  it('blocks dangerous URL protocols and drops raw HTML from task descriptions', () => {
    expect(safeUrlTransform('javascript:alert(1)')).toBe('')
    expect(safeUrlTransform('data:text/html;base64,PHNjcmlwdD4=')).toBe('')
    expect(safeUrlTransform('vbscript:msgbox(1)')).toBe('')
    expect(safeUrlTransform('https://example.com/path')).toBe('https://example.com/path')
    expect(safeUrlTransform('/relative/path')).toBe('/relative/path')

    const malicious = [
      '<script>alert("xss")</script>',
      '',
      '<img src=x onerror="alert(1)">',
      '',
      '[click me](javascript:alert(1))',
      '',
      '![pixel](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)',
      '',
      '[safe](https://example.com)',
    ].join('\n')

    const html = renderToStaticMarkup(<MarkdownContent>{malicious}</MarkdownContent>)
    // Raw HTML is escaped into text, never emitted as elements.
    expect(html).toContain('&lt;script&gt;')
    expect(html).not.toMatch(/<script/i)
    // Dangerous link targets are stripped; the unsafe image is not rendered at all.
    expect(html).not.toMatch(/<img/i)
    expect(html).not.toMatch(/href=""/i)
    expect(html).not.toMatch(/<[^>]*\sonerror\s*=/i)
    expect(html).not.toMatch(/href="javascript:/i)
    expect(html).not.toMatch(/src="data:text\/html/i)
    expect(html).not.toMatch(/href="data:/i)
    expect(html).toContain('click me')
    expect(html).toContain('href="https://example.com"')
    expect(html).toContain('rel="noopener noreferrer"')
  })
})

describe('secret handling and fail-closed configuration', () => {
  it('never serializes password hashes or secrets in API responses', async () => {
    const usersFile = JSON.parse(fileContent(github, 'users.json')) as {
      users: Array<{ passwordHash: string; passwordSalt: string }>
    }
    const hash = usersFile.users[0].passwordHash
    const salt = usersFile.users[0].passwordSalt

    const responses: Response[] = [
      await loginRoute(
        apiRequest('/auth/login', { method: 'POST', body: { username: 'sec', password: 'security-pass-123' } }),
      ),
      await sessionRoute(apiRequest('/auth/session', { cookie })),
      await usersRoute(apiRequest('/users', { cookie })),
      await boardsRoute(apiRequest('/boards', { cookie })),
      await boardRoute(apiRequest('/boards/board-sec', { cookie }), routeContext('board-sec')),
      await statusRoute(),
    ]

    const needles = [
      hash,
      salt,
      'passwordHash',
      'passwordSalt',
      'passwordParams',
      'sessionVersion',
      'security-pass-123',
      TEST_PAT,
      TEST_SESSION_SECRET,
    ]
    for (const response of responses) {
      const text = await response.text()
      for (const needle of needles) {
        expect(text, `response leaked ${needle.slice(0, 12)}`).not.toContain(needle)
      }
    }
  })

  it('reports missing configuration in production, leaks no values, and fails closed', async () => {
    const keys = [
      'GITHUB_PAT',
      'GITHUB_OWNER',
      'GITHUB_DATA_REPO',
      'SESSION_SECRET',
      'APP_ORIGIN',
      'BOOTSTRAP_ADMIN_USERNAME',
      'BOOTSTRAP_ADMIN_PASSWORD',
    ]
    const env = process.env as Record<string, string | undefined>
    const saved = new Map<string, string | undefined>(keys.map((key) => [key, process.env[key]]))
    const savedNodeEnv = env.NODE_ENV

    try {
      env.NODE_ENV = 'production'
      for (const key of keys) delete process.env[key]

      const status = await RequestCapture.from(await statusRoute())
      expect(status.status).toBe(200)
      expect(status.json.configured).toBe(false)
      expect(status.json.storage).toBe('unconfigured')
      expect(status.json.missing).toEqual(expect.arrayContaining(keys))
      expect(status.text).not.toContain(TEST_SESSION_SECRET)
      expect(status.text).not.toContain(TEST_PAT)

      const boards = await boardsRoute(apiRequest('/boards'))
      expect(boards.status).toBe(503)
      expect(boards.headers.get('cache-control')).toBe('no-store')

      const login = await loginRoute(apiRequest('/auth/login', { method: 'POST', body: { username: 'x', password: 'y' } }))
      expect(login.status).toBe(503)
    } finally {
      if (savedNodeEnv === undefined) delete env.NODE_ENV
      else env.NODE_ENV = savedNodeEnv
      for (const [key, value] of saved) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
    }
  })
})
