import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GET as getBoardRoute, PATCH as patchBoardRoute } from '@/app/api/boards/[id]/route'
import { POST as mutationsRoute } from '@/app/api/boards/[id]/mutations/route'
import { GET as usersRoute } from '@/app/api/users/route'
import { didMutationLand } from '@/lib/workspace/api-repository'
import { memberCountForBoard, resolveAuthorDisplay, shouldShowAssigneePicker } from '@/lib/workspace/members'
import {
  HIDDEN_ADMIN_ASSIGNEE_MESSAGE,
  applyBoardMutation,
  createBoardForUser,
  exportBoardForUser,
  getBoardForUser,
  getTodayForUser,
  listBoardsForUser,
  updateBoardForUser,
} from '@/src/lib/boards'
import { boardFileSchema, boardIndexEntrySchema, updateBoardBodySchema } from '@/src/lib/schemas'
import { setFileTransportForTests } from '@/src/lib/store'
import { loadUsersFile, readBoardFile, updateUsersFile } from '@/src/lib/store/files'
import { LocalFileTransport } from '@/src/lib/store/local-transport'
import { createUser, ensureBootstrapAdmin } from '@/src/lib/users'
import { apiRequest, loginWithPassword, resetServerState, routeContext, seedBoard, seedUsers } from './helpers/api'

let tmpDir = ''

async function seedIsolatedUsers() {
  await ensureBootstrapAdmin({ username: 'owner-admin', password: 'owner-password-123' })
  const initial = await loadUsersFile()
  const owner = initial.users[0]
  const coAdminPub = await createUser(owner, {
    username: 'co-admin',
    displayName: 'Cora Admin',
    role: 'admin',
    temporaryPassword: 'coadmin-password-123',
  })
  const ed1Pub = await createUser(owner, {
    username: 'editor-one',
    displayName: 'Elena One',
    role: 'user',
    temporaryPassword: 'editor1-password-123',
  })
  const ed2Pub = await createUser(owner, {
    username: 'editor-two',
    displayName: 'Evan Two',
    role: 'user',
    temporaryPassword: 'editor2-password-123',
  })
  const viewerPub = await createUser(owner, {
    username: 'viewer-one',
    displayName: 'Victor Viewer',
    role: 'user',
    temporaryPassword: 'viewer1-password-123',
  })
  const formerPub = await createUser(owner, {
    username: 'former-one',
    displayName: 'Fiona Former',
    role: 'user',
    temporaryPassword: 'former1-password-123',
  })
  const loaded = await loadUsersFile()
  const find = (id: string) => loaded.users.find((u) => u.id === id)!
  return {
    owner: find(owner.id),
    coAdmin: find(coAdminPub.id),
    editor1: find(ed1Pub.id),
    editor2: find(ed2Pub.id),
    viewer: find(viewerPub.id),
    former: find(formerPub.id),
  }
}

