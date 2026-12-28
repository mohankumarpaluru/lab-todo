'use client'

import { Dialog } from './ui/dialog'
import { Kbd } from './ui/bits'

interface ShortcutsDialogProps {
  open: boolean
  onClose: () => void
  modifier: string
}

export function ShortcutsDialog({ open, onClose, modifier }: ShortcutsDialogProps) {
  const groups: Array<{ title: string; rows: Array<{ label: string; keys: string[] }> }> = [
    {
      title: 'Global',
      rows: [
        { label: 'Split Command Lens', keys: [modifier, 'K'] },
        { label: 'End-of-Day Shutdown Ritual', keys: ['⇧', 'W'] },
        { label: 'Cycle material (Obsidian / Paper / E-Ink)', keys: ['⇧', 'T'] },
        { label: 'Quick Capture', keys: ['C'] },
        { label: 'Tunnel Vision Focus Stage', keys: ['F'] },
        { label: 'Keyboard shortcuts', keys: ['?'] },
        { label: 'Close overlay / clear spotlight', keys: ['Esc'] },
      ],
    },
    {
      title: 'Board (Kanban & List)',
      rows: [
        { label: 'Toggle Kanban / List view', keys: ['V'] },
        { label: 'New task', keys: ['N'] },
        { label: 'Move gliding cursor', keys: ['J', 'K', 'H', 'L'] },
        { label: 'Open focused task', keys: ['↵'] },
        { label: 'Toggle focused task complete', keys: ['X'] },
        { label: 'Pin / unpin focused task Today', keys: ['T'] },
      ],
    },
    {
      title: 'Tunnel Vision',
      rows: [
        { label: 'Play or pause timer', keys: ['Space'] },
        { label: 'Reset timer', keys: ['R'] },
        { label: 'Switch Tasks / Scratchpad', keys: ['J'] },
      ],
    },
    {
      title: 'Rapid-Fire Triage',
      rows: [
        { label: 'Today / Snooze (skips weekends)', keys: ['T', 'S'] },
        { label: 'Cycle priority / Done', keys: ['P', 'D'] },
        { label: 'Undo last triage action', keys: ['Z'] },
      ],
    },
    {
      title: 'Shutdown Ritual',
      rows: [
        { label: 'Tomorrow / Backlog / Done', keys: ['T', 'B', 'D'] },
        { label: 'Copy Markdown receipt / Clock Out', keys: ['C', '↵'] },
      ],
    },
  ]

  return (
    <Dialog open={open} onClose={onClose} title="Keyboard shortcuts" size="md">
      <div className="flex flex-col gap-5">
        {groups.map((group) => (
          <section key={group.title} className="flex flex-col gap-1.5">
            <h3 className="font-mono text-[10px] uppercase tracking-[0.14em] text-dim">{group.title}</h3>
            <dl className="flex flex-col">
              {group.rows.map((row) => (
                <div
                  key={row.label}
                  className="flex items-center justify-between gap-4 border-b border-line py-2 last:border-b-0"
                >
                  <dt className="text-[13px] text-ink">{row.label}</dt>
                  <dd className="flex shrink-0 items-center gap-1">
                    {row.keys.map((key) => (
                      <Kbd key={key}>{key}</Kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  )
}
