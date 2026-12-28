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
      title: 'General',
      rows: [
        { label: 'Open command palette', keys: [modifier, 'K'] },
        { label: 'Keyboard shortcuts', keys: ['?'] },
        { label: 'Close panel or dialog', keys: ['Esc'] },
      ],
    },
    {
      title: 'Boards',
      rows: [
        { label: 'New task', keys: ['N'] },
        { label: 'Open a board', keys: [modifier, 'K'] },
        { label: 'Move focus between controls', keys: ['Tab'] },
      ],
    },
    {
      title: 'Tunnel Vision',
      rows: [
        { label: 'Switch Tasks / Scratchpad', keys: ['J'] },
        { label: 'Play or pause the timer', keys: ['Space'] },
        { label: 'Reset the timer', keys: ['R'] },
      ],
    },
    {
      title: 'Triage deck',
      rows: [
        { label: 'Star for today / Snooze +3 days', keys: ['T', 'S'] },
        { label: 'Cycle priority / Complete', keys: ['P', 'D'] },
        { label: 'Undo the last triage action', keys: ['Z'] },
      ],
    },
    {
      title: 'Moving a task',
      rows: [
        { label: 'Pick up the focused drag handle', keys: ['Space'] },
        { label: 'Move between columns and positions', keys: ['↑', '↓', '←', '→'] },
        { label: 'Drop the task', keys: ['Space'] },
        { label: 'Cancel the drag', keys: ['Esc'] },
      ],
    },
  ]

  return (
    <Dialog open={open} onClose={onClose} title="Keyboard shortcuts" size="md">
      <div className="flex flex-col gap-6">
        {groups.map((group) => (
          <section key={group.title} className="flex flex-col gap-2">
            <h3 className="text-meta font-medium text-muted">{group.title}</h3>
            <dl className="flex flex-col">
              {group.rows.map((row) => (
                <div
                  key={row.label}
                  className="flex items-center justify-between gap-4 border-b border-line py-2 last:border-b-0"
                >
                  <dt className="text-body text-ink">{row.label}</dt>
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
