import type { TodayTask } from '@/lib/workspace/types'

const CRLF = '\r\n'
const MAX_LINE_OCTETS = 75
const encoder = new TextEncoder()

export type ScheduledTodayTask = TodayTask & {
  scheduledStartMinute: number
  scheduledDurationMinutes: number
}

/** Filters open tasks scheduled on `day`, sorted chronologically. */
export function selectRunwayBlocks(tasks: TodayTask[], day: string): ScheduledTodayTask[] {
  return tasks
    .filter(
      (task): task is ScheduledTodayTask =>
        !task.completed &&
        task.scheduledDate === day &&
        typeof task.scheduledStartMinute === 'number' &&
        typeof task.scheduledDurationMinutes === 'number',
    )
    .sort(
      (a, b) =>
        a.scheduledStartMinute - b.scheduledStartMinute ||
        a.title.localeCompare(b.title) ||
        a.id.localeCompare(b.id),
    )
}

/** Escapes RFC 5545 TEXT values (\, ;, ,, and line breaks). */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
}

/** Folds an RFC 5545 content line at 75 UTF-8 octets without splitting code points. */
export function foldIcsLine(line: string): string {
  if (encoder.encode(line).length <= MAX_LINE_OCTETS) return line
  const parts: string[] = []
  let current = ''
  let currentBytes = 0
  let limit = MAX_LINE_OCTETS

  for (const char of line) {
    const charBytes = encoder.encode(char).length
    if (currentBytes + charBytes > limit && current.length > 0) {
      parts.push(current)
      current = ` ${char}`
      currentBytes = 1 + charBytes
      limit = MAX_LINE_OCTETS
    } else {
      current += char
      currentBytes += charBytes
    }
  }
  if (current.length > 0) parts.push(current)
  return parts.join(CRLF)
}

function formatUtcStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  )
}

function localMinuteToUtc(day: string, minuteOfDay: number, tzOffsetMinutes: number): Date {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(Date.UTC(year, (month ?? 1) - 1, date ?? 1, 0, minuteOfDay + tzOffsetMinutes, 0))
}

function buildDescription(task: ScheduledTodayTask): string {
  const lines = [
    `Board: ${task.boardTitle}`,
    `Column: ${task.columnTitle}`,
    `Priority: ${task.priority}`,
  ]
  if (task.tags.length > 0) lines.push(`Tags: ${task.tags.map((t) => `#${t}`).join(' ')}`)
  const notes = task.description.trim()
  if (notes) lines.push('', notes.slice(0, 1200))
  return lines.join('\n')
}

export function dayRunwayIcsFilename(day: string): string {
  const safeDay = /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : 'today'
  return `day-runway-${safeDay}.ics`
}

/**
 * Generates an RFC 5545 iCalendar string for today's scheduled Day Runway blocks.
 * Uses UTC timestamps derived from the caller's local offset (defaults to browser offset)
 * so Google Calendar, Apple Calendar, and Outlook place every block at the exact local hour.
 */
export function buildDayRunwayIcs({
  day,
  tasks,
  now = new Date(),
  tzOffsetMinutes,
}: {
  day: string
  tasks: TodayTask[]
  now?: Date
  tzOffsetMinutes?: number
}): { ics: string; count: number } {
  const blocks = selectRunwayBlocks(tasks, day)
  const dtStamp = formatUtcStamp(now)
  const [year, month, date] = day.split('-').map(Number)
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//lab/todo//Day Runway//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    foldIcsLine(`X-WR-CALNAME:${escapeIcsText(`lab / todo · ${day}`)}`),
  ]

  for (const task of blocks) {
    const fallbackOffset = new Date(
      year,
      (month ?? 1) - 1,
      date ?? 1,
      Math.floor(task.scheduledStartMinute / 60),
      task.scheduledStartMinute % 60,
    ).getTimezoneOffset()
    const offset = tzOffsetMinutes ?? fallbackOffset
    const startUtc = localMinuteToUtc(day, task.scheduledStartMinute, offset)
    const endUtc = localMinuteToUtc(day, task.scheduledStartMinute + task.scheduledDurationMinutes, offset)
    const safeUidPart = `${task.boardId}-${task.id}-${day}`.replace(/[^a-zA-Z0-9._-]/g, '-')

    lines.push('BEGIN:VEVENT')
    lines.push(foldIcsLine(`UID:${safeUidPart}@lab-todo.local`))
    lines.push(`DTSTAMP:${dtStamp}`)
    lines.push(`DTSTART:${formatUtcStamp(startUtc)}`)
    lines.push(`DTEND:${formatUtcStamp(endUtc)}`)
    lines.push(foldIcsLine(`SUMMARY:${escapeIcsText(task.title)}`))
    lines.push(foldIcsLine(`DESCRIPTION:${escapeIcsText(buildDescription(task))}`))
    if (task.tags.length > 0) {
      lines.push(foldIcsLine(`CATEGORIES:${task.tags.map(escapeIcsText).join(',')}`))
    }
    lines.push('STATUS:CONFIRMED')
    lines.push('END:VEVENT')
  }

  lines.push('END:VCALENDAR')
  return { ics: `${lines.join(CRLF)}${CRLF}`, count: blocks.length }
}

/** Triggers a client-side download of today's scheduled Day Runway blocks as `.ics`. */
export function downloadDayRunwayIcs(day: string, tasks: TodayTask[]): { filename: string; count: number } {
  const { ics, count } = buildDayRunwayIcs({ day, tasks })
  const filename = dayRunwayIcsFilename(day)
  if (count === 0 || typeof document === 'undefined') return { filename, count }

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
  return { filename, count }
}
