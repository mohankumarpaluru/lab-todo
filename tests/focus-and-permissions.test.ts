import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { findInProgressMoveTarget, isFocusAllowedForTask } from '@/lib/workspace/focus-helpers'
import { permissionsFor, ROLE_META } from '@/lib/workspace/permissions'
import type { Column } from '@/lib/workspace/types'

function read(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8')
}

const DEFAULT_COLS: Column[] = [
  { id: 'c-backlog', title: 'Backlog', isDone: false },
  { id: 'c-todo', title: 'Todo', isDone: false },
  { id: 'c-prog', title: 'In Progress', isDone: false },
  { id: 'c-done', title: 'Done', isDone: true },
]

describe('Change 1: Focus Option C helpers & guards', () => {
  it('allows Focus only on open (non-completed) tasks', () => {
    expect(isFocusAllowedForTask({ completed: false })).toBe(true)
    expect(isFocusAllowedForTask({ completed: true })).toBe(false)
    expect(isFocusAllowedForTask(null)).toBe(false)
    expect(isFocusAllowedForTask(undefined)).toBe(false)
  })

  it('targets a single unambiguous "In Progress" or "Doing" column', () => {
    expect(findInProgressMoveTarget(DEFAULT_COLS, 'c-backlog')?.id).toBe('c-prog')
    expect(findInProgressMoveTarget(DEFAULT_COLS, 'c-todo')?.id).toBe('c-prog')

    const doingCols: Column[] = [
      { id: 'c1', title: 'Backlog', isDone: false },
      { id: 'c2', title: '  doing  ', isDone: false },
      { id: 'c3', title: 'Shipped', isDone: true },
    ]
    expect(findInProgressMoveTarget(doingCols, 'c1')?.id).toBe('c2')
  })

  it('returns null when zero or multiple columns match', () => {
    const noneCols: Column[] = [
      { id: 'c1', title: 'Backlog', isDone: false },
      { id: 'c2', title: 'Active Work', isDone: false },
      { id: 'c3', title: 'Done', isDone: true },
    ]
    expect(findInProgressMoveTarget(noneCols, 'c1')).toBeNull()

    const dupCols: Column[] = [
      { id: 'c1', title: 'Backlog', isDone: false },
      { id: 'c2', title: 'In Progress', isDone: false },
      { id: 'c3', title: 'Doing', isDone: false },
      { id: 'c4', title: 'Done', isDone: true },
    ]
    expect(findInProgressMoveTarget(dupCols, 'c1')).toBeNull()
  })

  it('returns null when task is already in target, done, or in review/blocked/waiting', () => {
    const extendedCols: Column[] = [
      ...DEFAULT_COLS,
      { id: 'c-review', title: 'PR Review', isDone: false },
      { id: 'c-blocked', title: 'Blocked', isDone: false },
      { id: 'c-waiting', title: 'Waiting on API', isDone: false },
    ]
    expect(findInProgressMoveTarget(extendedCols, 'c-prog')).toBeNull()
    expect(findInProgressMoveTarget(extendedCols, 'c-done')).toBeNull()
    expect(findInProgressMoveTarget(extendedCols, 'c-review')).toBeNull()
    expect(findInProgressMoveTarget(extendedCols, 'c-blocked')).toBeNull()
    expect(findInProgressMoveTarget(extendedCols, 'c-waiting')).toBeNull()
  })

  it('guards all 8 Focus entry points against completed tasks and never auto-moves', () => {
    const taskCard = read('components/workspace/task-card.tsx')
    const mobileCard = read('components/workspace/mobile-kanban-accordion.tsx')
    const listView = read('components/workspace/list-view.tsx')
    const taskPanel = read('components/workspace/task-panel.tsx')
    const todayView = read('components/workspace/today-view.tsx')
    const dayRunway = read('components/workspace/day-runway.tsx')
    const commandPalette = read('components/workspace/command-palette.tsx')
    const workspaceApp = read('components/workspace/workspace-app.tsx')
    const focusProvider = read('components/workspace/focus/focus-provider.tsx')
    const focusStage = read('components/workspace/focus/focus-stage.tsx')

    expect(taskCard).toContain('{!completed ? (')
    expect(mobileCard).toContain('{!completed ? (')
    expect(listView).toContain('if (task.completed) return')
    expect((listView.match(/\{!task\.completed \? \(/g) ?? []).length).toBeGreaterThanOrEqual(2)
    expect(taskPanel).toContain('{!task.completed ? (')
    expect(todayView).toContain('if (task.completed) return')
    expect(todayView).toContain('{!task.completed ? (')
    expect(dayRunway).toContain('!task.completed &&')
    expect(commandPalette).toContain('if (task.completed) return')
    expect(commandPalette).toContain("k === 'f' && !previewTask.completed")
    expect(commandPalette).toContain('{!previewTask.completed ? (')
    expect(workspaceApp).toContain('if (targetTask && !targetTask.completed)')

    // Focus provider never calls moveTask automatically
    expect(focusProvider).not.toContain('moveTask')

    // Tunnel Vision offers one-tap move only when editable and target exists
    expect(focusStage).toContain('data-focus-move-in-progress="true"')
    expect(focusStage).toContain('editable && !attachedTask?.completed')
    expect(focusStage).toContain('findInProgressMoveTarget')
  })
})

describe('Change 2: canManageColumns permissions & UI wiring', () => {
  it('grants canManageColumns to owners and editors, keeps canManageBoard owner-only', () => {
    const owner = permissionsFor({ role: 'user' }, 'owner')
    const editor = permissionsFor({ role: 'user' }, 'editor')
    const viewer = permissionsFor({ role: 'user' }, 'viewer')
    const none = permissionsFor({ role: 'user' }, null)

    expect(owner.canManageColumns).toBe(true)
    expect(owner.canManageBoard).toBe(true)

    expect(editor.canManageColumns).toBe(true)
    expect(editor.canManageBoard).toBe(false)

    expect(viewer.canManageColumns).toBe(false)
    expect(viewer.canManageBoard).toBe(false)

    expect(none.canManageColumns).toBe(false)
    expect(none.canManageBoard).toBe(false)

    expect(ROLE_META.editor.summary).toMatch(/column/i)
  })

  it('wires column controls to canManageColumns while board settings remain owner-only', () => {
    const boardView = read('components/workspace/board-view.tsx')
    const kanbanBoard = read('components/workspace/kanban-board.tsx')
    const kanbanColumn = read('components/workspace/kanban-column.tsx')
    const mobileAccordion = read('components/workspace/mobile-kanban-accordion.tsx')

    expect(boardView).toContain('canManageColumns={canManageColumns}')
    expect(boardView).toContain('{canManage ? (')
    expect(boardView).toContain('open={renameOpen && canManage}')
    expect(boardView).toContain('open={deleteOpen && canManage}')

    expect(kanbanBoard).not.toContain('canManageBoard')
    expect(kanbanColumn).not.toContain('canManageBoard')
    expect(mobileAccordion).not.toContain('canManageBoard')

    expect(kanbanBoard).toContain('{canManageColumns ? (')
    expect(kanbanColumn).toContain('{canManageColumns ? (')
    expect(mobileAccordion).toContain('{canManageColumns ? (')
  })
})

describe('Change 3: plain failed-move message', () => {
  it('uses "Couldn\'t move the task" with preferFallback on HTTP move errors', () => {
    const provider = read('components/workspace/workspace-provider.tsx')
    expect(provider).toContain(`"Couldn't move the task",`)
    expect(provider).toMatch(/moveTask[\s\S]{0,420}true,\s*\n\s*\)/)
    expect(provider).toContain('preferFallback && !networkFailure')
  })
})
