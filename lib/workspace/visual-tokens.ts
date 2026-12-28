import { resolveAccent } from './accents'
import type { BoardAccent, Column } from './types'

export function getBoardAccentCssVar(accent?: BoardAccent | null): string {
  return `var(--swatch-${resolveAccent(accent)})`
}

export function getBoardAccentWashCssVar(accent?: BoardAccent | null): string {
  return `var(--wash-${resolveAccent(accent)})`
}

export function getColumnDotCssVar(column: Pick<Column, 'title' | 'isDone'>): string {
  if (column.isDone) return 'var(--col-dot-done)'
  const normalized = column.title.trim().toLowerCase()
  if (normalized.includes('progress') || normalized.includes('doing') || normalized.includes('active') || normalized.includes('review')) {
    return 'var(--col-dot-progress)'
  }
  if (normalized.includes('todo') || normalized.includes('to do') || normalized.includes('next') || normalized.includes('queue')) {
    return 'var(--col-dot-todo)'
  }
  return 'var(--col-dot-backlog)'
}

/** Deterministic FNV-1a hash mapping any tag to one of 6 CSS tone classes. */
export function hashTagToneIndex(tag: string): number {
  const clean = tag.trim().toLowerCase()
  let hash = 2166136261
  for (let i = 0; i < clean.length; i += 1) {
    hash ^= clean.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0) % 6
}

export function getTagToneClass(tag: string): string {
  return `tag-tone-${hashTagToneIndex(tag)}`
}
