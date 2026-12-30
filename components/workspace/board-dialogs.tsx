'use client'

import { useEffect, useId, useState, type FormEvent } from 'react'
import { LoaderCircle } from 'lucide-react'
import { BOARD_ACCENTS, resolveAccent } from '@/lib/workspace/accents'
import { WorkspaceError } from '@/lib/workspace/errors'
import type { BoardAccent, BoardMode } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'
import { Button } from './ui/button'
import { Dialog } from './ui/dialog'
import { Segmented } from './ui/segmented'

interface BoardTitleDialogProps {
  open: boolean
  mode: 'create' | 'rename'
  initialTitle?: string
  initialAccent?: BoardAccent
  initialBoardMode?: BoardMode
  initialHideAdminsFromMembers?: boolean
  adminAssignedTaskCount?: number
  onClose: () => void
  onSubmit: (
    title: string,
    accent: BoardAccent,
    boardMode: BoardMode,
    hideAdminsFromMembers?: boolean,
  ) => Promise<void>
}

export function BoardTitleDialog({
  open,
  mode,
  initialTitle = '',
  initialAccent,
  initialBoardMode = 'individual',
  initialHideAdminsFromMembers = false,
  adminAssignedTaskCount = 0,
  onClose,
  onSubmit,
}: BoardTitleDialogProps) {
  const inputId = useId()
  const accentLabelId = useId()
  const modeLabelId = useId()
  const hideAdminsId = useId()
  const [title, setTitle] = useState(initialTitle)
  const [accent, setAccent] = useState<BoardAccent>(resolveAccent(initialAccent))
  const [boardMode, setBoardMode] = useState<BoardMode>(initialBoardMode)
  const [hideAdmins, setHideAdmins] = useState(initialHideAdminsFromMembers)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) {
      setTitle(initialTitle)
      setAccent(resolveAccent(initialAccent))
      setBoardMode(initialBoardMode)
      setHideAdmins(initialHideAdminsFromMembers)
      setError(null)
      setBusy(false)
    }
  }, [open, initialTitle, initialAccent, initialBoardMode, initialHideAdminsFromMembers])

  const creating = mode === 'create'
  const enablingHideAdmins = !creating && !initialHideAdminsFromMembers && hideAdmins
  const switchingToTeam = !creating && initialBoardMode === 'individual' && boardMode === 'team'
  const switchingToIndividual = !creating && initialBoardMode === 'team' && boardMode === 'individual'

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
      await onSubmit(value, accent, boardMode, creating ? undefined : hideAdmins)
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
      title={creating ? 'New board' : 'Board settings'}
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
        <div className="flex flex-col gap-1.5">
          <span id={modeLabelId} className="text-ui font-medium text-ink">
            Board mode
          </span>
          <Segmented<BoardMode>
            size="sm"
            ariaLabel="Board mode"
            value={boardMode}
            onChange={(next) => {
              if (!busy) setBoardMode(next)
            }}
            options={[
              { value: 'individual', label: 'Individual' },
              { value: 'team', label: 'Team' },
            ]}
          />
          <p className="text-meta text-muted">
            {switchingToTeam
              ? hideAdmins
                ? 'Existing unassigned tasks stay unassigned while admins are hidden.'
                : 'Existing unassigned tasks will be assigned to you.'
              : switchingToIndividual
                ? 'Existing assignments stay saved privately if you switch back later.'
                : boardMode === 'team'
                  ? 'Enables task assignment for owner and editors. Today shows only tasks assigned to you.'
                  : hideAdmins
                    ? 'Personal workflow with admins hidden from non-admin members.'
                    : 'Personal workflow with optional sharing. Tasks auto-assign to the owner.'}
          </p>
        </div>
        {!creating ? (
          <div className="flex flex-col gap-1.5 rounded-[10px] border border-line bg-recessed/50 p-3">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor={hideAdminsId} className="text-ui font-medium text-ink">
                Hide admins from members
              </label>
              <button
                id={hideAdminsId}
                type="button"
                role="switch"
                aria-checked={hideAdmins}
                disabled={busy}
                onClick={() => setHideAdmins((value) => !value)}
                className={cn(
                  'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150 disabled:opacity-50',
                  hideAdmins ? 'border-accent bg-accent' : 'border-line-strong bg-surface',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'size-3.5 rounded-full transition-transform duration-150',
                    hideAdmins ? 'translate-x-[18px] bg-on-accent' : 'translate-x-[2px] bg-muted',
                  )}
                />
              </button>
            </div>
            <p className="text-meta text-muted">
              Hides the owner and any admin from non-admin members across UI, API, and exports. Admins remain non-assignable overseers and are excluded from personal Today views.
            </p>
            {enablingHideAdmins && adminAssignedTaskCount > 0 ? (
              <p role="status" className="text-meta font-medium text-danger">
                {adminAssignedTaskCount} {adminAssignedTaskCount === 1 ? 'task' : 'tasks'} currently assigned to admins will be unassigned on save.
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : null}
            {creating ? 'Create board' : 'Save changes'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
