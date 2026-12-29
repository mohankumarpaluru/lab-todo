import type { Column } from './types'

const IN_PROGRESS_TITLES = new Set(['in progress', 'doing'])
const EXCLUDED_SOURCE_PATTERN = /\b(review|blocked|waiting)\b/i

function normalizeTitle(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, ' ')
}

/** Focus can only be started on open (non-completed) tasks. Running sessions are never killed by completion. */
export function isFocusAllowedForTask(task: { completed: boolean } | null | undefined): boolean {
  return Boolean(task && !task.completed)
}

/**
 * Finds the unambiguous target column for the one-tap "→ In Progress" action inside Tunnel Vision.
 * Returns null when:
 * - current column is missing, marked done, or indicates review/blocked/waiting
 * - zero or multiple columns match "In Progress" / "Doing"
 * - the task is already in that matching column
 */
export function findInProgressMoveTarget(
  columns: readonly Column[],
  currentColumnId: string,
): Column | null {
  const current = columns.find((column) => column.id === currentColumnId)
  if (!current || current.isDone) return null
  if (EXCLUDED_SOURCE_PATTERN.test(current.title)) return null

  const matches = columns.filter(
    (column) => !column.isDone && IN_PROGRESS_TITLES.has(normalizeTitle(column.title)),
  )
  if (matches.length !== 1) return null

  const target = matches[0]
  if (target.id === current.id) return null
  return target
}
