import { describe, expect, it } from 'vitest'
import { parseCommandQuery } from '@/lib/workspace/command-query'
import {
  buildFocusRhythm14Days,
  formatShutdownReceiptMarkdown,
  getTomorrowIso,
  sanitizeRhythmHistory,
} from '@/lib/workspace/focus-rhythm'
import { getKanbanNeighborTaskId, getListNeighborTaskId } from '@/lib/workspace/kanban-nav'
import { parseQuickCapture } from '@/lib/workspace/quick-capture'
import { getRepository, resetRepository } from '@/lib/workspace/repository-instance'
import { layoutOverlappingBlocks } from '@/lib/workspace/schedule'
import { computeSnoozeDate, cyclePriority, parseScratchpadLines, removeLineAtIndex } from '@/lib/workspace/triage'
import { getTagToneClass, hashTagToneIndex } from '@/lib/workspace/visual-tokens'
import type { Column, Task } from '@/lib/workspace/types'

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
    createdAt: '2026-03-10T00:00:00.000Z',
    updatedAt: '2026-03-10T00:00:00.000Z',
  }
}

describe('parseCommandQuery', () => {
  it('parses direct timer syntax with optional labels and clamps range', () => {
    expect(parseCommandQuery('25m fix pooling')).toEqual({ kind: 'timer', minutes: 25, label: 'fix pooling' })
    expect(parseCommandQuery('50m')).toEqual({ kind: 'timer', minutes: 50, label: 'Focused session' })
    expect(parseCommandQuery('999 min marathon')).toEqual({ kind: 'timer', minutes: 180, label: 'marathon' })
    expect(parseCommandQuery('0m reset')).toEqual({ kind: 'timer', minutes: 1, label: 'reset' })
  })

  it('parses theme and ritual commands', () => {
    expect(parseCommandQuery('> theme eink')).toEqual({ kind: 'theme', material: 'eink', raw: '> theme eink' })
    expect(parseCommandQuery('> theme paper')).toEqual({ kind: 'theme', material: 'paper', raw: '> theme paper' })
    expect(parseCommandQuery('> obsidian')).toEqual({ kind: 'theme', material: 'obsidian', raw: '> obsidian' })
    expect(parseCommandQuery('> triage')).toEqual({ kind: 'ritual', ritual: 'triage', raw: '> triage' })
    expect(parseCommandQuery('> wrap')).toEqual({ kind: 'ritual', ritual: 'wrap', raw: '> wrap' })
    expect(parseCommandQuery('> today')).toEqual({ kind: 'ritual', ritual: 'today', raw: '> today' })
    expect(parseCommandQuery('> boards')).toEqual({ kind: 'ritual', ritual: 'boards', raw: '> boards' })
    expect(parseCommandQuery('> focus')).toEqual({ kind: 'ritual', ritual: 'focus', raw: '> focus' })
    expect(parseCommandQuery('> shortcuts')).toEqual({ kind: 'ritual', ritual: 'shortcuts', raw: '> shortcuts' })
  })

  it('falls back to plain search for ordinary queries', () => {
    expect(parseCommandQuery('   ')).toEqual({ kind: 'search', text: '' })
    expect(parseCommandQuery('postgres timeout')).toEqual({ kind: 'search', text: 'postgres timeout' })
  })
})

describe('focus-rhythm helpers', () => {
  it('returns 14 empty baseline days when no sessions exist (zero fake seed data)', () => {
    const days = buildFocusRhythm14Days({}, { day: '2026-03-10', focusSeconds: 0, tasksCompleted: 0 })
    expect(days).toHaveLength(14)
    expect(days[0].dateIso).toBe('2026-02-25')
    expect(days[13].dateIso).toBe('2026-03-10')
    expect(days.every((day) => day.intensity === 0 && day.focusSeconds === 0 && day.tasksCompleted === 0)).toBe(true)
  })

  it('merges local history with live today totals using max so double-counting is avoided', () => {
    const history = sanitizeRhythmHistory({
      '2026-03-09': { focusSeconds: 3600, tasksCompleted: 2, pomodoros: 2 },
      '2026-03-10': { focusSeconds: 900, tasksCompleted: 1, pomodoros: 1 },
      invalid: { focusSeconds: 999 },
    })
    const days = buildFocusRhythm14Days(history, { day: '2026-03-10', focusSeconds: 1800, tasksCompleted: 1 })
    expect(days[12].focusSeconds).toBe(3600)
    expect(days[12].intensity).toBeGreaterThanOrEqual(2)
    expect(days[13].focusSeconds).toBe(1800)
    expect(days[13].tasksCompleted).toBe(1)
  })

  it('computes tomorrow ISO and formats shutdown receipt markdown', () => {
    expect(getTomorrowIso(new Date(2026, 2, 31, 22, 0))).toBe('2026-04-01')
    const md = formatShutdownReceiptMarkdown({
      dateIso: '2026-03-10',
      closedAtTime: '18:30',
      receiptCode: 'EOD-1830-42',
      completedTasks: [{ title: 'Ship parser', boardTitle: 'Core', timeSpentSeconds: 1500 }],
      totalFocusSeconds: 1500,
      completedPomodoros: 1,
      tomorrowIntent: 'Review PR #42',
    })
    expect(md).toContain('EOD-1830-42')
    expect(md).toContain('- [x] Ship parser (25m) — _Core_')
    expect(md).toContain('Review PR #42')
  })
})

