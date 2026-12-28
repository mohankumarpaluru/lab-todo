import type { BoardAccent, Column } from './types'

export interface BoardAccentOption {
  value: BoardAccent
  label: string
  dotClass: string
}

export const BOARD_ACCENTS: BoardAccentOption[] = [
  { value: 'terracotta', label: 'Terracotta', dotClass: 'bg-swatch-terracotta' },
  { value: 'cobalt', label: 'Cobalt', dotClass: 'bg-swatch-cobalt' },
  { value: 'sage', label: 'Sage', dotClass: 'bg-swatch-sage' },
  { value: 'ochre', label: 'Ochre', dotClass: 'bg-swatch-ochre' },
  { value: 'plum', label: 'Plum', dotClass: 'bg-swatch-plum' },
  { value: 'slate', label: 'Slate', dotClass: 'bg-swatch-slate' },
]

export const DEFAULT_ACCENT: BoardAccent = 'terracotta'

const ACCENT_DOT = BOARD_ACCENTS.reduce<Record<BoardAccent, string>>(
  (map, accent) => {
    map[accent.value] = accent.dotClass
    return map
  },
  {} as Record<BoardAccent, string>,
)

export function isBoardAccent(value: unknown): value is BoardAccent {
  return typeof value === 'string' && value in ACCENT_DOT
}

export function resolveAccent(value: BoardAccent | null | undefined): BoardAccent {
  return isBoardAccent(value) ? value : DEFAULT_ACCENT
}

export function accentDotClass(value: BoardAccent | null | undefined): string {
  return ACCENT_DOT[resolveAccent(value)]
}

/** Muted status dot for a column header, matched by title then done state. */
export function columnStatusDotClass(column: Pick<Column, 'title' | 'isDone'>): string {
  if (column.isDone) return 'bg-status-done'
  const title = column.title.trim().toLowerCase()
  if (title.includes('progress') || title.includes('doing') || title.includes('review')) return 'bg-status-blue'
  if (title.includes('todo') || title.includes('to do') || title.includes('next')) return 'bg-status-amber'
  return 'bg-status-slate'
}
