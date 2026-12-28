import { randomBytes } from 'node:crypto'

/** Server-generated identifiers stay lowercase alphanumerics with a single dash. */
export function newId(prefix: 'board' | 'col' | 'task' | 'user'): string {
  return `${prefix}-${randomBytes(6).toString('hex')}`
}

export function nowIso(): string {
  return new Date().toISOString()
}
