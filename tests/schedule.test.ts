import { beforeAll, describe, expect, it } from 'vitest'
import { POST as mutationsPOST } from '@/app/api/boards/[id]/mutations/route'
import { GET as todayGET } from '@/app/api/today/route'
import { clearScheduleInBoard, scheduleTaskInBoard } from '@/lib/workspace/board-ops'
import type { BoardWithTasks, Task } from '@/lib/workspace/types'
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

let github: FakeGitHubServer
let cookies: Record<string, string>

const NOW = '2026-03-10T12:00:00.000Z'
const TODAY = '2026-03-10'

function makeTask(id: string, boardId: string, columnId: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    boardId,
    columnId,
    title: `Task ${id}`,
    description: '',
    priority: 'medium',
    tags: [],
    dueDate: null,
    completed: false,
    previousColumnId: null,
    order: 0,
    createdBy: 'user-olive',
    updatedBy: 'user-olive',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  }
}

beforeAll(async () => {
  github = resetServerState()
  await seedUsers(github, [
    { id: 'user-olive', username: 'olive', password: 'olive-password-123' },
    { id: 'user-ed', username: 'eddie', password: 'editor-password-123' },
    { id: 'user-val', username: 'val', password: 'viewer-password-123' },
    { id: 'user-uma', username: 'uma', password: 'unassigned-password-123' },
  ])
  seedBoard(github, {
    id: 'board-run',
    title: 'Runway Lab',
    ownerId: 'user-olive',
    shares: [
      { userId: 'user-ed', role: 'editor' },
      { userId: 'user-val', role: 'viewer' },
    ],
    tasks: [
      makeTask('task-one', 'board-run', 'board-run-todo', { title: 'Schedule me', order: 0 }),
      makeTask('task-two', 'board-run', 'board-run-backlog', { title: 'Second block', order: 0 }),
    ],
  })

  const credentials: Array<[string, string]> = [
    ['olive', 'olive-password-123'],
    ['eddie', 'editor-password-123'],
    ['val', 'viewer-password-123'],
    ['uma', 'unassigned-password-123'],
  ]
  cookies = {}
  for (const [username, password] of credentials) {
    const login = await loginWithPassword(username, password)
    expect(login.response.status).toBe(200)
    cookies[username] = login.cookie
  }
})

async function scheduleMutate(cookie: string | undefined, taskId: string, schedule: Record<string, unknown>) {
  const sha = fileSha(github, 'boards/board-run.json')
  return RequestCapture.from(
    await mutationsPOST(
      apiRequest('/boards/board-run/mutations', {
        method: 'POST',
        cookie,
        body: { expectedSha: sha, op: { type: 'scheduleTask', taskId, ...schedule } },
      }),
      routeContext('board-run'),
    ),
  )
}

async function clearScheduleMutate(cookie: string | undefined, taskId: string, extra?: Record<string, unknown>) {
  const sha = fileSha(github, 'boards/board-run.json')
  return RequestCapture.from(
    await mutationsPOST(
      apiRequest('/boards/board-run/mutations', {
        method: 'POST',
        cookie,
        body: { expectedSha: sha, op: { type: 'clearSchedule', taskId, ...(extra ?? {}) } },
      }),
      routeContext('board-run'),
    ),
  )
}

const validSchedule = {
  scheduledDate: TODAY,
  scheduledStartMinute: 9 * 60,
  scheduledDurationMinutes: 45,
}

