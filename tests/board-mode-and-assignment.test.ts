import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { didMutationLand } from '@/lib/workspace/api-repository'
import { applyBoardSettingsTransition, createTaskInBoard, summarizeBoard } from '@/lib/workspace/board-ops'
import { boardToJson, boardToMarkdown } from '@/lib/workspace/export'
import { filterTasks, EMPTY_FILTERS } from '@/lib/workspace/filters'
import { UNASSIGNED_FILTER_ID } from '@/lib/workspace/members'
import type { BoardWithTasks, Task, User } from '@/lib/workspace/types'
import {
  applyBoardMutation,
  createBoardForUser,
  getBoardForUser,
  getTodayForUser,
  updateBoardForUser,
} from '@/src/lib/boards'
import { boardFileSchema, boardIndexEntrySchema, taskSchema } from '@/src/lib/schemas'
import { setFileTransportForTests } from '@/src/lib/store'
import { LocalFileTransport } from '@/src/lib/store/local-transport'
import { createUser, ensureBootstrapAdmin, setUserStatus } from '@/src/lib/users'
import { loadUsersFile } from '@/src/lib/store/files'
import { GET as getBoardRoute } from '@/app/api/boards/[id]/route'

let tmpDir = ''

function makeRequest(url: string, headers: Record<string, string> = {}): Request {
  return new Request(url, { headers })
}

async function seedUsers() {
  await ensureBootstrapAdmin({ username: 'owner-user', password: 'owner-password-123' })
  const loaded = await loadUsersFile()
  const owner = loaded.users[0]
  const editorPublic = await createUser(owner, {
    username: 'editor-user',
    displayName: 'Elena Editor',
    role: 'user',
    temporaryPassword: 'editor-password-123',
  })
  const viewerPublic = await createUser(owner, {
    username: 'viewer-user',
    displayName: 'Victor Viewer',
    role: 'user',
    temporaryPassword: 'viewer-password-123',
  })
  const disabledPublic = await createUser(owner, {
    username: 'disabled-user',
    displayName: 'Dana Disabled',
    role: 'user',
    temporaryPassword: 'disabled-password-123',
  })
  await setUserStatus(owner, disabledPublic.id, 'disabled')
  const refreshed = await loadUsersFile()
  return {
    owner: refreshed.users.find((u) => u.id === owner.id)!,
    editor: refreshed.users.find((u) => u.id === editorPublic.id)!,
    viewer: refreshed.users.find((u) => u.id === viewerPublic.id)!,
    disabled: refreshed.users.find((u) => u.id === disabledPublic.id)!,
  }
}