describe('kanban-nav helpers', () => {
  const columns: Column[] = [
    { id: 'c1', title: 'Backlog', isDone: false },
    { id: 'c2', title: 'Empty', isDone: false },
    { id: 'c3', title: 'Done', isDone: true },
  ]
  const tasks: Task[] = [makeTask('a1', 'c1', 0), makeTask('a2', 'c1', 1), makeTask('d1', 'c3', 0)]

  it('moves vertically and skips empty columns horizontally', () => {
    expect(getKanbanNeighborTaskId(columns, tasks, null, 'next')).toBe('a1')
    expect(getKanbanNeighborTaskId(columns, tasks, 'a1', 'next')).toBe('a2')
    expect(getKanbanNeighborTaskId(columns, tasks, 'a2', 'next')).toBe('a2')
    expect(getKanbanNeighborTaskId(columns, tasks, 'a2', 'prev')).toBe('a1')
    expect(getKanbanNeighborTaskId(columns, tasks, 'a2', 'right')).toBe('d1')
    expect(getKanbanNeighborTaskId(columns, tasks, 'd1', 'left')).toBe('a1')
    expect(getListNeighborTaskId(tasks, 'a1', 'next')).toBe('a2')
    expect(getListNeighborTaskId(tasks, 'a1', 'prev')).toBe('a1')
  })
})

describe('triage, runway overlaps, extended quick-capture, and visual tokens', () => {
  it('cycles priority and snoozes past weekends', () => {
    expect(cyclePriority('low')).toBe('medium')
    expect(cyclePriority('medium')).toBe('high')
    expect(cyclePriority('high')).toBe('low')
    // Wednesday 2026-03-11 + 3 days = Saturday -> Monday 2026-03-16
    expect(computeSnoozeDate(null, new Date(2026, 2, 11))).toBe('2026-03-16')
    // Thursday 2026-03-12 + 3 days = Sunday -> Monday 2026-03-16
    expect(computeSnoozeDate(null, new Date(2026, 2, 12))).toBe('2026-03-16')
    // Monday 2026-03-09 + 3 days = Thursday 2026-03-12
    expect(computeSnoozeDate(null, new Date(2026, 2, 9))).toBe('2026-03-12')
  })

  it('parses and removes scratchpad lines cleanly', () => {
    const raw = '- [ ] Check index\n\n• Ping Maya'
    expect(parseScratchpadLines(raw)).toEqual([
      { lineIndex: 0, text: '- [ ] Check index', cleaned: 'Check index' },
      { lineIndex: 2, text: '• Ping Maya', cleaned: 'Ping Maya' },
    ])
    expect(removeLineAtIndex(raw, 0)).toBe('\n• Ping Maya')
  })

  it('assigns side-by-side lanes to overlapping Day Runway blocks', () => {
    const blocks = [
      { id: '1', scheduledStartMinute: 540, scheduledDurationMinutes: 60 },
      { id: '2', scheduledStartMinute: 570, scheduledDurationMinutes: 60 },
      { id: '3', scheduledStartMinute: 660, scheduledDurationMinutes: 30 },
    ]
    const layout = layoutOverlappingBlocks(blocks)
    expect(layout.find((x) => x.item.id === '1')).toMatchObject({ lane: 0, laneCount: 2 })
    expect(layout.find((x) => x.item.id === '2')).toMatchObject({ lane: 1, laneCount: 2 })
    expect(layout.find((x) => x.item.id === '3')).toMatchObject({ lane: 0, laneCount: 1 })
  })

  it('supports extended weekday and date tokens in quick capture', () => {
    const tuesday = new Date(2026, 2, 10, 9, 0, 0)
    expect(parseQuickCapture('Write RFC !p1 @fri #docs', tuesday)).toMatchObject({
      title: 'Write RFC',
      priority: 'high',
      dueDate: '2026-03-13',
      tags: ['docs'],
    })
    expect(parseQuickCapture('Audit backups @2026-04-02', tuesday).dueDate).toBe('2026-04-02')
  })

  it('hashes tags deterministically into tones 0..5', () => {
    const index = hashTagToneIndex('Infra')
    expect(index).toBeGreaterThanOrEqual(0)
    expect(index).toBeLessThanOrEqual(5)
    expect(getTagToneClass('infra')).toBe(`tag-tone-${index}`)
  })

  it('drops the cached API repository singleton on session reset', () => {
    const first = getRepository()
    expect(getRepository()).toBe(first)
    resetRepository()
    const second = getRepository()
    expect(second).not.toBe(first)
    resetRepository()
  })
})