describe('scheduleTask mutation (server-enforced)', () => {
  it('rejects unauthenticated, viewer and unassigned callers with 401/403 and writes nothing', async () => {
    const before = fileSha(github, 'boards/board-run.json')
    const beforeContent = fileContent(github, 'boards/board-run.json')

    expect((await scheduleMutate(undefined, 'task-one', validSchedule)).status).toBe(401)

    for (const name of ['val', 'uma']) {
      const res = await scheduleMutate(cookies[name], 'task-one', validSchedule)
      expect(res.status, name).toBe(403)
      expect(res.text).not.toContain('Runway Lab')
      expect(res.json).not.toHaveProperty('board')
      expect(res.json).not.toHaveProperty('sha')
    }

    expect(fileSha(github, 'boards/board-run.json')).toBe(before)
    expect(fileContent(github, 'boards/board-run.json')).toBe(beforeContent)
  })

  it('validates dates, start minutes and block lengths with 422 and leaves the board untouched', async () => {
    const before = fileSha(github, 'boards/board-run.json')
    const beforeContent = fileContent(github, 'boards/board-run.json')

    const invalid: Array<Record<string, unknown>> = [
      { ...validSchedule, scheduledDate: '10-03-2026' },
      { ...validSchedule, scheduledDate: '' },
      { ...validSchedule, scheduledStartMinute: -15 },
      { ...validSchedule, scheduledStartMinute: 1440 },
      { ...validSchedule, scheduledStartMinute: 540.5 },
      { ...validSchedule, scheduledDurationMinutes: 14 },
      { ...validSchedule, scheduledDurationMinutes: 181 },
      { ...validSchedule, scheduledDurationMinutes: 30.5 },
      { ...validSchedule, scheduledStartMinute: '09:00' },
      // Passes the field ranges but runs past midnight; board-ops rejects it.
      { scheduledDate: TODAY, scheduledStartMinute: 1400, scheduledDurationMinutes: 120 },
    ]

    for (const bad of invalid) {
      const res = await scheduleMutate(cookies.eddie, 'task-one', bad)
      expect(res.status, JSON.stringify(bad)).toBe(422)
    }

    const missing = await scheduleMutate(cookies.eddie, 'task-missing', validSchedule)
    expect(missing.status).toBe(422)

    expect(fileSha(github, 'boards/board-run.json')).toBe(before)
    expect(fileContent(github, 'boards/board-run.json')).toBe(beforeContent)
  })

  it('persists the schedule for editors and owners, treats repeats as a no-op, and exposes it to Today', async () => {
    const before = fileSha(github, 'boards/board-run.json')

    const byEditor = await scheduleMutate(cookies.eddie, 'task-one', validSchedule)
    expect(byEditor.status).toBe(200)
    expect(byEditor.json.access).toBe('editor')
    const scheduled = (byEditor.json.board as { tasks: Task[] }).tasks.find((task) => task.id === 'task-one')
    expect(scheduled).toMatchObject({
      scheduledDate: TODAY,
      scheduledStartMinute: 540,
      scheduledDurationMinutes: 45,
      updatedBy: 'user-ed',
    })
    const afterFirst = String(byEditor.json.sha)
    expect(afterFirst).not.toBe(before)

    const stored = JSON.parse(fileContent(github, 'boards/board-run.json')) as { tasks: Task[] }
    expect(stored.tasks.find((task) => task.id === 'task-one')).toMatchObject({
      scheduledDate: TODAY,
      scheduledStartMinute: 540,
      scheduledDurationMinutes: 45,
    })

    // Re-sending identical values does not consume a write.
    const repeat = await scheduleMutate(cookies.eddie, 'task-one', validSchedule)
    expect(repeat.status).toBe(200)
    expect(String(repeat.json.sha)).toBe(afterFirst)

    const byOwner = await scheduleMutate(cookies.olive, 'task-one', {
      scheduledDate: TODAY,
      scheduledStartMinute: 600,
      scheduledDurationMinutes: 90,
    })
    expect(byOwner.status).toBe(200)
    expect(byOwner.json.access).toBe('owner')
    expect(String(byOwner.json.sha)).not.toBe(afterFirst)
    expect((byOwner.json.board as { tasks: Task[] }).tasks.find((task) => task.id === 'task-one')).toMatchObject({
      scheduledStartMinute: 600,
      scheduledDurationMinutes: 90,
      updatedBy: 'user-olive',
    })

    // Scheduled-only tasks (not due, not starred) join the Today payload for that day.
    const today = await RequestCapture.from(
      await todayGET(apiRequest(`/today?day=${TODAY}&tzOffset=0`, { cookie: cookies.olive })),
    )
    expect(today.status).toBe(200)
    const todayTask = (today.json.tasks as Array<Task & { id: string }>).find((task) => task.id === 'task-one')
    expect(todayTask).toMatchObject({
      scheduledDate: TODAY,
      scheduledStartMinute: 600,
      scheduledDurationMinutes: 90,
    })

    const otherDay = await RequestCapture.from(
      await todayGET(apiRequest('/today?day=2026-03-11&tzOffset=0', { cookie: cookies.olive })),
    )
    expect((otherDay.json.tasks as Array<{ id: string }>).some((task) => task.id === 'task-one')).toBe(false)
  })
})

