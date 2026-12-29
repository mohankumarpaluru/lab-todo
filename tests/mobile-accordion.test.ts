import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildMoveSheetHistoryState,
  computeMoveTarget,
  defaultCollapsedForColumn,
  isActiveMoveSheetState,
  isColumnCollapsed,
  readCollapsedMap,
  writeCollapsedMap,
} from '@/lib/workspace/mobile-accordion'
import type { Task } from '@/lib/workspace/types'

function makeTask(id: string, columnId: string, order: number): Task {
  return {
    id,
    boardId: 'board-1',
    columnId,
    title: id,
    description: '',
    priority: 'medium',
    tags: [],
    dueDate: null,
    completed: false,
    previousColumnId: null,
    order,
    createdBy: 'u1',
    updatedBy: 'u1',
    createdAt: `2026-12-29T00:00:0${order}.000Z`,
    updatedAt: `2026-12-29T00:00:0${order}.000Z`,
  }
}

describe('mobile Kanban accordion helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('defaults collapse strictly from column.isDone, never from column title', () => {
    expect(defaultCollapsedForColumn({ isDone: true })).toBe(true)
    expect(defaultCollapsedForColumn({ isDone: false })).toBe(false)

    // Custom non-"Done" done column starts collapsed
    expect(isColumnCollapsed({ id: 'shipped', isDone: true }, {})).toBe(true)
    // Column literally named "Done" with isDone: false starts expanded
    expect(isColumnCollapsed({ id: 'not-done', isDone: false }, {})).toBe(false)

    // Persisted overrides win over defaults
    expect(isColumnCollapsed({ id: 'shipped', isDone: true }, { shipped: false })).toBe(false)
    expect(isColumnCollapsed({ id: 'backlog', isDone: false }, { backlog: true })).toBe(true)
  })

  it('persists per-board collapsed maps safely and tolerates storage errors/corruption', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v)
        },
      },
    })

    writeCollapsedMap('b1', { c1: true, c2: false })
    expect(readCollapsedMap('b1')).toEqual({ c1: true, c2: false })
    expect(readCollapsedMap('b2')).toEqual({})

    store.set('lab-todo:mobile-cols:b1', '{"c1":true,"bad":"nope"}')
    expect(readCollapsedMap('b1')).toEqual({ c1: true })

    store.set('lab-todo:mobile-cols:b1', '{broken')
    expect(readCollapsedMap('b1')).toEqual({})

    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => {
          throw new Error('SecurityError')
        },
        setItem: () => {
          throw new Error('QuotaExceededError')
        },
      },
    })
    expect(() => writeCollapsedMap('b1', { c1: true })).not.toThrow()
    expect(readCollapsedMap('b1')).toEqual({})
  })

  it('computes move/reorder targets against full column order and rejects no-ops', () => {
    const tasks = [makeTask('t1', 'c1', 0), makeTask('t2', 'c1', 1), makeTask('t3', 'c1', 2), makeTask('t4', 'c2', 0)]

    expect(computeMoveTarget(tasks, 't1', { type: 'top' })).toBeNull()
    expect(computeMoveTarget(tasks, 't1', { type: 'up' })).toBeNull()
    expect(computeMoveTarget(tasks, 't3', { type: 'down' })).toBeNull()
    expect(computeMoveTarget(tasks, 't1', { type: 'column', columnId: 'c1' })).toBeNull()

    expect(computeMoveTarget(tasks, 't3', { type: 'top' })).toEqual({ columnId: 'c1', index: 0 })
    expect(computeMoveTarget(tasks, 't3', { type: 'up' })).toEqual({ columnId: 'c1', index: 1 })
    expect(computeMoveTarget(tasks, 't1', { type: 'down' })).toEqual({ columnId: 'c1', index: 1 })
    expect(computeMoveTarget(tasks, 't2', { type: 'column', columnId: 'c2' })).toEqual({ columnId: 'c2', index: 1 })
  })

  it('preserves existing history.state fields when marking the Move sheet', () => {
    const next = buildMoveSheetHistoryState({ __NA: true, tree: ['root'] }, 'tok-1')
    expect(next).toEqual({ __NA: true, tree: ['root'], labTodoMoveSheet: 'tok-1' })
    expect(isActiveMoveSheetState(next, 'tok-1')).toBe(true)
    expect(isActiveMoveSheetState(next, 'tok-2')).toBe(false)
    expect(isActiveMoveSheetState(null, 'tok-1')).toBe(false)
  })

  it('uses CSS-only layout switching, zero @dnd-kit in mobile UI, separate quick-add state, and guarded desktop keys', () => {
    const board = fs.readFileSync(path.join(process.cwd(), 'components/workspace/kanban-board.tsx'), 'utf8')
    const accordion = fs.readFileSync(
      path.join(process.cwd(), 'components/workspace/mobile-kanban-accordion.tsx'),
      'utf8',
    )
    const sheet = fs.readFileSync(path.join(process.cwd(), 'components/workspace/mobile-move-sheet.tsx'), 'utf8')

    // CSS-only split (no useIsDesktop hook) and no mobile pill strip
    expect(board).not.toContain('useIsDesktop')
    expect(board).not.toContain('role="tablist"')
    expect(board).toContain('md:hidden')
    expect(board).toContain('hidden min-h-0 flex-1 flex-col md:flex')
    expect(board).toContain('desktopAddingColumnId')
    expect(board).toContain('mobileAddingColumnId')
    expect(board).toContain("window.matchMedia('(min-width: 768px)').matches")

    // Zero @dnd-kit imports in mobile accordion / move sheet
    expect(accordion).not.toContain('@dnd-kit')
    expect(sheet).not.toContain('@dnd-kit')

    // Required ARIA, z-index, E-Ink no-blur, and safe-area clearance
    expect(accordion).toContain('pb-[calc(7rem+env(safe-area-inset-bottom))]')
    expect(accordion).toContain('eink-opaque')
    expect(accordion).toContain('<article')
    expect(sheet).toContain('z-[80]')
    expect(sheet).toContain('role="dialog"')
    expect(sheet).toContain('aria-modal="true"')
    expect(sheet).toContain('aria-labelledby={titleId}')
    expect(sheet).toContain('eink-opaque')
  })
})
