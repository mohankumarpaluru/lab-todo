export type SurfaceMaterial = 'obsidian' | 'paper' | 'eink'

export type CommandRitual = 'triage' | 'wrap' | 'today' | 'boards' | 'focus' | 'shortcuts'

export type ParsedCommandQuery =
  | { kind: 'timer'; minutes: number; label: string }
  | { kind: 'theme'; material: SurfaceMaterial; raw: string }
  | { kind: 'ritual'; ritual: CommandRitual; raw: string }
  | { kind: 'search'; text: string }

/**
 * Direct syntax parser for the Split Command Lens (Cmd/Ctrl+K):
 * - Timers: `25m fix pooling`, `50m`, `15 min standup`
 * - Themes: `> theme eink`, `> theme paper`, `> theme obsidian`
 * - Rituals/views: `> triage`, `> wrap`, `> today`, `> boards`, `> focus`, `> shortcuts`
 */
export function parseCommandQuery(rawInput: string): ParsedCommandQuery {
  const trimmed = rawInput.trim()
  if (!trimmed) return { kind: 'search', text: '' }

  const timerMatch = /^(\d{1,3})\s*m(?:in(?:s|utes?)?)?(?:\s+(.+))?$/i.exec(trimmed)
  if (timerMatch) {
    const minutes = Math.max(1, Math.min(180, Number(timerMatch[1])))
    const label = (timerMatch[2] ?? '').trim() || 'Focused session'
    return { kind: 'timer', minutes, label }
  }

  if (trimmed.startsWith('>')) {
    const cmd = trimmed.slice(1).trim().toLowerCase()
    if (/^theme\s+(e-?ink|mono)/.test(cmd) || cmd === 'eink' || cmd === 'e-ink') {
      return { kind: 'theme', material: 'eink', raw: trimmed }
    }
    if (/^theme\s+(paper|light|ivory)/.test(cmd) || cmd === 'paper' || cmd === 'light') {
      return { kind: 'theme', material: 'paper', raw: trimmed }
    }
    if (/^theme\s+(obsidian|dark|graphite)/.test(cmd) || cmd === 'obsidian' || cmd === 'dark') {
      return { kind: 'theme', material: 'obsidian', raw: trimmed }
    }
    if (cmd.startsWith('triage')) return { kind: 'ritual', ritual: 'triage', raw: trimmed }
    if (cmd.startsWith('wrap') || cmd.startsWith('shutdown') || cmd.startsWith('clock')) {
      return { kind: 'ritual', ritual: 'wrap', raw: trimmed }
    }
    if (cmd.startsWith('today')) return { kind: 'ritual', ritual: 'today', raw: trimmed }
    if (cmd.startsWith('board')) return { kind: 'ritual', ritual: 'boards', raw: trimmed }
    if (cmd.startsWith('focus') || cmd.startsWith('timer')) {
      return { kind: 'ritual', ritual: 'focus', raw: trimmed }
    }
    if (cmd.startsWith('shortcut') || cmd.startsWith('help') || cmd === '?') {
      return { kind: 'ritual', ritual: 'shortcuts', raw: trimmed }
    }
  }

  return { kind: 'search', text: trimmed }
}
