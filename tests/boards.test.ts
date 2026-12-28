import { beforeAll, describe, expect, it } from 'vitest'
import { GET as boardRoute, PATCH as boardPatchRoute } from '@/app/api/boards/[id]/route'
import { GET as exportRoute } from '@/app/api/boards/[id]/export/route'
import { POST as mutationsRoute } from '@/app/api/boards/[id]/mutations/route'
import { GET as boardsRoute, POST as boardsPostRoute } from '@/app/api/boards/route'
import {
  RequestCapture,
  apiRequest,
  fileContent,
  loginWithPassword,
  resetServerState,
  routeContext,
  seedUsers,
} from './helpers/api'
import type { FakeGitHubServer } from './helpers/fake-github'

let github: FakeGitHubServer
let cookie: string

beforeAll(async () => {
  github = resetServerState()
  await seedUsers(github, [{ id: 'user-ada', username: 'ada', password: 'ada-password-123', role: 'admin' }])
  const login = await loginWithPassword('ada', 'ada-password-123')
  expect(login.response.status).toBe(200)
  cookie = login.cookie
})

describe('board create/update APIs, accents and exports', () => {
  it('persists the accent in boards/index.json and every create/update response, surviving reloads', async () => {
    const created = await RequestCapture.from(
      await boardsPostRoute(
        apiRequest('/boards', { method: 'POST', cookie, body: { title: 'Accent Board', accent: 'cobalt' } }),
      ),
    )
    expect(created.status).toBe(201)
    const board = created.json.board as { id: string; accent: string; columns: Array<{ title: string }> }
    expect(board.accent).toBe('cobalt')
    expect(created.json.access).toBe('owner')
    expect(board.columns.map((column) => column.title)).toEqual(['Backlog', 'Todo', 'In Progress', 'Done'])
    const sha1 = String(created.json.sha)

    const index = JSON.parse(fileContent(github, 'boards/index.json')) as {
      boards: Array<{ id: string; accent?: string }>
    }
    expect(index.boards.find((entry) => entry.id === board.id)?.accent).toBe('cobalt')

    const storedFile = JSON.parse(fileContent(github, `boards/${board.id}.json`)) as {
      accent: string
      schemaVersion: number
      id: string
    }
    expect(storedFile.accent).toBe('cobalt')
    expect(storedFile.schemaVersion).toBe(1)
    expect(storedFile.id).toBe(board.id)

    // Reload: a fresh GET returns the persisted accent.
    const reloaded = await RequestCapture.from(
      await boardRoute(apiRequest(`/boards/${board.id}`, { cookie }), routeContext(board.id)),
    )
    expect(reloaded.status).toBe(200)
    expect((reloaded.json.board as { accent: string }).accent).toBe('cobalt')

    const patched = await RequestCapture.from(
      await boardPatchRoute(
        apiRequest(`/boards/${board.id}`, {
          method: 'PATCH',
          cookie,
          body: { expectedSha: sha1, title: 'Renamed Accent Board', accent: 'plum' },
        }),
        routeContext(board.id),
      ),
    )
    expect(patched.status).toBe(200)
    expect((patched.json.board as { accent: string; title: string }).accent).toBe('plum')
    expect((patched.json.board as { title: string }).title).toBe('Renamed Accent Board')
    const sha2 = String(patched.json.sha)

    const indexAfter = JSON.parse(fileContent(github, 'boards/index.json')) as {
      boards: Array<{ id: string; accent?: string; title: string }>
    }
    expect(indexAfter.boards.find((entry) => entry.id === board.id)).toMatchObject({
      accent: 'plum',
      title: 'Renamed Accent Board',
    })

    const stale = await RequestCapture.from(
      await boardPatchRoute(
        apiRequest(`/boards/${board.id}`, {
          method: 'PATCH',
          cookie,
          body: { expectedSha: sha1, accent: 'sage' },
        }),
        routeContext(board.id),
      ),
    )
    expect(stale.status).toBe(409)
    expect((stale.json.board as { accent: string }).accent).toBe('plum')
    expect(stale.json.sha).toBe(sha2)
    expect(JSON.parse(fileContent(github, `boards/${board.id}.json`)).accent).toBe('plum')
  })

  it('defaults the accent to terracotta and exposes it in board summaries', async () => {
    const created = await RequestCapture.from(
      await boardsPostRoute(apiRequest('/boards', { method: 'POST', cookie, body: { title: 'Default Accent' } })),
    )
    expect(created.status).toBe(201)
    const id = (created.json.board as { id: string }).id
    expect((created.json.board as { accent: string }).accent).toBe('terracotta')

    const index = JSON.parse(fileContent(github, 'boards/index.json')) as {
      boards: Array<{ id: string; accent?: string }>
    }
    expect(index.boards.find((entry) => entry.id === id)?.accent).toBe('terracotta')

    const list = await RequestCapture.from(await boardsRoute(apiRequest('/boards', { cookie })))
    const summary = (list.json.boards as Array<{ id: string; accent?: string; access?: string }>).find(
      (entry) => entry.id === id,
    )
    expect(summary?.accent).toBe('terracotta')
    expect(summary?.access).toBe('owner')
  })

  it('exports boards as Markdown and JSON from the server so export follows read permissions', async () => {
    const created = await RequestCapture.from(
      await boardsPostRoute(apiRequest('/boards', { method: 'POST', cookie, body: { title: 'Export Board' } })),
    )
    expect(created.status).toBe(201)
    const id = (created.json.board as { id: string }).id
    const sha = String(created.json.sha)

    const mutation = await RequestCapture.from(
      await mutationsRoute(
        apiRequest(`/boards/${id}/mutations`, {
          method: 'POST',
          cookie,
          body: {
            expectedSha: sha,
            op: {
              type: 'task.create',
              columnId: (created.json.board as { columns: Array<{ id: string; title: string }> }).columns[1].id,
              title: 'Write docs',
              description: 'Draft **release** notes',
              priority: 'high',
              tags: ['docs'],
              dueDate: '2026-02-01',
            },
          },
        }),
        routeContext(id),
      ),
    )
    expect(mutation.status).toBe(200)

    const markdown = await RequestCapture.from(
      await exportRoute(apiRequest(`/boards/${id}/export?format=markdown`, { cookie }), routeContext(id)),
    )
    expect(markdown.status).toBe(200)
    expect(markdown.json.format).toBe('markdown')
    expect(String(markdown.json.filename)).toMatch(/^export-board-\d{4}-\d{2}-\d{2}\.md$/)
    const markdownContent = String(markdown.json.content)
    expect(markdownContent).toContain('# Export Board')
    expect(markdownContent).toContain('- [ ] Write docs')
    expect(markdownContent).toContain('Draft **release** notes')
    expect(markdownContent).toContain('Priority: High')
    expect(markdownContent).toContain('Tags: docs')

    const json = await RequestCapture.from(
      await exportRoute(apiRequest(`/boards/${id}/export?format=json`, { cookie }), routeContext(id)),
    )
    expect(json.status).toBe(200)
    expect(String(json.json.filename)).toMatch(/^export-board-\d{4}-\d{2}-\d{2}\.json$/)
    const parsed = JSON.parse(String(json.json.content)) as {
      format: string
      board: { title: string }
      columns: Array<{ title: string; tasks: Array<{ title: string; priority: string }> }>
    }
    expect(parsed.format).toBe('lab-todo.board.v1')
    expect(parsed.board.title).toBe('Export Board')
    expect(parsed.columns[1].tasks[0]).toMatchObject({ title: 'Write docs', priority: 'high' })

    // Export never exposes design tokens or another user's private fields.
    expect(String(json.json.content)).not.toContain('passwordHash')

    // The default export format is Markdown.
    const defaultFormat = await RequestCapture.from(
      await exportRoute(apiRequest(`/boards/${id}/export`, { cookie }), routeContext(id)),
    )
    expect(defaultFormat.status).toBe(200)
    expect(defaultFormat.json.format).toBe('markdown')
  })
})
