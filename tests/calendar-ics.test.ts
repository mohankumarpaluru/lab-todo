import { describe, expect, it } from 'vitest'
import {
  buildDayRunwayIcs,
  dayRunwayIcsFilename,
  escapeIcsText,
  foldIcsLine,
  selectRunwayBlocks,
} from '@/lib/workspace/calendar-ics'
import type { TodayTask } from '@/lib/workspace/types'

function makeTask(overrides: Partial<TodayTask> = {}): TodayTask {
  return {
    id: 'task-1',
    boardId: 'board-1',
    columnId: 'col-1',
    title: 'Design review',
    description: '',
    priority: 'medium',
    tags: [],
    dueDate: '2026-12-29',
    completed: false,
    previousColumnId: null,
    order: 0,
    createdBy: 'u1',
    updatedBy: 'u1',
    createdAt: '2026-12-29T00:00:00.000Z',
    updatedAt: '2026-12-29T00:00:00.000Z',
    boardTitle: 'Core App',
    boardAccent: 'terracotta',
    boardRole: 'owner',
    columnTitle: 'In Progress',
    editable: true,
    ...overrides,
  }
}

describe('Day Runway ICS export', () => {
  it('selects only open tasks scheduled on the requested day in chronological order', () => {
    const blocks = selectRunwayBlocks(
      [
        makeTask({ id: 'late', scheduledDate: '2026-12-29', scheduledStartMinute: 900, scheduledDurationMinutes: 60 }),
        makeTask({ id: 'early', scheduledDate: '2026-12-29', scheduledStartMinute: 540, scheduledDurationMinutes: 30 }),
        makeTask({ id: 'done', completed: true, scheduledDate: '2026-12-29', scheduledStartMinute: 600, scheduledDurationMinutes: 30 }),
        makeTask({ id: 'other-day', scheduledDate: '2026-12-30', scheduledStartMinute: 600, scheduledDurationMinutes: 30 }),
        makeTask({ id: 'unscheduled' }),
      ],
      '2026-12-29',
    )

    expect(blocks.map((b) => b.id)).toEqual(['early', 'late'])
  })

  it('escapes RFC 5545 text delimiters and newlines', () => {
    expect(escapeIcsText('A\\B;C,D\nLine 2\r\nLine 3')).toBe('A\\\\B\\;C\\,D\\nLine 2\\nLine 3')
  })

  it('folds lines strictly at 75 UTF-8 octets without breaking multi-byte characters', () => {
    const long = `SUMMARY:${'—'.repeat(40)} tail`
    const folded = foldIcsLine(long)
    const lines = folded.split('\r\n')
    const encoder = new TextEncoder()

    expect(lines.length).toBeGreaterThan(1)
    for (const line of lines) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75)
    }
    expect(lines.slice(1).every((line) => line.startsWith(' '))).toBe(true)
    expect(lines.map((line, i) => (i === 0 ? line : line.slice(1))).join('')).toBe(long)
  })

  it('builds a valid CRLF-terminated VCALENDAR with timezone-accurate UTC events', () => {
    const { ics, count } = buildDayRunwayIcs({
      day: '2026-12-29',
      tasks: [
        makeTask({
          id: 't-ist',
          title: 'Sync, Q1; roadmap\\plan',
          description: 'Line one\nLine two',
          tags: ['planning', 'q1'],
          priority: 'high',
          scheduledDate: '2026-12-29',
          scheduledStartMinute: 600, // 10:00 local
          scheduledDurationMinutes: 90, // 11:30 local
        }),
      ],
      now: new Date('2026-12-29T08:00:00.000Z'),
      // IST = UTC+05:30 -> JS getTimezoneOffset() is -330
      tzOffsetMinutes: -330,
    })

    expect(count).toBe(1)
    expect(ics.endsWith('\r\n')).toBe(true)
    expect(ics).toContain('BEGIN:VCALENDAR\r\n')
    expect(ics).toContain('BEGIN:VEVENT\r\n')
    expect(ics).toContain('UID:board-1-t-ist-2026-12-29@lab-todo.local\r\n')
    expect(ics).toContain('DTSTAMP:20261229T080000Z\r\n')
    expect(ics).toContain('DTSTART:20261229T043000Z\r\n')
    expect(ics).toContain('DTEND:20261229T060000Z\r\n')
    expect(ics).toContain('SUMMARY:Sync\\, Q1\\; roadmap\\\\plan\r\n')
    expect(ics).toContain('CATEGORIES:planning,q1\r\n')
    expect(ics).toContain('END:VCALENDAR\r\n')
  })

  it('returns zero events cleanly when nothing is scheduled and formats safe filenames', () => {
    const empty = buildDayRunwayIcs({ day: '2026-12-29', tasks: [], now: new Date('2026-12-29T08:00:00.000Z') })
    expect(empty.count).toBe(0)
    expect(empty.ics).not.toContain('BEGIN:VEVENT')
    expect(dayRunwayIcsFilename('2026-12-29')).toBe('day-runway-2026-12-29.ics')
    expect(dayRunwayIcsFilename('bad/day')).toBe('day-runway-today.ics')
  })
})