describe('hideAdminsFromMembers invariant & redaction', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-todo-hide-admins-'))
    setFileTransportForTests(new LocalFileTransport(tmpDir))
  })

  afterEach(() => {
    setFileTransportForTests(null)
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('validates optional hideAdminsFromMembers on strict schemas and updateBoardBodySchema', () => {
    const parsedPatch = updateBoardBodySchema.parse({ expectedSha: 'abc', hideAdminsFromMembers: true })
    expect(parsedPatch.hideAdminsFromMembers).toBe(true)

    const now = '2026-12-30T10:00:00.000Z'
    expect(
      boardIndexEntrySchema.parse({
        id: 'board-1',
        title: 'Test',
        ownerId: 'user-1',
        accent: 'terracotta',
        mode: 'team',
        hideAdminsFromMembers: true,
        createdAt: now,
        updatedAt: now,
        updatedBy: 'user-1',
        shares: [],
      }).hideAdminsFromMembers,
    ).toBe(true)

    expect(
      boardFileSchema.parse({
        schemaVersion: 1,
        id: 'board-1',
        title: 'Test',
        ownerId: 'user-1',
        createdAt: now,
        updatedAt: now,
        updatedBy: 'user-1',
        accent: 'terracotta',
        hideAdminsFromMembers: true,
        shares: [],
        columns: [{ id: 'col-1', title: 'Todo', isDone: false }],
        tasks: [],
      }).hideAdminsFromMembers,
    ).toBe(true)
  })

  it('clears ALL admin assignments (open + completed) on enable, rejects assigning admins, and follows auto-assign rules', async () => {
    const { owner, coAdmin, editor1, editor2, viewer, former } = await seedIsolatedUsers()

    const created = await createBoardForUser(owner, { title: 'Hidden Team Ops', mode: 'team' })
    const colTodo = created.board.columns[0].id
    const shared = await updateBoardForUser(owner, created.board.id, {
      expectedSha: created.sha,
      shares: [
        { userId: coAdmin.id, role: 'editor' },
        { userId: editor1.id, role: 'editor' },
        { userId: editor2.id, role: 'editor' },
        { userId: viewer.id, role: 'viewer' },
        { userId: former.id, role: 'editor' },
      ],
    })

    // Seed tasks assigned to owner (open), coAdmin (completed), editor1 (open), and former (open)
    const tOwner = await applyBoardMutation(owner, created.board.id, {
      expectedSha: shared.sha,
      op: { type: 'task.create', columnId: colTodo, title: 'Owner open task', assigneeId: owner.id },
    })
    const tCoAdmin = await applyBoardMutation(owner, created.board.id, {
      expectedSha: tOwner.sha,
      op: { type: 'task.create', columnId: colTodo, title: 'Co-admin done task', assigneeId: coAdmin.id },
    })
    const tCoAdminDone = await applyBoardMutation(owner, created.board.id, {
      expectedSha: tCoAdmin.sha,
      op: { type: 'task.setCompleted', taskId: tCoAdmin.task!.id, completed: true },
    })
    const tEd1 = await applyBoardMutation(former, created.board.id, {
      expectedSha: tCoAdminDone.sha,
      op: { type: 'task.create', columnId: colTodo, title: 'Former authored task', assigneeId: editor1.id },
    })

    // Pre-save dashboard count reports both open + completed admin-assigned tasks for admins only.
    const adminListBefore = await listBoardsForUser(owner)
    expect(adminListBefore.boards[0].adminAssignedTaskCount).toBe(2)

    // Enable hideAdminsFromMembers and remove former member in one transition.
    const hidden = await updateBoardForUser(owner, created.board.id, {
      expectedSha: tEd1.sha,
      hideAdminsFromMembers: true,
      shares: [
        { userId: coAdmin.id, role: 'editor' },
        { userId: editor1.id, role: 'editor' },
        { userId: editor2.id, role: 'editor' },
        { userId: viewer.id, role: 'viewer' },
      ],
    })

    expect(hidden.board.hideAdminsFromMembers).toBe(true)
    expect(hidden.board.tasks.find((t) => t.id === tOwner.task!.id)?.assigneeId).toBeNull()
    expect(hidden.board.tasks.find((t) => t.id === tCoAdmin.task!.id)?.assigneeId).toBeNull()
    expect(hidden.board.tasks.find((t) => t.id === tEd1.task!.id)?.assigneeId).toBe(editor1.id)

    // Admins see hidden: true and assignable: false on admin entries.
    expect(hidden.board.members?.find((m) => m.id === owner.id)).toMatchObject({ hidden: true, assignable: false })
    expect(hidden.board.members?.find((m) => m.id === coAdmin.id)).toMatchObject({ hidden: true, assignable: false })

    // Neither admin nor editor can assign any admin (422).
    await expect(
      applyBoardMutation(owner, created.board.id, {
        expectedSha: hidden.sha,
        op: { type: 'task.create', columnId: colTodo, title: 'Bad self assign', assigneeId: owner.id },
      }),
    ).rejects.toMatchObject({ status: 422, message: HIDDEN_ADMIN_ASSIGNEE_MESSAGE })

    await expect(
      applyBoardMutation(editor1, created.board.id, {
        expectedSha: hidden.sha,
        op: { type: 'task.update', taskId: tEd1.task!.id, patch: { assigneeId: coAdmin.id } },
      }),
    ).rejects.toMatchObject({ status: 422, message: HIDDEN_ADMIN_ASSIGNEE_MESSAGE })

    // Team board with 2 active non-admin editors: omitted assigneeId -> null (Unassigned).
    const tTwoEds = await applyBoardMutation(owner, created.board.id, {
      expectedSha: hidden.sha,
      op: { type: 'task.create', columnId: colTodo, title: 'Admin created task' },
    })
    expect(tTwoEds.task!.assigneeId).toBeNull()
    expect(tTwoEds.board.canAssignTasks).toBe(true)
    expect(tTwoEds.board.defaultAssigneeId).toBeNull()

    // Reduce to 1 active non-admin editor -> auto-assigns sole editor when omitted, allows explicit null.
    const oneEd = await updateBoardForUser(owner, created.board.id, {
      expectedSha: tTwoEds.sha,
      shares: [
        { userId: coAdmin.id, role: 'editor' },
        { userId: editor1.id, role: 'editor' },
      ],
    })
    expect(oneEd.board.canAssignTasks).toBe(true)
    expect(oneEd.board.defaultAssigneeId).toBe(editor1.id)

    const autoAssigned = await applyBoardMutation(owner, created.board.id, {
      expectedSha: oneEd.sha,
      op: { type: 'task.create', columnId: colTodo, title: 'Auto to sole editor' },
    })
    expect(autoAssigned.task!.assigneeId).toBe(editor1.id)

    const explicitUnassigned = await applyBoardMutation(owner, created.board.id, {
      expectedSha: autoAssigned.sha,
      op: { type: 'task.create', columnId: colTodo, title: 'Explicit unassigned', assigneeId: null },
    })
    expect(explicitUnassigned.task!.assigneeId).toBeNull()

    // Reduce to 0 active non-admin editors -> canAssignTasks false, omitted -> null.
    const zeroEds = await updateBoardForUser(owner, created.board.id, {
      expectedSha: explicitUnassigned.sha,
      shares: [
        { userId: coAdmin.id, role: 'editor' },
        { userId: viewer.id, role: 'viewer' },
      ],
    })
    expect(zeroEds.board.canAssignTasks).toBe(false)
    expect(shouldShowAssigneePicker(zeroEds.board)).toBe(false)

    // Individual -> Team while hidden never backfills board.ownerId.
    const indBoard = await createBoardForUser(owner, { title: 'Hidden Solo Ind', mode: 'individual' })
    const indShared = await updateBoardForUser(owner, indBoard.board.id, {
      expectedSha: indBoard.sha,
      hideAdminsFromMembers: true,
      shares: [{ userId: editor1.id, role: 'editor' }],
    })
    const indTask = await applyBoardMutation(owner, indBoard.board.id, {
      expectedSha: indShared.sha,
      op: { type: 'task.create', columnId: indBoard.board.columns[0].id, title: 'Ind hidden task' },
    })
    expect(indTask.task!.assigneeId).toBeNull()

    const switchedTeam = await updateBoardForUser(owner, indBoard.board.id, {
      expectedSha: indTask.sha,
      mode: 'team',
    })
    expect(switchedTeam.board.tasks[0].assigneeId).toBeNull()

    // Single non-admin on hidden-admin Individual board sees memberCount 1 (no Members pill).
    const edIndView = await getBoardForUser(editor1, indBoard.board.id)
    expect(memberCountForBoard(edIndView.board)).toBe(1)
    expect(edIndView.board.members).toHaveLength(1)
  })

  it('redacts hidden admins completely across all responses, exports, and Today; keeps knownAuthors and Cmd+K', async () => {
    const { owner, coAdmin, editor1, editor2, viewer, former } = await seedIsolatedUsers()
    const created = await createBoardForUser(owner, { title: 'Redacted Board', mode: 'team' })
    const colTodo = created.board.columns[0].id

    const configured = await updateBoardForUser(owner, created.board.id, {
      expectedSha: created.sha,
      hideAdminsFromMembers: true,
      shares: [
        { userId: coAdmin.id, role: 'editor' },
        { userId: editor1.id, role: 'editor' },
        { userId: editor2.id, role: 'editor' },
        { userId: viewer.id, role: 'viewer' },
        { userId: former.id, role: 'editor' },
      ],
    })

    const ownerTask = await applyBoardMutation(owner, created.board.id, {
      expectedSha: configured.sha,
      op: { type: 'task.create', columnId: colTodo, title: 'Created by hidden owner', assigneeId: editor1.id },
    })
    const formerTask = await applyBoardMutation(former, created.board.id, {
      expectedSha: ownerTask.sha,
      op: { type: 'task.create', columnId: colTodo, title: 'Created by non-hidden former', assigneeId: editor2.id },
    })
    const coAdminEdit = await applyBoardMutation(coAdmin, created.board.id, {
      expectedSha: formerTask.sha,
      op: { type: 'task.update', taskId: ownerTask.task!.id, patch: { title: 'Updated task copy' } },
    })
    const removedFormer = await updateBoardForUser(owner, created.board.id, {
      expectedSha: coAdminEdit.sha,
      shares: [
        { userId: coAdmin.id, role: 'editor' },
        { userId: editor1.id, role: 'editor' },
        { userId: editor2.id, role: 'editor' },
        { userId: viewer.id, role: 'viewer' },
      ],
    })

    // Promote editor2 temporarily in a separate assertion later — first assert zero admin leaks!
    const forbiddenNeedles = [
      owner.id,
      owner.username,
      owner.displayName,
      coAdmin.id,
      coAdmin.username,
      coAdmin.displayName,
      'hideAdminsFromMembers',
      'adminAssignedTaskCount',
    ]
    const assertNoAdminLeak = (payload: unknown, label: string) => {
      const text = typeof payload === 'string' ? payload : JSON.stringify(payload)
      for (const needle of forbiddenNeedles) {
        expect(text, `${label} leaked ${needle}`).not.toContain(needle)
      }
    }

    // 1. GET /boards
    const listRes = await listBoardsForUser(editor1)
    assertNoAdminLeak(listRes, 'listBoardsForUser')
    expect(memberCountForBoard(listRes.boards[0])).toBe(3)

    // 2. GET /boards/[id]
    const boardRes = await getBoardForUser(viewer, created.board.id)
    assertNoAdminLeak(boardRes, 'getBoardForUser')
    expect(boardRes.board.ownerId).toBe('')
    expect(boardRes.board.updatedBy).toBe('')
    // Non-hidden former author still resolves via knownAuthors without /api/users.
    expect(resolveAuthorDisplay(former.id, boardRes.board, [])).toEqual({
      displayName: former.displayName,
      username: former.username,
    })
    // Redacted author returns null (timestamp-only footer).
    expect(resolveAuthorDisplay('', boardRes.board, [])).toBeNull()

    // 3. POST /mutations return payload + returned task
    const mutRes = await applyBoardMutation(editor1, created.board.id, {
      expectedSha: removedFormer.sha,
      op: { type: 'task.update', taskId: formerTask.task!.id, patch: { priority: 'high' } },
    })
    assertNoAdminLeak(mutRes, 'applyBoardMutation')

    // 4. 409 conflict payload
    await expect(
      applyBoardMutation(editor1, created.board.id, {
        expectedSha: 'stale-sha',
        op: { type: 'task.update', taskId: formerTask.task!.id, patch: { priority: 'low' } },
      }),
    ).rejects.toSatisfy((err: { status: number; details?: unknown }) => {
      expect(err.status).toBe(409)
      assertNoAdminLeak(err.details, '409 conflict')
      return true
    })

    // 5. GET /today for non-admin vs hidden admin
    const editorToday = await getTodayForUser(editor1, { day: '2026-12-30', tzOffset: 0 })
    assertNoAdminLeak(editorToday, 'editorToday')
    expect(editorToday.boards.some((b) => b.id === created.board.id)).toBe(true)

    const ownerToday = await getTodayForUser(owner, { day: '2026-12-30', tzOffset: 0 })
    expect(ownerToday.boards.some((b) => b.id === created.board.id)).toBe(false)
    expect(ownerToday.tasks.some((t) => t.boardId === created.board.id)).toBe(false)
    expect(ownerToday.attachable.some((t) => t.boardId === created.board.id)).toBe(false)
    expect(ownerToday.searchable?.some((t) => t.boardId === created.board.id)).toBe(true)

    // 6. Exports (JSON & Markdown) — last updated by non-hidden editor1 keeps editor1 attribution;
    //    when last updated by a hidden admin, footer omits `by ...` completely.
    const jsonExport = await exportBoardForUser(viewer, created.board.id, 'json')
    const mdExport = await exportBoardForUser(viewer, created.board.id, 'markdown')
    assertNoAdminLeak(jsonExport.content, 'jsonExport')
    assertNoAdminLeak(mdExport.content, 'mdExport')
    expect(mdExport.content).not.toContain('Owner:')
    expect(mdExport.content).toContain(`by ${editor1.displayName} (@${editor1.username})`)

    const adminTouch = await applyBoardMutation(owner, created.board.id, {
      expectedSha: mutRes.sha,
      op: { type: 'task.update', taskId: formerTask.task!.id, patch: { priority: 'medium' } },
    })
    expect(adminTouch.sha).not.toBe(mutRes.sha)
    const mdExportAfterAdmin = await exportBoardForUser(viewer, created.board.id, 'markdown')
    assertNoAdminLeak(mdExportAfterAdmin.content, 'mdExportAfterAdmin')
    expect(mdExportAfterAdmin.content).not.toContain('Owner:')
    expect(mdExportAfterAdmin.content.split('---').pop()).not.toContain(' by ')

    // Defense-in-depth: if an assigned user is later promoted to admin, projectTaskForViewer masks assigneeId to null.
    await updateUsersFile((users) => {
      const target = users.find((u) => u.id === editor2.id)!
      target.role = 'admin'
      return { users, result: undefined }
    })
    const refreshedUsers = (await loadUsersFile()).users
    const promotedBoard = await getBoardForUser(editor1, created.board.id)
    const formerTaskAfterPromotion = promotedBoard.board.tasks.find((t) => t.id === formerTask.task!.id)
    expect(formerTaskAfterPromotion?.assigneeId).toBeNull()
    expect(JSON.stringify(promotedBoard)).not.toContain(refreshedUsers.find((u) => u.id === editor2.id)!.displayName)
  })

  it('reconciles didMutationLand for PATCH hideAdminsFromMembers and hidden task.create', async () => {
    const { owner, editor1 } = await seedIsolatedUsers()
    const created = await createBoardForUser(owner, { title: 'Reconcile Board', mode: 'team' })
    const hidden = await updateBoardForUser(owner, created.board.id, {
      expectedSha: created.sha,
      hideAdminsFromMembers: true,
      shares: [{ userId: editor1.id, role: 'editor' }],
    })

    expect(
      didMutationLand({
        previousBoard: created.board,
        previousSha: created.sha,
        latestBoard: hidden.board,
        latestSha: hidden.sha,
        patchBody: { hideAdminsFromMembers: true },
      }).landed,
    ).toBe(true)

    expect(
      didMutationLand({
        previousBoard: created.board,
        previousSha: created.sha,
        latestBoard: hidden.board,
        latestSha: hidden.sha,
        patchBody: { hideAdminsFromMembers: false },
      }).landed,
    ).toBe(false)

    const editorView = await getBoardForUser(editor1, created.board.id)
    const taskRes = await applyBoardMutation(editor1, created.board.id, {
      expectedSha: editorView.sha,
      op: { type: 'task.create', columnId: editorView.board.columns[0].id, title: 'Sole editor create' },
    })
    expect(
      didMutationLand({
        previousBoard: editorView.board,
        previousSha: editorView.sha,
        latestBoard: taskRes.board,
        latestSha: taskRes.sha,
        op: { type: 'task.create', columnId: editorView.board.columns[0].id, title: 'Sole editor create' },
      }).landed,
    ).toBe(true)
  })

  it('enforces admin-only GET /api/users, owner-only PATCH hideAdminsFromMembers, and isolates ETags by role', async () => {
    const github = resetServerState()
    await seedUsers(github, [
      { id: 'user-ada', username: 'ada', password: 'ada-password-123', role: 'admin' },
      { id: 'user-ed', username: 'eddie', password: 'editor-password-123', role: 'user' },
      { id: 'user-val', username: 'val', password: 'viewer-password-123', role: 'user' },
    ])
    seedBoard(github, {
      id: 'board-hide',
      title: 'Hide Test',
      ownerId: 'user-ada',
      shares: [
        { userId: 'user-ed', role: 'editor' },
        { userId: 'user-val', role: 'viewer' },
      ],
    })
    const adaCookie = (await loginWithPassword('ada', 'ada-password-123')).cookie
    const edCookie = (await loginWithPassword('eddie', 'editor-password-123')).cookie

    expect((await usersRoute(apiRequest('/users', { cookie: adaCookie }))).status).toBe(200)
    expect((await usersRoute(apiRequest('/users', { cookie: edCookie }))).status).toBe(403)

    const initialSha = (await readBoardFile('board-hide'))!.sha
    const edPatch = await patchBoardRoute(
      apiRequest('/boards/board-hide', {
        method: 'PATCH',
        cookie: edCookie,
        body: { expectedSha: initialSha, hideAdminsFromMembers: true },
      }),
      routeContext('board-hide'),
    )
    expect(edPatch.status).toBe(403)

    const adaPatch = await patchBoardRoute(
      apiRequest('/boards/board-hide', {
        method: 'PATCH',
        cookie: adaCookie,
        body: { expectedSha: initialSha, hideAdminsFromMembers: true },
      }),
      routeContext('board-hide'),
    )
    expect(adaPatch.status).toBe(200)

    const adaGet = await getBoardRoute(apiRequest('/boards/board-hide', { cookie: adaCookie }), routeContext('board-hide'))
    const edGet = await getBoardRoute(apiRequest('/boards/board-hide', { cookie: edCookie }), routeContext('board-hide'))
    const adaEtag = adaGet.headers.get('etag')!
    const edEtag = edGet.headers.get('etag')!
    expect(adaEtag).toContain(':admin:')
    expect(edEtag).toContain(':member:')
    expect(adaEtag).not.toBe(edEtag)

    // Cross-role If-None-Match never returns 304.
    const crossEtag = await getBoardRoute(
      apiRequest('/boards/board-hide', { cookie: edCookie, headers: { 'if-none-match': adaEtag } }),
      routeContext('board-hide'),
    )
    expect(crossEtag.status).toBe(200)
    expect(await crossEtag.text()).not.toContain('ada')

    // Non-admin mutation with owner's id rejected with 422.
    const edBody = await edGet.json()
    const badMut = await mutationsRoute(
      apiRequest('/boards/board-hide/mutations', {
        method: 'POST',
        cookie: edCookie,
        body: {
          expectedSha: edBody.sha,
          op: { type: 'task.create', columnId: edBody.board.columns[0].id, title: 'Leak attempt', assigneeId: 'user-ada' },
        },
      }),
      routeContext('board-hide'),
    )
    expect(badMut.status).toBe(422)
    expect((await badMut.json()).error).toBe(HIDDEN_ADMIN_ASSIGNEE_MESSAGE)
  })
})
