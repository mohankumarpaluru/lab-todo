const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function pad(value: number): string {
  return value < 10 ? `0${value}` : `${value}`
}

/** Formats a Date as a local calendar day, YYYY-MM-DD. */
export function toISODate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Parses YYYY-MM-DD as local midnight (never UTC), so a due date stays on its day. */
export function parseISODate(value: string): Date {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, (month ?? 1) - 1, day ?? 1)
}

export function addDays(base: Date, days: number): Date {
  const next = new Date(base)
  next.setDate(next.getDate() + days)
  return next
}

export function todayISO(now: Date = new Date()): string {
  return toISODate(now)
}

/** Plain calendar heading for a day: `Dec 28, 2026`. */
export function formatLongDate(day: string): string {
  const date = parseISODate(day)
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`
}

export interface DueDateDisplay {
  label: string
  /** True when the calendar day has passed. Completion is checked by the caller. */
  overdue: boolean
  full: string
}

export function formatDueDate(dueDate: string, now: Date = new Date()): DueDateDisplay {
  const due = parseISODate(dueDate)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const diffDays = Math.round((due.getTime() - today.getTime()) / 86_400_000)
  const full = `${MONTHS[due.getMonth()]} ${due.getDate()}, ${due.getFullYear()}`

  if (diffDays === 0) return { label: 'Today', overdue: false, full: `Due today · ${full}` }
  if (diffDays === 1) return { label: 'Tomorrow', overdue: false, full: `Due tomorrow · ${full}` }
  if (diffDays === -1) return { label: 'Yesterday', overdue: true, full: `Was due yesterday · ${full}` }

  const label =
    due.getFullYear() === today.getFullYear()
      ? `${MONTHS[due.getMonth()]} ${due.getDate()}`
      : `${MONTHS[due.getMonth()]} ${due.getDate()}, ${due.getFullYear()}`

  return { label, overdue: diffDays < 0, full: `Due ${full}` }
}

export function formatRelative(iso: string, now: Date = new Date()): string {
  const then = new Date(iso)
  const diffMs = now.getTime() - then.getTime()
  const minutes = Math.floor(diffMs / 60_000)

  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days === 1) return 'yesterday'
  if (days < 7) return `${days}d ago`
  return `${MONTHS[then.getMonth()]} ${then.getDate()}`
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso)
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function formatFullDateTime(iso: string): string {
  const date = new Date(iso)
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()} · ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** Compact span for logged focus time: `1h 40m`, `25m`, `45s`, `0m`. */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
  if (minutes > 0) return `${minutes}m`
  return total > 0 ? `${total}s` : '0m'
}

/** Timer readout: `MM:SS` under an hour, `H:MM:SS` beyond it. */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(secs)}`
  return `${pad(minutes)}:${pad(secs)}`
}
