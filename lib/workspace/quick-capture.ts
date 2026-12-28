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
  '!medium': 'medium',
  '!med': 'medium',
  '!low': 'low',
}

/**
 * Splits natural-language quick capture into structured task fields.
 * Recognised inline tokens: `!high` / `!med` / `!low`, `@today` / `@tomorrow`,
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

    if (lower === '@today' || lower === '@tomorrow') {
      dueDate = lower === '@today' ? toISODate(now) : toISODate(addDays(now, 1))
      tokens.push({ kind: 'due', raw, label: lower === '@today' ? 'Due today' : 'Due tomorrow', start, end })
      continue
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
