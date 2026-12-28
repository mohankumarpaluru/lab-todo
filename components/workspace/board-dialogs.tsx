'use client'

import { useEffect, useId, useState, type FormEvent } from 'react'
import { LoaderCircle } from 'lucide-react'
import { BOARD_ACCENTS, resolveAccent } from '@/lib/workspace/accents'
import { WorkspaceError } from '@/lib/workspace/errors'
import type { BoardAccent } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'
import { Button } from './ui/button'
import { Dialog } from './ui/dialog'

interface BoardTitleDialogProps {
  open: boolean
  mode: 'create' | 'rename'
  initialTitle?: string
  initialAccent?: BoardAccent
  onClose: () => void
  onSubmit: (title: string, accent: BoardAccent) => Promise<void>
}

export function BoardTitleDialog({
  open,
  mode,
  initialTitle = '',
  initialAccent,
  onClose,
  onSubmit,
}: BoardTitleDialogProps) {
  const inputId = useId()
  const accentLabelId = useId()
  const [title, setTitle] = useState(initialTitle)
  const [accent, setAccent] = useState<BoardAccent>(resolveAccent(initialAccent))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) {
      setTitle(initialTitle)
      setAccent(resolveAccent(initialAccent))
      setError(null)
      setBusy(false)
    }
  }, [open, initialTitle, initialAccent])

  const creating = mode === 'create'

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const value = title.trim()
    if (!value) {
      setError('Board title is required.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSubmit(value, accent)
      onClose()
    } catch (caught) {
      setError(caught instanceof WorkspaceError ? caught.message : 'That board could not be saved.')
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onClose={busy ? () => undefined : onClose}
      title={creating ? 'New board' : 'Rename board'}
      description={creating ? 'Starts with Backlog, Todo, In Progress and Done.' : undefined}
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={inputId} className="text-ui font-medium text-ink">
            Board title
          </label>
          <input
            id={inputId}
            className="field"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={80}
            placeholder="e.g. Q2 Data Quality"
            autoComplete="off"
            data-autofocus
            aria-invalid={error ? true : undefined}
            disabled={busy}
          />
          {error ? (
            <p role="alert" className="text-meta text-danger">
              {error}
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5">
          <span id={accentLabelId} className="text-ui font-medium text-ink">
            Accent
          </span>
          <div role="radiogroup" aria-labelledby={accentLabelId} className="flex items-center gap-1.5">
            {BOARD_ACCENTS.map((option) => {
              const selected = option.value === accent
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={option.label}
                  title={option.label}
                  disabled={busy}
                  onClick={() => setAccent(option.value)}
                  className={cn(
                    'inline-flex size-6 items-center justify-center rounded-full border transition-[border-color,transform] duration-[120ms] active:scale-95 disabled:pointer-events-none',
                    selected ? 'border-ink' : 'border-transparent hover:border-line-strong',
                  )}
                >
                  <span className={cn('size-3.5 rounded-full', option.dotClass)} aria-hidden="true" />
                </button>
              )
            })}
            <span className="ml-1 text-meta text-muted">
              {BOARD_ACCENTS.find((option) => option.value === accent)?.label}
            </span>
          </div>
        </div>
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : null}
            {creating ? 'Create board' : 'Save name'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
