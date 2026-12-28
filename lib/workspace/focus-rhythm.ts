import { addDays, formatDuration, parseISODate, toISODate } from './dates'

export const FOCUS_RHYTHM_STORAGE_KEY = 'lab-todo:focus-rhythm-log'
export const MAX_FOCUS_STARS = 3

export interface DailyRhythmRecord {
  focusSeconds: number
  tasksCompleted: number
  pomodoros: number
}

export type RhythmHistoryMap = Record<string, DailyRhythmRecord>

export interface FocusRhythmDay {
  dateIso: string
  label: string
  shortDay: string
  focusSeconds: number
  tasksCompleted: number
  intensity: 0 | 1 | 2 | 3 | 4
}

export interface SessionTicket {
  id: string
  code: string
  taskTitle: string
  boardTitle: string
  durationSeconds: number
  completedAt: string
  mode: 'pomodoro' | 'stopwatch'
  kind: 'focus_block' | 'task_done'
}

export interface ShutdownCompletedTask {
  title: string
  boardTitle: string
  timeSpentSeconds?: number
}

export interface ShutdownReceiptData {
  dateIso: string
  closedAtTime: string
  receiptCode: string
  completedTasks: ShutdownCompletedTask[]
  totalFocusSeconds: number
  completedPomodoros: number
  tomorrowIntent: string
}

const SHORT_DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

export function getTomorrowIso(refDate: Date = new Date()): string {
  return toISODate(addDays(new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate()), 1))
}

export function sanitizeRhythmHistory(value: unknown): RhythmHistoryMap {
  if (!value || typeof value !== 'object') return {}
  const out: RhythmHistoryMap = {}
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !raw || typeof raw !== 'object') continue
    const rec = raw as Record<string, unknown>
    const focusSeconds = typeof rec.focusSeconds === 'number' && Number.isFinite(rec.focusSeconds) ? Math.max(0, Math.round(rec.focusSeconds)) : 0
    const tasksCompleted = typeof rec.tasksCompleted === 'number' && Number.isFinite(rec.tasksCompleted) ? Math.max(0, Math.round(rec.tasksCompleted)) : 0
    const pomodoros = typeof rec.pomodoros === 'number' && Number.isFinite(rec.pomodoros) ? Math.max(0, Math.round(rec.pomodoros)) : 0
    if (focusSeconds > 0 || tasksCompleted > 0 || pomodoros > 0) {
      out[key] = { focusSeconds, tasksCompleted, pomodoros }
    }
  }
  return out
}

export function readLocalRhythmHistory(): RhythmHistoryMap {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(FOCUS_RHYTHM_STORAGE_KEY)
    return raw ? sanitizeRhythmHistory(JSON.parse(raw)) : {}
  } catch {
    return {}
  }
}

export function writeLocalRhythmHistory(history: RhythmHistoryMap): void {
  if (typeof window === 'undefined') return
  try {
    // Keep only the most recent 60 days so localStorage stays lean.
    const cutoff = toISODate(addDays(new Date(), -60))
    const pruned: RhythmHistoryMap = {}
    for (const [dateIso, rec] of Object.entries(history)) {
      if (dateIso >= cutoff) pruned[dateIso] = rec
    }
    window.localStorage.setItem(FOCUS_RHYTHM_STORAGE_KEY, JSON.stringify(pruned))
  } catch {
    // Private browsing or quota errors must never disrupt focus tracking.
  }
}

export function recordLocalFocusDay(
  dateIso: string,
  delta: { focusSeconds?: number; tasksCompleted?: number; pomodoros?: number },
): RhythmHistoryMap {
  const history = readLocalRhythmHistory()
  const existing = history[dateIso] ?? { focusSeconds: 0, tasksCompleted: 0, pomodoros: 0 }
  const next: RhythmHistoryMap = {
    ...history,
    [dateIso]: {
      focusSeconds: Math.max(0, existing.focusSeconds + Math.round(delta.focusSeconds ?? 0)),
      tasksCompleted: Math.max(0, existing.tasksCompleted + Math.round(delta.tasksCompleted ?? 0)),
      pomodoros: Math.max(0, existing.pomodoros + Math.round(delta.pomodoros ?? 0)),
    },
  }
  writeLocalRhythmHistory(next)
  return next
}

