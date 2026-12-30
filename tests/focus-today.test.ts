import { beforeAll, describe, expect, it } from 'vitest'
import { POST as mutationsPOST } from '@/app/api/boards/[id]/mutations/route'
import { GET as todayGET } from '@/app/api/today/route'
import { logFocusSessionInBoard, toggleTodayFocusInBoard } from '@/lib/workspace/board-ops'
import { parseQuickCapture } from '@/lib/workspace/quick-capture'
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
const YESTERDAY = '2026-03-09'

function makeTask(id: string, boardId: string, columnId: string, overrides: Partial<Task> = {}) {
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
    createdAt: YESTERDAY + 'T09:00:00.000Z',
    updatedAt: YESTERDAY + 'T09:00:00.000Z',
    ...overrides,
  }
}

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
    id: 'board-team',
    title: 'Team Roadmap',
    ownerId: 'user-olive',
    accent: 'cobalt',
    shares: [
      { userId: 'user-ed', role: 'editor' },
      { userId: 'user-val', role: 'viewer' },
    ],
    tasks: [
      makeTask('task-overdue', 'board-team', 'board-team-todo', { title: 'Overdue task', dueDate: '2020-01-01', order: 0 }),
      makeTask('task-due-today', 'board-team', 'board-team-todo', { title: 'Due today task', dueDate: TODAY, order: 1 }),
      makeTask('task-starred', 'board-team', 'board-team-todo', { title: 'Starred task', isTodayFocus: true, order: 2 }),
      makeTask('task-done-today', 'board-team', 'board-team-done', {
        title: 'Done today task',
        completed: true,
        completedAt: TODAY + 'T10:30:00.000Z',
        updatedAt: TODAY + 'T10:30:00.000Z',
        timeSpentSeconds: 1500,
        pomodoroCount: 1,
        order: 0,
      }),
      makeTask('task-logged-today', 'board-team', 'board-team-todo', {
        title: 'Logged focus task',
        timeSpentSeconds: 600,
        pomodoroCount: 0,
        updatedAt: TODAY + 'T11:00:00.000Z',
        order: 3,
      }),
      makeTask('task-done-yesterday', 'board-team', 'board-team-done', {
        title: 'Done yesterday task',
        completed: true,
        completedAt: YESTERDAY + 'T15:00:00.000Z',
        updatedAt: YESTERDAY + 'T15:00:00.000Z',
        timeSpentSeconds: 900,
        pomodoroCount: 1,
        order: 1,
      }),
    ],
  })

  // Nobody but olive is shared on this board: its title must never leak.
  seedBoard(github, {
    id: 'board-secret',
    title: 'Secret Roadmap',
    ownerId: 'user-olive',
    tasks: [
      makeTask('task-secret', 'board-secret', 'board-secret-todo', {
        title: 'Secret starred task',
        isTodayFocus: true,
        dueDate: TODAY,
        createdBy: 'user-olive',
        updatedBy: 'user-olive',
      }),
    ],
  })

  // Dedicated board for write tests; not shared with the viewer or unassigned members.
  seedBoard(github, {
    id: 'board-mut',
    title: 'Mutation Lab',
    ownerId: 'user-olive',
    shares: [{ userId: 'user-ed', role: 'editor' }],
    tasks: [
      makeTask('task-log', 'board-mut', 'board-mut-todo', {
        title: 'Log target',
        timeSpentSeconds: 600,
        pomodoroCount: 0,
      }),
      makeTask('task-toggle', 'board-mut', 'board-mut-todo', { title: 'Toggle target', order: 1 }),
    ],
  })

  seedBoard(github, {
    id: 'board-ada',
    title: 'Ada Board',
    ownerId: 'user-ada',
    shares: [{ userId: 'user-uma', role: 'editor' }],
    tasks: [
      makeTask('task-ada', 'board-ada', 'board-ada-todo', {
        title: 'Ada due today',
        dueDate: TODAY,
        createdBy: 'user-ada',
        updatedBy: 'user-ada',
      }),
    ],
  })

  const credentials: Array<[string, string]> = [
    ['ada', 'ada-password-123'],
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

function todayGet(cookie: string | undefined, query = '') {
  return todayGET(apiRequest(`/today${query}`, { cookie }))
}

async function mutate(cookie: string | undefined, boardId: string, op: Record<string, unknown>) {
  const sha = fileSha(github, `boards/${boardId}.json`)
  return RequestCapture.from(
    await mutationsPOST(
      apiRequest(`/boards/${boardId}/mutations`, {
        method: 'POST',
        cookie,
        body: { expectedSha: sha, op },
      }),
      routeContext(boardId),
    ),
  )
}

describe('focus mutations (server-enforced)', () => {
  it('rejects unauthenticated, viewer and unassigned callers with 403/401 and writes nothing', async () => {
    const before = fileSha(github, 'boards/board-mut.json')
    const beforeContent = fileContent(github, 'boards/board-mut.json')

    expect((await mutate(undefined, 'board-mut', { type: 'logFocusSession', taskId: 'task-toggle', addedSeconds: 900, completedPomodoros: 1 })).status).toBe(401)

    for (const name of ['val', 'uma', 'ada']) {
      const log = await mutate(cookies[name], 'board-mut', {
        type: 'logFocusSession',
        taskId: 'task-toggle',
        addedSeconds: 900,
        completedPomodoros: 1,
      })
      expect(log.status, `${name} logFocusSession`).toBe(403)
      expect(log.text).not.toContain('Mutation Lab')

      const toggle = await mutate(cookies[name], 'board-mut', {
        type: 'toggleTodayFocus',
        taskId: 'task-toggle',
        isTodayFocus: false,
      })
      expect(toggle.status, `${name} toggleTodayFocus`).toBe(403)
      expect(toggle.json).not.toHaveProperty('board')
      expect(toggle.json).not.toHaveProperty('sha')
    }

    expect(fileSha(github, 'boards/board-mut.json')).toBe(before)
    expect(fileContent(github, 'boards/board-mut.json')).toBe(beforeContent)
  })

  it('increments focus totals instead of overwriting them and validates payload ranges', async () => {
    const first = await mutate(cookies.eddie, 'board-mut', {
      type: 'logFocusSession',
      taskId: 'task-log',
      addedSeconds: 300,
      completedPomodoros: 0,
    })
    expect(first.status).toBe(200)
    const afterFirst = (first.json.board as { tasks: Task[] }).tasks.find((task) => task.id === 'task-log')
    expect(afterFirst?.timeSpentSeconds).toBe(900)
    expect(afterFirst?.pomodoroCount).toBe(0)

    const second = await mutate(cookies.olive, 'board-mut', {
      type: 'logFocusSession',
      taskId: 'task-log',
      addedSeconds: 900,
      completedPomodoros: 1,
    })
    expect(second.status).toBe(200)
    const afterSecond = (second.json.board as { tasks: Task[] }).tasks.find((task) => task.id === 'task-log')
    expect(afterSecond?.timeSpentSeconds).toBe(1800)
    expect(afterSecond?.pomodoroCount).toBe(1)

    const stored = JSON.parse(fileContent(github, 'boards/board-mut.json')) as {
      tasks: Array<{ id: string; timeSpentSeconds?: number; pomodoroCount?: number }>
    }
    const storedTask = stored.tasks.find((task) => task.id === 'task-log')
    expect(storedTask?.timeSpentSeconds).toBe(1800)
    expect(storedTask?.pomodoroCount).toBe(1)

    for (const bad of [
      { addedSeconds: 0, completedPomodoros: 0 },
      { addedSeconds: 43_201, completedPomodoros: 0 },
      { addedSeconds: 60, completedPomodoros: 21 },
      { addedSeconds: 60.5, completedPomodoros: 0 },
    ]) {
      const res = await mutate(cookies.olive, 'board-mut', { type: 'logFocusSession', taskId: 'task-log', ...bad })
      expect(res.status, JSON.stringify(bad)).toBe(422)
    }

    const missing = await mutate(cookies.olive, 'board-mut', {
      type: 'logFocusSession',
      taskId: 'task-missing',
      addedSeconds: 60,
      completedPomodoros: 0,
    })
    expect(missing.status).toBe(422)
  })

  it('toggles the today star for editors and treats a repeated value as a no-op', async () => {
    const before = fileSha(github, 'boards/board-mut.json')
    const on = await mutate(cookies.eddie, 'board-mut', {
      type: 'toggleTodayFocus',
      taskId: 'task-toggle',
      isTodayFocus: true,
    })
    expect(on.status).toBe(200)
    const toggled = (on.json.board as { tasks: Task[] }).tasks.find((task) => task.id === 'task-toggle')
    expect(toggled?.isTodayFocus).toBe(true)
    const afterOn = String(on.json.sha)
    expect(afterOn).not.toBe(before)

    const repeat = await mutate(cookies.eddie, 'board-mut', {
      type: 'toggleTodayFocus',
      taskId: 'task-toggle',
      isTodayFocus: true,
    })
    expect(repeat.status).toBe(200)
    expect(String(repeat.json.sha)).toBe(afterOn)

    const off = await mutate(cookies.olive, 'board-mut', {
      type: 'toggleTodayFocus',
      taskId: 'task-toggle',
      isTodayFocus: false,
    })
    expect(off.status).toBe(200)
    expect((off.json.board as { tasks: Task[] }).tasks.find((task) => task.id === 'task-toggle')?.isTodayFocus).toBe(false)
  })

  it('sets completedAt when a task completes and clears it when uncompleted', async () => {
    const boardSnapshot = fileSha(github, 'boards/board-mut.json')

    const completed = await mutate(cookies.olive, 'board-mut', {
      type: 'task.setCompleted',
      taskId: 'task-toggle',
      completed: true,
    })
    expect(completed.status).toBe(200)
    const done = (completed.json.board as { tasks: Task[] }).tasks.find((task) => task.id === 'task-toggle')
    expect(done?.completed).toBe(true)
    expect(done?.completedAt).toBeTruthy()
    expect(Number.isNaN(Date.parse(done?.completedAt ?? ''))).toBe(false)

    const uncompleted = await mutate(cookies.olive, 'board-mut', {
      type: 'task.setCompleted',
      taskId: 'task-toggle',
      completed: false,
    })
    expect(uncompleted.status).toBe(200)
    const open = (uncompleted.json.board as { tasks: Task[] }).tasks.find((task) => task.id === 'task-toggle')
    expect(open?.completed).toBe(false)
    expect(open?.completedAt).toBeUndefined()
    const stored = JSON.parse(fileContent(github, 'boards/board-mut.json')) as { tasks: Array<Record<string, unknown>> }
    expect(stored.tasks.find((task) => task.id === 'task-toggle')).not.toHaveProperty('completedAt')
    expect(boardSnapshot).not.toBe(String(uncompleted.json.sha))
  })
})

describe('GET /api/today aggregation and RBAC filtering', () => {
  it('requires a session and never leaks unassigned boards', async () => {
    expect((await todayGet(undefined)).status).toBe(401)

    const uma = await RequestCapture.from(await todayGet(cookies.uma, '?day=2026-03-10&tzOffset=0'))
    expect(uma.status).toBe(200)
    expect(uma.json.boards).toEqual([{ id: 'board-ada', name: 'Ada Board', accent: 'terracotta', mode: 'individual', role: 'editor', sha: expect.any(String), editable: true }])
    expect(uma.text).not.toContain('Secret Roadmap')
    expect(uma.text).not.toContain('Team Roadmap')

    const ada = await RequestCapture.from(await todayGet(cookies.ada, '?day=2026-03-10&tzOffset=0'))
    expect(ada.status).toBe(200)
    expect((ada.json.boards as Array<{ id: string }>).map((board) => board.id)).toEqual(['board-ada'])
    // Admin status alone does not grant visibility into unshared boards.
    expect(ada.text).not.toContain('Secret Roadmap')
    expect(ada.text).not.toContain('Team Roadmap')
    // Nobody sees a board that is not shared with them or owned by them.
    const unauth = await RequestCapture.from(await todayGet(cookies.uma, '?day=2026-03-10&tzOffset=0'))
    expect(unauth.text).not.toContain('Secret Roadmap')
  })

  it('returns overdue, starred, due-today, completed-today and focus totals for accessible boards', async () => {
    const val = await RequestCapture.from(await todayGet(cookies.val, '?day=2026-03-10&tzOffset=0'))
    expect(val.status).toBe(200)
    expect(val.headers.get('cache-control')).toBe('no-store')

    const boards = val.json.boards as Array<{ id: string; name: string; accent: string; role: string; editable: boolean; sha: string }>
    expect(boards).toHaveLength(1)
    expect(boards[0]).toMatchObject({
      id: 'board-team',
      name: 'Team Roadmap',
      accent: 'cobalt',
      role: 'viewer',
      editable: false,
      sha: fileSha(github, 'boards/board-team.json'),
    })

    // Non-owner shared onto someone else's Individual board gets zero tasks/focus in personal Today,
    // while searchable keeps open tasks (labeled read-only) for Cmd+K global search.
    const valTasks = val.json.tasks as Array<{ id: string }>
    expect(valTasks).toEqual([])
    expect(val.json.attachable).toEqual([])
    expect(val.json.completedToday).toEqual([])
    expect((val.json.focus as { seconds: number; pomodoros: number }).seconds).toBe(0)

    const searchable = val.json.searchable as Array<{ id: string; editable: boolean; boardRole: string }>
    expect(searchable.map((task) => task.id)).toEqual(
      expect.arrayContaining(['task-overdue', 'task-due-today', 'task-starred', 'task-logged-today']),
    )
    expect(searchable.some((task) => task.id === 'task-done-today')).toBe(false)
    expect(searchable.every((task) => task.editable === false && task.boardRole === 'viewer')).toBe(true)

    // Board owner (olive) gets all overdue, starred, due-today, completed-today and focus totals for her Individual boards.
    const olive = await RequestCapture.from(await todayGet(cookies.olive, '?day=2026-03-10&tzOffset=0'))
    const oliveBoardIds = (olive.json.boards as Array<{ id: string }>).map((board) => board.id)
    expect(oliveBoardIds).toEqual(expect.arrayContaining(['board-team', 'board-secret']))
    expect(oliveBoardIds).not.toContain('board-ada')
    expect(olive.text).not.toContain('Ada due today')
    const oliveTasks = olive.json.tasks as Array<{ id: string; editable: boolean; boardRole: string }>
    const oliveIds = oliveTasks.map((task) => task.id)
    expect(oliveIds).toEqual(expect.arrayContaining(['task-overdue', 'task-due-today', 'task-starred']))
    expect(oliveIds).not.toContain('task-done-today')
    expect(oliveIds).not.toContain('task-done-yesterday')
    expect(oliveTasks.find((task) => task.id === 'task-secret')).toMatchObject({ editable: true, boardRole: 'owner' })

    const oliveCompleted = olive.json.completedToday as Array<{ id: string; boardTitle: string }>
    expect(oliveCompleted.map((task) => task.id)).toEqual(['task-done-today'])
    expect(oliveCompleted[0].boardTitle).toBe('Team Roadmap')

    const oliveFocus = olive.json.focus as {
      seconds: number
      pomodoros: number
      entries: Array<{ taskId: string; seconds: number; boardTitle: string }>
    }
    expect(oliveFocus.seconds).toBe(2100)
    expect(oliveFocus.pomodoros).toBe(1)
    expect(oliveFocus.entries.map((entry) => entry.taskId)).toEqual(
      expect.arrayContaining(['task-done-today', 'task-logged-today']),
    )
    expect(oliveFocus.entries.some((entry) => entry.taskId === 'task-done-yesterday')).toBe(false)
  })

  it('computes the day window from day + tzOffset and validates the query', async () => {
    seedBoard(github, {
      id: 'board-clock',
      title: 'Clock Board',
      ownerId: 'user-olive',
      tasks: [
        makeTask('task-edge', 'board-clock', 'board-clock-done', {
          title: 'Edge completion',
          completed: true,
          // 02:00 UTC on Mar 10 is 21:00 on Mar 9 in UTC-5 (offset +300).
          completedAt: '2026-03-10T02:00:00.000Z',
          updatedAt: '2026-03-10T02:00:00.000Z',
          timeSpentSeconds: 1200,
          pomodoroCount: 2,
        }),
      ],
    })

    const utcDay = await RequestCapture.from(await todayGet(cookies.olive, '?day=2026-03-10&tzOffset=0'))
    expect((utcDay.json.completedToday as Array<{ id: string }>).some((task) => task.id === 'task-edge')).toBe(true)

    const priorUtcDay = await RequestCapture.from(await todayGet(cookies.olive, '?day=2026-03-09&tzOffset=0'))
    expect((priorUtcDay.json.completedToday as Array<{ id: string }>).some((task) => task.id === 'task-edge')).toBe(false)

    // Same UTC instant belongs to Mar 9 locally in UTC-5.
    const localPrior = await RequestCapture.from(await todayGet(cookies.olive, '?day=2026-03-09&tzOffset=300'))
    expect((localPrior.json.completedToday as Array<{ id: string }>).some((task) => task.id === 'task-edge')).toBe(true)

    const localSame = await RequestCapture.from(await todayGet(cookies.olive, '?day=2026-03-10&tzOffset=300'))
    expect((localSame.json.completedToday as Array<{ id: string }>).some((task) => task.id === 'task-edge')).toBe(false)

    expect((await todayGet(cookies.olive, '?day=2026-13-40')).status).toBe(422)
    expect((await todayGet(cookies.olive, '?tzOffset=9999')).status).toBe(422)
    expect((await todayGet(cookies.olive, '?tzOffset=abc')).status).toBe(422)
  })
})

describe('board-ops focus helpers', () => {
  const task: Task = {
    id: 'task-a',
    boardId: 'board-a',
    columnId: 'col-todo',
    title: 'A',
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
  }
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

  it('accumulates focus time and pomodoros and leaves empty logs as a no-op', () => {
    const once = logFocusSessionInBoard(board, 'task-a', { addedSeconds: 180, completedPomodoros: 0 }, 'user-2', NOW)
    expect(once.tasks[0]).toMatchObject({ timeSpentSeconds: 180, pomodoroCount: 0 })
    const twice = logFocusSessionInBoard(once, 'task-a', { addedSeconds: 1500, completedPomodoros: 1 }, 'user-2', NOW)
    expect(twice.tasks[0]).toMatchObject({ timeSpentSeconds: 1680, pomodoroCount: 1 })
    expect(logFocusSessionInBoard(twice, 'task-a', { addedSeconds: 0, completedPomodoros: 0 }, 'user-2', NOW)).toBe(twice)
    expect(() => logFocusSessionInBoard(board, 'task-missing', { addedSeconds: 1, completedPomodoros: 0 }, 'user-2', NOW)).toThrow()
  })

  it('toggles isTodayFocus and ignores repeated values', () => {
    const on = toggleTodayFocusInBoard(board, 'task-a', true, 'user-2', NOW)
    expect(on.tasks[0].isTodayFocus).toBe(true)
    expect(toggleTodayFocusInBoard(on, 'task-a', true, 'user-2', NOW)).toBe(on)
    const off = toggleTodayFocusInBoard(on, 'task-a', false, 'user-2', NOW)
    expect(off.tasks[0].isTodayFocus).toBe(false)
  })
})

describe('natural-language quick capture', () => {
  const now = new Date(2026, 2, 10, 9, 0, 0) // local Mar 10 2026

  it('parses priority, due and tag tokens and strips them from the title', () => {
    const parsed = parseQuickCapture('Fix pooling !high @tomorrow #infra', now)
    expect(parsed.title).toBe('Fix pooling')
    expect(parsed.priority).toBe('high')
    expect(parsed.dueDate).toBe('2026-03-11')
    expect(parsed.tags).toEqual(['infra'])
    expect(parsed.tokens.map((token) => token.kind)).toEqual(['priority', 'due', 'tag'])
    expect(parsed.tokens.map((token) => token.raw)).toEqual(['!high', '@tomorrow', '#infra'])
  })

  it('is case-insensitive, supports !med / !low / @today and dedupes tags', () => {
    const parsed = parseQuickCapture('Ship release !MED @TODAY #Ops #ops #ops', now)
    expect(parsed.title).toBe('Ship release')
    expect(parsed.priority).toBe('medium')
    expect(parsed.dueDate).toBe('2026-03-10')
    expect(parsed.tags).toEqual(['ops'])
    expect(parseQuickCapture('Low priority cleanup !low', now)).toMatchObject({ title: 'Low priority cleanup', priority: 'low' })
  })

  it('leaves unknown tokens in the title and returns an empty title when only tokens are typed', () => {
    expect(parseQuickCapture('Review !urgent # issue', now)).toMatchObject({
      title: 'Review !urgent # issue',
      priority: null,
      dueDate: null,
      tags: [],
      tokens: [],
    })
    const only = parseQuickCapture('!high @today #ops', now)
    expect(only.title).toBe('')
    expect(only.tokens).toHaveLength(3)
    expect(parseQuickCapture('  Fixed   double   spaces  ', now).title).toBe('Fixed double spaces')
  })
})