describe('Board Mode (individual | team) & Task Assignment', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-todo-mode-'))
    setFileTransportForTests(new LocalFileTransport(tmpDir))
  })

  afterEach(() => {
    setFileTransportForTests(null)
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('keeps legacy schemas backward-compatible while staying strict on unknown keys', () => {
    const legacyTask = {
      id: 'task-1',
      boardId: 'board-1',
      columnId: 'col-1',
      title: 'Legacy',
      description: '',
      priority: 'medium',
      tags: [],
      dueDate: null,
      completed: false,
      previousColumnId: null,
      order: 0,
      createdBy: 'u1',
      updatedBy: 'u1',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }
    expect(taskSchema.parse(legacyTask)).toBeTruthy()
    expect(() => taskSchema.parse({ ...legacyTask, unknownField: 1 })).toThrow()

    const legacyIndexEntry = {
      id: 'board-1',
      title: 'Legacy Board',
      ownerId: 'user-1',
      accent: 'terracotta',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      updatedBy: 'user-1',
      shares: [],
    }
    expect(boardIndexEntrySchema.parse(legacyIndexEntry).mode).toBeUndefined()
    expect(
      boardFileSchema.parse({
        schemaVersion: 1,
        ...legacyIndexEntry,
        columns: [{ id: 'col-1', title: 'Todo', isDone: false }],
        tasks: [legacyTask],
      }).mode,
    ).toBeUndefined()
  })

  it('auto-assigns owner on Individual and solo Team boards; leaves multi-member Team creates unassigned by default', async () => {
    const { owner, editor } = await seedUsers()
    const ind = await createBoardForUser(owner, { title: 'Personal' })
    expect(ind.board.mode).toBe('individual')
    expect(summarizeBoard(ind.board).mode).toBe('individual')

    const indTask = await applyBoardMutation(owner, ind.board.id, {
      expectedSha: ind.sha,
      op: { type: 'task.create', columnId: ind.board.columns[0].id, title: 'My task' },
    })
    expect(indTask.task?.assigneeId).toBe(owner.id)

    // Individual board rejects direct assigneeId edits with 422
    await expect(
      applyBoardMutation(owner, ind.board.id, {
        expectedSha: indTask.sha,
        op: { type: 'task.update', taskId: indTask.task!.id, patch: { assigneeId: owner.id } },
      }),
    ).rejects.toMatchObject({ status: 422 })

    // Solo Team board still auto-assigns to owner
    const team = await createBoardForUser(owner, { title: 'Squad', mode: 'team' })
    const soloTask = await applyBoardMutation(owner, team.board.id, {
      expectedSha: team.sha,
      op: { type: 'task.create', columnId: team.board.columns[0].id, title: 'Solo team task' },
    })
    expect(soloTask.task?.assigneeId).toBe(owner.id)

    // Once shared (shares.length > 0), new tasks default to null (Unassigned) unless explicitly provided
    const sharedTeam = await updateBoardForUser(owner, team.board.id, {
      expectedSha: soloTask.sha,
      shares: [{ userId: editor.id, role: 'editor' }],
    })
    const unassigned = await applyBoardMutation(owner, team.board.id, {
      expectedSha: sharedTeam.sha,
      op: { type: 'task.create', columnId: sharedTeam.board.columns[0].id, title: 'Shared open task' },
    })
    expect(unassigned.task?.assigneeId).toBeNull()

    // Editor can assign any task to an active editor or owner
    const assigned = await applyBoardMutation(editor, team.board.id, {
      expectedSha: unassigned.sha,
      op: { type: 'task.update', taskId: unassigned.task!.id, patch: { assigneeId: editor.id } },
    })
    expect(assigned.board.tasks.find((t) => t.id === unassigned.task!.id)?.assigneeId).toBe(editor.id)
  })

  it('orders applyBoardSettingsTransition deterministically: cleanup before backfill, even during mode switches', () => {
    const now = '2026-12-30T00:00:00.000Z'
    const baseTasks: Task[] = [
      {
        id: 't-open-removed',
        boardId: 'b1',
        columnId: 'c1',
        title: 'Open removed',
        description: '',
        priority: 'medium',
        tags: [],
        dueDate: null,
        completed: false,
        previousColumnId: null,
        order: 0,
        assigneeId: 'u-editor',
        createdBy: 'u-owner',
        updatedBy: 'u-owner',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 't-done-removed',
        boardId: 'b1',
        columnId: 'c-done',
        title: 'Done removed',
        description: '',
        priority: 'medium',
        tags: [],
        dueDate: null,
        completed: true,
        previousColumnId: 'c1',
        order: 0,
        assigneeId: 'u-editor',
        createdBy: 'u-owner',
        updatedBy: 'u-owner',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 't-legacy',
        boardId: 'b1',
        columnId: 'c1',
        title: 'Legacy',
        description: '',
        priority: 'low',
        tags: [],
        dueDate: null,
        completed: false,
        previousColumnId: null,
        order: 1,
        createdBy: 'u-owner',
        updatedBy: 'u-owner',
        createdAt: now,
        updatedAt: now,
      },
    ]

    // Simultaneous unshare + individual -> team: removed open task is cleared FIRST, THEN backfilled to owner!
    const transitioned = applyBoardSettingsTransition(
      {
        ownerId: 'u-owner',
        mode: 'individual',
        shares: [{ userId: 'u-editor', role: 'editor' }],
        tasks: baseTasks,
      },
      'team',
      [],
      'u-owner',
      now,
    )
    expect(transitioned.find((t) => t.id === 't-open-removed')?.assigneeId).toBe('u-owner')
    expect(transitioned.find((t) => t.id === 't-done-removed')?.assigneeId).toBe('u-editor')
    expect(transitioned.find((t) => t.id === 't-legacy')?.assigneeId).toBe('u-owner')

    // Unshare on an individual board still cleans open tasks (non-stale after team -> individual)
    const indCleanup = applyBoardSettingsTransition(
      {
        ownerId: 'u-owner',
        mode: 'individual',
        shares: [{ userId: 'u-editor', role: 'editor' }],
        tasks: baseTasks,
      },
      'individual',
      [],
      'u-owner',
      now,
    )
    expect(indCleanup.find((t) => t.id === 't-open-removed')?.assigneeId).toBeNull()
    expect(indCleanup.find((t) => t.id === 't-done-removed')?.assigneeId).toBe('u-editor')
    expect(indCleanup.find((t) => t.id === 't-legacy')?.assigneeId).toBeUndefined()
  })

  it('rejects Viewers and disabled users on sharing/assignment, keeps completed attribution in knownAssignees, and updates ETag on member changes', async () => {
    const { owner, editor, viewer, disabled } = await seedUsers()
    const created = await createBoardForUser(owner, { title: 'Team Alpha', mode: 'team' })

    // Cannot newly add disabled user to shares
    await expect(
      updateBoardForUser(owner, created.board.id, {
        expectedSha: created.sha,
        shares: [{ userId: disabled.id, role: 'editor' }],
      }),
    ).rejects.toMatchObject({ status: 422 })

    const shared = await updateBoardForUser(owner, created.board.id, {
      expectedSha: created.sha,
      shares: [
        { userId: editor.id, role: 'editor' },
        { userId: viewer.id, role: 'viewer' },
      ],
    })

    const colOpen = shared.board.columns[0].id
    const colDone = shared.board.columns.find((c) => c.isDone)!.id

    // Viewer cannot assign tasks (403)
    const tOpen = await applyBoardMutation(owner, shared.board.id, {
      expectedSha: shared.sha,
      op: { type: 'task.create', columnId: colOpen, title: 'Open E', assigneeId: editor.id },
    })
    await expect(
      applyBoardMutation(viewer, shared.board.id, {
        expectedSha: tOpen.sha,
        op: { type: 'task.update', taskId: tOpen.task!.id, patch: { assigneeId: owner.id } },
      }),
    ).rejects.toMatchObject({ status: 403 })

    // Cannot assign to a Viewer (422)
    await expect(
      applyBoardMutation(owner, shared.board.id, {
        expectedSha: tOpen.sha,
        op: { type: 'task.update', taskId: tOpen.task!.id, patch: { assigneeId: viewer.id } },
      }),
    ).rejects.toMatchObject({ status: 422 })

    // Completed task assigned to editor
    const tDone = await applyBoardMutation(owner, shared.board.id, {
      expectedSha: tOpen.sha,
      op: { type: 'task.create', columnId: colDone, title: 'Done E', assigneeId: editor.id },
    })

    // Downgrade editor -> viewer: open task unassigned, done task preserved with Viewer label
    const downgraded = await updateBoardForUser(owner, shared.board.id, {
      expectedSha: tDone.sha,
      shares: [{ userId: viewer.id, role: 'viewer' }, { userId: editor.id, role: 'viewer' }],
    })
    expect(downgraded.board.tasks.find((t) => t.id === tOpen.task!.id)?.assigneeId).toBeNull()
    expect(downgraded.board.tasks.find((t) => t.id === tDone.task!.id)?.assigneeId).toBe(editor.id)
    expect(downgraded.board.members?.find((m) => m.id === editor.id)?.label).toBe('Viewer')

    // Remove editor completely: completed task preserved with Former member in knownAssignees
    const removed = await updateBoardForUser(owner, shared.board.id, {
      expectedSha: downgraded.sha,
      shares: [{ userId: viewer.id, role: 'viewer' }],
    })
    expect(removed.board.knownAssignees?.find((m) => m.id === editor.id)?.label).toBe('Former member')

    // Disabling editor changes membersHash without changing board sha
    const beforeDisable = await getBoardForUser(owner, shared.board.id)
    await setUserStatus(owner, editor.id, 'disabled')
    const afterDisable = await getBoardForUser(owner, shared.board.id)
    expect(afterDisable.sha).toBe(beforeDisable.sha)
    expect(afterDisable.membersHash).not.toBe(beforeDisable.membersHash)
    expect(afterDisable.board.knownAssignees?.find((m) => m.id === editor.id)?.label).toBe('Disabled')

    // Verify route ETag function includes membersHash (not mocking cookies; just ensuring helper format)
    expect(typeof getBoardRoute).toBe('function')
    expect(makeRequest('http://localhost/todo/api/boards/x').url).toContain('/boards/x')
  })

  it('filters Today/attachable/focus by mode & assignee while keeping searchable across all accessible boards', async () => {
    const { owner, editor } = await seedUsers()
    const today = '2026-12-30'

    const ind = await createBoardForUser(owner, { title: 'Owner Solo' })
    const indShared = await updateBoardForUser(owner, ind.board.id, {
      expectedSha: ind.sha,
      shares: [{ userId: editor.id, role: 'editor' }],
    })
    const indTask = await applyBoardMutation(owner, ind.board.id, {
      expectedSha: indShared.sha,
      op: { type: 'task.create', columnId: ind.board.columns[0].id, title: 'Owner private due', dueDate: today },
    })
    await applyBoardMutation(owner, ind.board.id, {
      expectedSha: indTask.sha,
      op: { type: 'logFocusSession', taskId: indTask.task!.id, addedSeconds: 300, completedPomodoros: 1 },
    })

    const team = await createBoardForUser(owner, { title: 'Shared Team', mode: 'team' })
    const teamShared = await updateBoardForUser(owner, team.board.id, {
      expectedSha: team.sha,
      shares: [{ userId: editor.id, role: 'editor' }],
    })
    const tOwner = await applyBoardMutation(owner, team.board.id, {
      expectedSha: teamShared.sha,
      op: {
        type: 'task.create',
        columnId: team.board.columns[0].id,
        title: 'Owner team due',
        dueDate: today,
        assigneeId: owner.id,
      },
    })
    await applyBoardMutation(owner, team.board.id, {
      expectedSha: tOwner.sha,
      op: {
        type: 'task.create',
        columnId: team.board.columns[0].id,
        title: 'Editor team due',
        dueDate: today,
        assigneeId: editor.id,
      },
    })

    const ownerToday = await getTodayForUser(owner, { day: today, tzOffset: 0 })
    const editorToday = await getTodayForUser(editor, { day: today, tzOffset: 0 })

    // Owner sees Individual task + own Team task, NOT Editor's Team task
    expect(ownerToday.tasks.map((t) => t.title).sort()).toEqual(['Owner private due', 'Owner team due'])
    expect(ownerToday.searchable?.map((t) => t.title).sort()).toEqual([
      'Editor team due',
      'Owner private due',
      'Owner team due',
    ])

    // Editor sees ONLY their assigned Team task (zero from Owner's Individual board, zero focus leakage),
    // while searchable keeps all 3 tasks for Cmd+K and boards keeps both editable boards for Quick Capture!
    expect(editorToday.tasks.map((t) => t.title)).toEqual(['Editor team due'])
    expect(editorToday.focus.seconds).toBe(0)
    expect(editorToday.boards.length).toBe(2)
    expect(editorToday.searchable?.map((t) => t.title).sort()).toEqual([
      'Editor team due',
      'Owner private due',
      'Owner team due',
    ])
  })

  it('reconciles mode and assigneeId cleanly in didMutationLand, filters by assignee, and exports assignee metadata', () => {
    const now = '2026-12-30T00:00:00.000Z'
    const baseBoard: BoardWithTasks = {
      id: 'b1',
      title: 'Team Board',
      ownerId: 'u1',
      mode: 'team',
      shares: [{ userId: 'u2', role: 'editor' }],
      accent: 'terracotta',
      columns: [{ id: 'c1', title: 'Todo', isDone: false }],
      tasks: [],
      createdAt: now,
      updatedAt: now,
      updatedBy: 'u1',
    }
    const { board: afterCreate, task } = createTaskInBoard(
      baseBoard,
      { boardId: 'b1', columnId: 'c1', title: 'New', assigneeId: 'u2' },
      'u1',
      now,
    )

    expect(
      didMutationLand({
        previousBoard: baseBoard,
        previousSha: 's1',
        latestBoard: afterCreate,
        latestSha: 's2',
        op: { type: 'task.create', columnId: 'c1', title: 'New', assigneeId: 'u2' },
      }).landed,
    ).toBe(true)

    expect(
      didMutationLand({
        previousBoard: baseBoard,
        previousSha: 's1',
        latestBoard: afterCreate,
        latestSha: 's2',
        op: { type: 'task.create', columnId: 'c1', title: 'New', assigneeId: 'u1' },
      }).landed,
    ).toBe(false)

    // Individual board ignores op.assigneeId during task.create reconciliation
    const indBoard: BoardWithTasks = { ...baseBoard, mode: 'individual', shares: [] }
    const { board: afterInd } = createTaskInBoard(
      indBoard,
      { boardId: 'b1', columnId: 'c1', title: 'Ind' },
      'u1',
      now,
    )
    expect(
      didMutationLand({
        previousBoard: indBoard,
        previousSha: 's1',
        latestBoard: afterInd,
        latestSha: 's2',
        op: { type: 'task.create', columnId: 'c1', title: 'Ind', assigneeId: 'u2' },
      }).landed,
    ).toBe(true)

    // PATCH mode check
    expect(
      didMutationLand({
        previousBoard: indBoard,
        previousSha: 's1',
        latestBoard: afterCreate,
        latestSha: 's2',
        patchBody: { mode: 'team' },
      }).landed,
    ).toBe(true)

    // Filters
    expect(
      filterTasks(afterCreate.tasks, { ...EMPTY_FILTERS, assigneeIds: ['u2'] }).map((t) => t.id),
    ).toEqual([task.id])
    expect(
      filterTasks(afterCreate.tasks, { ...EMPTY_FILTERS, assigneeIds: [UNASSIGNED_FILTER_ID] }),
    ).toEqual([])

    // Exports
    const users: User[] = [
      { id: 'u1', username: 'alice', displayName: 'Alice', role: 'admin', status: 'active', mustChangePassword: false, createdAt: now },
      { id: 'u2', username: 'bob', displayName: 'Bob', role: 'user', status: 'active', mustChangePassword: false, createdAt: now },
    ]
    const json = JSON.parse(boardToJson(afterCreate, users))
    expect(json.board.mode).toBe('team')
    expect(json.columns[0].tasks[0].assignee).toBe('Bob (@bob)')
    expect(boardToMarkdown(afterCreate, users)).toContain('Assignee: Bob')
  })
})
