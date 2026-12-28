import { addDays, parseISODate, toISODate } from './dates'
import type { Priority } from './types'

/** Cycle priority Low → Medium → High → Low. */
export function cyclePriority(current: Priority): Priority {
  if (current === 'low') return 'medium'
  if (current === 'medium') return 'high'
  return 'low'
}

/**
 * Snooze date by +3 days from max(baseDate, today), skipping weekends so
 * Saturday/Sunday land cleanly on the following Monday.
 */
export function computeSnoozeDate(baseIso: string | null, refDate: Date = new Date()): string {
  const start = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate())
  if (baseIso && /^\d{4}-\d{2}-\d{2}$/.test(baseIso)) {
    const parsed = parseISODate(baseIso)
    if (parsed > start) start.setTime(parsed.getTime())
  }
  const target = addDays(start, 3)
  const dow = target.getDay()
  if (dow === 6) return toISODate(addDays(target, 2))
  if (dow === 0) return toISODate(addDays(target, 1))
  return toISODate(target)
}

export interface ScratchpadLine {
  lineIndex: number
  text: string
  cleaned: string
}

export function parseScratchpadLines(text: string): ScratchpadLine[] {
  return text
    .split('\n')
    .map((raw, lineIndex) => {
      const cleaned = raw.trim().replace(/^[-*•]\s+(\[[ xX]\]\s+)?/, '').trim()
      return { lineIndex, text: raw, cleaned }
    })
    .filter((entry) => entry.cleaned.length > 0)
}

export function removeLineAtIndex(text: string, lineIndex: number): string {
  const lines = text.split('\n')
  if (lineIndex < 0 || lineIndex >= lines.length) return text
  lines.splice(lineIndex, 1)
  return lines.join('\n')
}