/**
 * Builds the 14-day Focus Rhythm strip strictly from real client history merged
 * with live server totals for today. Days with no sessions render as intensity 0
 * (clean empty baseline bars — never seeded fake history).
 */
export function buildFocusRhythm14Days(
  history: RhythmHistoryMap,
  liveToday: { day: string; focusSeconds: number; tasksCompleted: number } | null,
  refDate: Date = new Date(),
): FocusRhythmDay[] {
  const baseDate = liveToday?.day ? parseISODate(liveToday.day) : new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate())
  const days: FocusRhythmDay[] = []

  for (let offset = 13; offset >= 0; offset -= 1) {
    const d = addDays(baseDate, -offset)
    const iso = toISODate(d)
    const stored = history[iso]
    const isToday = liveToday?.day === iso
    const focusSeconds = isToday ? Math.max(stored?.focusSeconds ?? 0, liveToday.focusSeconds) : (stored?.focusSeconds ?? 0)
    const tasksCompleted = isToday ? Math.max(stored?.tasksCompleted ?? 0, liveToday.tasksCompleted) : (stored?.tasksCompleted ?? 0)
    const score = focusSeconds / 60 + tasksCompleted * 15
    const intensity: FocusRhythmDay['intensity'] =
      score <= 0 ? 0 : score < 30 ? 1 : score < 65 ? 2 : score < 110 ? 3 : 4

    days.push({
      dateIso: iso,
      label: `${SHORT_MONTHS[d.getMonth()]} ${d.getDate()}`,
      shortDay: SHORT_DAYS[d.getDay()],
      focusSeconds,
      tasksCompleted,
      intensity,
    })
  }

  return days
}

export function createSessionTicket(params: {
  taskTitle: string
  boardTitle: string
  durationSeconds: number
  mode: 'pomodoro' | 'stopwatch'
  kind: 'focus_block' | 'task_done'
  now?: Date
}): SessionTicket {
  const now = params.now ?? new Date()
  const serial = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`
  const suffix = Math.floor(Math.random() * 90 + 10)
  return {
    id: `tkt-${now.getTime().toString(36)}-${suffix}`,
    code: `${params.kind === 'focus_block' ? 'FOC' : 'CHK'}-${serial}-${suffix}`,
    taskTitle: params.taskTitle,
    boardTitle: params.boardTitle,
    durationSeconds: Math.max(0, Math.round(params.durationSeconds)),
    completedAt: now.toISOString(),
    mode: params.mode,
    kind: params.kind,
  }
}

export function formatSessionTicketMarkdown(ticket: SessionTicket): string {
  const dur = ticket.durationSeconds > 0 ? ` (${formatDuration(ticket.durationSeconds)})` : ''
  const mark = ticket.kind === 'task_done' ? '[x]' : '•'
  return `- ${mark} ${ticket.taskTitle}${dur} — _${ticket.boardTitle}_ \`${ticket.code}\``
}

export function formatShutdownReceiptMarkdown(data: ShutdownReceiptData): string {
  const lines: string[] = []
  lines.push(`### Daily Shutdown — ${data.dateIso} (${data.closedAtTime})`)
  lines.push(
    `**Focus:** ${formatDuration(data.totalFocusSeconds)} · ${data.completedPomodoros} ${data.completedPomodoros === 1 ? 'pomodoro' : 'pomodoros'} · \`${data.receiptCode}\``,
  )
  lines.push('')
  lines.push('**Completed:**')
  if (data.completedTasks.length === 0) {
    lines.push('- _No tasks checked off today_')
  } else {
    for (const task of data.completedTasks) {
      const dur = task.timeSpentSeconds ? ` (${formatDuration(task.timeSpentSeconds)})` : ''
      lines.push(`- [x] ${task.title}${dur} — _${task.boardTitle}_`)
    }
  }
  if (data.tomorrowIntent.trim()) {
    lines.push('')
    lines.push(`**Tomorrow’s #1 Intent:** _${data.tomorrowIntent.trim()}_`)
  }
  return lines.join('\n')
}
