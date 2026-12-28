import { addDays, toISODate } from './dates'
import { PRIORITY_LABEL, type Priority } from './types'

export type QuickCaptureTokenKind = 'priority' | 'due' | 'tag'

export interface QuickCaptureToken {
  kind: QuickCaptureTokenKind
  /** The raw token exactly as typed, e.g. `!high`. */
  raw: string
  /** Human label for the preview pill, e.g. `High`. */
  label: string
  /** Offsets into the raw input so callers can highlight tokens in place. */
  start: number
  end: number
}

export interface ParsedQuickCapture {
  /** Input with every recognised token removed. */
  title: string
  priority: Priority | null
  /** YYYY-MM-DD for @today / @tomorrow, otherwise null. */
  dueDate: string | null
  tags: string[]
  tokens: QuickCaptureToken[]
}

const PRIORITY_TOKENS: Record<string, Priority> = {
  '!high': 'high',
  '!hi': 'high',
  '!p1': 'high',
  '!medium': 'medium',
  '!med': 'medium',
  '!p2': 'medium',
  '!low': 'low',
  '!p3': 'low',
}

const WEEKDAY_TOKENS: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
}

const DATE_TOKEN = /^\d{4}-\d{2}-\d{2}$/

function resolveDueToken(rawAfterAt: string, now: Date): { iso: string; label: string } | null {
  const lower = rawAfterAt.toLowerCase()
  if (lower === 'today') return { iso: toISODate(now), label: 'Due today' }
  if (lower === 'tomorrow') return { iso: toISODate(addDays(now, 1)), label: 'Due tomorrow' }
  if (lower === 'nextweek' || lower === 'week') {
    const iso = toISODate(addDays(now, 7))
    return { iso, label: `Due ${iso}` }
  }
  if (lower in WEEKDAY_TOKENS) {
    const targetDay = WEEKDAY_TOKENS[lower]
    let delta = (targetDay - now.getDay() + 7) % 7
    if (delta === 0) delta = 7
    const iso = toISODate(addDays(now, delta))
    return { iso, label: `Due ${iso}` }
  }
  if (DATE_TOKEN.test(rawAfterAt)) {
    const [year, month, day] = rawAfterAt.split('-').map(Number)
    const parsed = new Date(Date.UTC(year, month - 1, day))
    if (parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day) {
      return { iso: rawAfterAt, label: `Due ${rawAfterAt}` }
    }
  }
  return null
}

/**
 * Splits natural-language quick capture into structured task fields.
 * Recognised inline tokens: `!high` / `!med` / `!low` / `!p1–p3`,
 * `@today` / `@tomorrow` / `@mon–@sun` / `@nextweek` / `@YYYY-MM-DD`,
 * and `#tag`. Everything else stays in the title, in order.
 */
export function parseQuickCapture(input: string, now: Date = new Date()): ParsedQuickCapture {
  const tokens: QuickCaptureToken[] = []
  const words: string[] = []
  const tags: string[] = []
  let priority: Priority | null = null
  let dueDate: string | null = null

  const matcher = /\S+/g
  let match: RegExpExecArray | null
  while ((match = matcher.exec(input)) !== null) {
    const raw = match[0]
    const lower = raw.toLowerCase()
    const start = match.index
    const end = start + raw.length

    if (lower in PRIORITY_TOKENS) {
      priority = PRIORITY_TOKENS[lower]
      tokens.push({ kind: 'priority', raw, label: PRIORITY_LABEL[priority], start, end })
      continue
    }

    if (raw.length > 1 && raw.startsWith('@')) {
      const resolved = resolveDueToken(raw.slice(1), now)
      if (resolved) {
        dueDate = resolved.iso
        tokens.push({ kind: 'due', raw, label: resolved.label, start, end })
        continue
      }
    }

    if (raw.length > 1 && raw.startsWith('#')) {
      const tag = raw.replace(/^#+/, '').toLowerCase().slice(0, 24)
      if (tag) {
        if (!tags.includes(tag) && tags.length < 8) tags.push(tag)
        tokens.push({ kind: 'tag', raw, label: `#${tag}`, start, end })
        continue
      }
    }

    words.push(raw)
  }

  return {
    title: words.join(' ').replace(/\s+/g, ' ').trim(),
    priority,
    dueDate,
    tags,
    tokens,
  }
}