describe('clearSchedule mutation (server-enforced)', () => {
  it('rejects unauthenticated, viewer and unassigned callers with 401/403 and writes nothing', async () => {
    const before = fileSha(github, 'boards/board-run.json')
    const beforeContent = fileContent(github, 'boards/board-run.json')

    expect((await clearScheduleMutate(undefined, 'task-one')).status).toBe(401)
    for (const name of ['val', 'uma']) {
      const res = await clearScheduleMutate(cookies[name], 'task-one')
      expect(res.status, name).toBe(403)
      expect(res.json).not.toHaveProperty('board')
      expect(res.json).not.toHaveProperty('sha')
    }

    expect(fileSha(github, 'boards/board-run.json')).toBe(before)
    expect(fileContent(github, 'boards/board-run.json')).toBe(beforeContent)
  })

  it('validates taskId and strict fields with 422', async () => {
    const before = fileSha(github, 'boards/board-run.json')
    expect((await clearScheduleMutate(cookies.eddie, 'task-missing')).status).toBe(422)
    expect((await clearScheduleMutate(cookies.eddie, 'BAD ID')).status).toBe(422)
    expect((await clearScheduleMutate(cookies.eddie, 'task-one', { extra: true })).status).toBe(422)
    expect(fileSha(github, 'boards/board-run.json')).toBe(before)
  })

  it('clears the timeblock for editors/owners, removes scheduled-only task from Today, and treats repeats as a no-op', async () => {
    const before = fileSha(github, 'boards/board-run.json')

    const cleared = await clearScheduleMutate(cookies.eddie, 'task-one')
    expect(cleared.status).toBe(200)
    const afterClearSha = String(cleared.json.sha)
    expect(afterClearSha).not.toBe(before)

    const taskAfter = (cleared.json.board as { tasks: Task[] }).tasks.find((task) => task.id === 'task-one')
    expect(taskAfter?.scheduledDate).toBeUndefined()
    expect(taskAfter?.scheduledStartMinute).toBeUndefined()
    expect(taskAfter?.scheduledDurationMinutes).toBeUndefined()

    const stored = JSON.parse(fileContent(github, 'boards/board-run.json')) as { tasks: Task[] }
    const storedTask = stored.tasks.find((task) => task.id === 'task-one')
    expect(storedTask?.scheduledDate).toBeUndefined()
    expect(storedTask?.scheduledStartMinute).toBeUndefined()
    expect(storedTask?.scheduledDurationMinutes).toBeUndefined()

    // Repeat clearSchedule does not consume a write.
    const repeat = await clearScheduleMutate(cookies.olive, 'task-one')
    expect(repeat.status).toBe(200)
    expect(String(repeat.json.sha)).toBe(afterClearSha)

    const today = await RequestCapture.from(
      await todayGET(apiRequest(`/today?day=${TODAY}&tzOffset=0`, { cookie: cookies.olive })),
    )
    expect((today.json.tasks as Array<{ id: string }>).some((task) => task.id === 'task-one')).toBe(false)
  })
})

describe('scheduleTaskInBoard', () => {
  const task = makeTask('task-a', 'board-a', 'col-todo')
  const board: BoardWithTasks = {
    id: 'board-a',
    title: 'Board A',
    ownerId: 'user-1',
    createdAt: NOW,
    updatedAt: NOW,
    updatedBy: 'user-1',
    shares: [],
    accent: 'terracotta',
    columns: [{ id: 'col-todo', title: 'Todo', isDone: false }],
    tasks: [task],
  }

  it('sets the block fields, stamps the actor, and ignores identical repeats', () => {
    const once = scheduleTaskInBoard(
      board,
      'task-a',
      { scheduledDate: TODAY, scheduledStartMinute: 480, scheduledDurationMinutes: 30 },
      'user-2',
      NOW,
    )
    expect(once.tasks[0]).toMatchObject({
      scheduledDate: TODAY,
      scheduledStartMinute: 480,
      scheduledDurationMinutes: 30,
      updatedBy: 'user-2',
    })
    expect(
      scheduleTaskInBoard(
        once,
        'task-a',
        { scheduledDate: TODAY, scheduledStartMinute: 480, scheduledDurationMinutes: 30 },
        'user-3',
        NOW,
      ),
    ).toBe(once)
    expect(() =>
      scheduleTaskInBoard(
        board,
        'task-missing',
        { scheduledDate: TODAY, scheduledStartMinute: 480, scheduledDurationMinutes: 30 },
        'user-2',
        NOW,
      ),
    ).toThrow()
    expect(() =>
      scheduleTaskInBoard(
        board,
        'task-a',
        { scheduledDate: TODAY, scheduledStartMinute: 1400, scheduledDurationMinutes: 120 },
        'user-2',
        NOW,
      ),
    ).toThrow()

    const cleared = clearScheduleInBoard(once, 'task-a', 'user-4', NOW)
    expect(cleared.tasks[0].scheduledDate).toBeUndefined()
    expect(cleared.tasks[0].scheduledStartMinute).toBeUndefined()
    expect(cleared.tasks[0].scheduledDurationMinutes).toBeUndefined()
    expect(cleared.tasks[0].updatedBy).toBe('user-4')
    expect(clearScheduleInBoard(cleared, 'task-a', 'user-5', NOW)).toBe(cleared)
    expect(() => clearScheduleInBoard(cleared, 'task-missing', 'user-5', NOW)).toThrow()
  })
})
