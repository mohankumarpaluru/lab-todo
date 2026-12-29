'use client'

import { useEffect, useId, useMemo, useState, type FormEvent } from 'react'
import { ChevronDown, LoaderCircle } from 'lucide-react'
import { parseQuickCapture } from '@/lib/workspace/quick-capture'
import { PRIORITY_LABEL, type BoardSummary } from '@/lib/workspace/types'
import { QuickCaptureField } from './quick-capture-field'
import { Button } from './ui/button'
import { Dialog } from './ui/dialog'
import { useWorkspace } from './workspace-provider'

interface QuickCaptureDialogProps {
  open: boolean
  onClose: () => void
  /** Preselects a board when capture is opened from inside one. */
  defaultBoardId?: string | null
  /** Optional text pre-filled from PWA share_target or shortcut. */
  initialText?: string
}

function editableBoards(boards: BoardSummary[]): BoardSummary[] {
  return boards.filter((board) => board.access === 'owner' || board.access === 'editor')
}

function defaultColumnId(board: BoardSummary | undefined): string {
  if (!board) return ''
  return (board.columns.find((column) => !column.isDone) ?? board.columns[0])?.id ?? ''
}

function SelectWrap({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative min-w-0">
      {children}
      <ChevronDown
        className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted"
        aria-hidden="true"
      />
    </div>
  )
}

/**
 * Dock capture surface: natural-language input that lands a task on any board
 * the member can edit, stripping `!priority`, `@due` and `#tag` tokens.
 */
export function QuickCaptureDialog({ open, onClose, defaultBoardId, initialText = '' }: QuickCaptureDialogProps) {
  const { boards, board: activeBoard, createTask, pushToast } = useWorkspace()
  const fieldId = useId()
  const [value, setValue] = useState('')
  const [boardId, setBoardId] = useState('')
  const [columnId, setColumnId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const options = useMemo(() => editableBoards(boards), [boards])
  const parsed = useMemo(() => parseQuickCapture(value), [value])
  const selectedBoard = options.find((item) => item.id === boardId) ?? options[0]
  const columns = selectedBoard?.columns ?? []

  useEffect(() => {
    if (!open) return
    const preferred = options.find((item) => item.id === defaultBoardId) ?? options.find((item) => item.id === activeBoard?.id) ?? options[0]
    setValue(initialText.slice(0, 240))
    setBoardId(preferred?.id ?? '')
    setColumnId(defaultColumnId(preferred))
    setError(null)
    setBusy(false)
    // Reset only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialText])

  function changeBoard(nextId: string) {
    const next = options.find((item) => item.id === nextId)
    setBoardId(nextId)
    setColumnId(defaultColumnId(next))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    if (!parsed.title) {
      setError('Add a short title — tokens alone aren’t a task.')
      return
    }
    if (!selectedBoard || !columnId) {
      setError('Choose a board and a status.')
      return
    }
    setBusy(true)
    setError(null)
    const created = await createTask({
      boardId: selectedBoard.id,
      columnId,
      title: parsed.title,
      priority: parsed.priority ?? 'medium',
      ...(parsed.tags.length > 0 ? { tags: parsed.tags } : null),
      ...(parsed.dueDate ? { dueDate: parsed.dueDate } : null),
    })
    if (!created) {
      setError('That task could not be captured.')
      setBusy(false)
      return
    }
    pushToast({ message: `Captured “${created.title}”`, detail: `${selectedBoard.title} · ${PRIORITY_LABEL[created.priority]}` })
    onClose()
  }

  return (
    <Dialog
      open={open}
      onClose={busy ? () => undefined : onClose}
      title="Quick capture"
      description="Type naturally — inline tokens become structure."
      size="md"
    >
      {options.length === 0 ? (
        <p className="text-ui text-muted">You don’t have edit access to any board yet.</p>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor={fieldId} className="text-ui font-medium text-ink">
              Task
            </label>
            <QuickCaptureField
              id={fieldId}
              value={value}
              onChange={(next) => {
                setValue(next)
                setError(null)
              }}
              placeholder="Fix pooling !high @tomorrow #infra"
              maxLength={240}
              data-autofocus
              showHint
              disabled={busy}
              aria-invalid={error && !parsed.title ? true : undefined}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor={`${fieldId}-board`} className="text-ui font-medium text-ink">
                Board
              </label>
              <SelectWrap>
                <select
                  id={`${fieldId}-board`}
                  className="field"
                  value={selectedBoard?.id ?? ''}
                  onChange={(event) => changeBoard(event.target.value)}
                  disabled={busy}
                >
                  {options.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
              </SelectWrap>
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor={`${fieldId}-status`} className="text-ui font-medium text-ink">
                Status
              </label>
              <SelectWrap>
                <select
                  id={`${fieldId}-status`}
                  className="field"
                  value={columnId}
                  onChange={(event) => setColumnId(event.target.value)}
                  disabled={busy}
                >
                  {columns.map((column) => (
                    <option key={column.id} value={column.id}>
                      {column.title}
                    </option>
                  ))}
                </select>
              </SelectWrap>
            </div>
          </div>

          <p className="text-meta text-muted">
            <span className="text-ink">{parsed.title || 'Untitled'}</span>
            {parsed.priority ? ` · ${PRIORITY_LABEL[parsed.priority]} priority` : ''}
            {parsed.dueDate ? ` · due ${parsed.dueDate}` : ''}
            {parsed.tags.length > 0 ? ` · ${parsed.tags.map((tag) => `#${tag}`).join(' ')}` : ''}
          </p>

          {error ? (
            <p role="alert" className="text-ui text-danger">
              {error}
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : null}
              Capture task
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  )
}
