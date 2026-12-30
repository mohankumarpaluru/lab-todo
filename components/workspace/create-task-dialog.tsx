'use client'

import { useEffect, useId, useMemo, useState, type FormEvent } from 'react'
import { ChevronDown, LoaderCircle } from 'lucide-react'
import { getAssignableMembers, shouldShowAssigneePicker } from '@/lib/workspace/members'
import { parseQuickCapture } from '@/lib/workspace/quick-capture'
import { PRIORITIES, PRIORITY_LABEL, type Priority, type Task } from '@/lib/workspace/types'
import { QuickCaptureField } from './quick-capture-field'
import { Button } from './ui/button'
import { Dialog } from './ui/dialog'
import { useWorkspace } from './workspace-provider'

interface CreateTaskDialogProps {
  open: boolean
  onClose: () => void
  defaultBoardId?: string | null
  lockBoard?: boolean
  onCreated?: (task: Task, boardId: string) => void
}

function SelectWrap({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative">
      {children}
      <ChevronDown
        className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted"
        aria-hidden="true"
      />
    </div>
  )
}

export function CreateTaskDialog({ open, onClose, defaultBoardId, lockBoard = false, onCreated }: CreateTaskDialogProps) {
  const { boards, board: activeBoard, users, session, createTask } = useWorkspace()
  const titleId = useId()
  const [boardId, setBoardId] = useState('')
  const [columnId, setColumnId] = useState('')
  const [title, setTitle] = useState('')
  const [priority, setPriority] = useState<Priority>('medium')
  const [assigneeId, setAssigneeId] = useState<string>('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const columnsOf = (id: string) => (activeBoard?.id === id ? activeBoard.columns : boards.find((item) => item.id === id)?.columns ?? [])
  const columns = columnsOf(boardId)
  const targetBoard =
    activeBoard?.id === boardId ? activeBoard : boards.find((item) => item.id === boardId) ?? null
  const showAssigneePicker = shouldShowAssigneePicker(targetBoard)
  const assignableMembers = showAssigneePicker && targetBoard ? getAssignableMembers(targetBoard, users) : []
  const parsed = useMemo(() => parseQuickCapture(title), [title])

  useEffect(() => {
    if (!open) return
    const initialBoard = defaultBoardId ?? activeBoard?.id ?? boards[0]?.id ?? ''
    const initialTarget =
      activeBoard?.id === initialBoard ? activeBoard : boards.find((item) => item.id === initialBoard) ?? null
    const list = columnsOf(initialBoard)
    setBoardId(initialBoard)
    setColumnId((list.find((column) => !column.isDone) ?? list[0])?.id ?? '')
    setTitle('')
    setPriority('medium')
    setAssigneeId(initialTarget?.defaultAssigneeId ?? '')
    setError(null)
    setBusy(false)
    // Reset only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  function changeBoard(nextId: string) {
    setBoardId(nextId)
    const nextTarget = activeBoard?.id === nextId ? activeBoard : boards.find((item) => item.id === nextId) ?? null
    setAssigneeId(nextTarget?.defaultAssigneeId ?? '')
    const list = columnsOf(nextId)
    setColumnId((list.find((column) => !column.isDone) ?? list[0])?.id ?? '')
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const value = parseQuickCapture(title).title
    if (!value) {
      setError('Enter a task title.')
      return
    }
    if (!boardId || !columnId) {
      setError('Choose a board and a status.')
      return
    }
    setBusy(true)
    setError(null)
    const created = await createTask({
      boardId,
      columnId,
      title: value,
      priority: parsed.priority ?? priority,
      ...(parsed.tags.length > 0 ? { tags: parsed.tags } : null),
      ...(parsed.dueDate ? { dueDate: parsed.dueDate } : null),
      ...(showAssigneePicker ? { assigneeId: assigneeId || null } : null),
    })
    if (!created) {
      setError('That task could not be created.')
      setBusy(false)
      return
    }
    onCreated?.(created, boardId)
    onClose()
  }

  return (
    <Dialog open={open} onClose={busy ? () => undefined : onClose} title="New task" size="lg">
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={titleId} className="text-ui font-medium text-ink">
            Title
          </label>
          <QuickCaptureField
            id={titleId}
            value={title}
            onChange={(next) => {
              setTitle(next)
              if (error) setError(null)
            }}
            placeholder="What needs doing? Try: Fix pooling !high @tomorrow #infra"
            maxLength={240}
            data-autofocus
            showHint
            aria-invalid={error && !parsed.title ? true : undefined}
            disabled={busy}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1.5fr_1fr_1fr]">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${titleId}-board`} className="text-ui font-medium text-ink">
              Board
            </label>
            <SelectWrap>
              <select
                id={`${titleId}-board`}
                className="field"
                value={boardId}
                onChange={(event) => changeBoard(event.target.value)}
                disabled={busy || lockBoard}
              >
                {boards.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </select>
            </SelectWrap>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${titleId}-status`} className="text-ui font-medium text-ink">
              Status
            </label>
            <SelectWrap>
              <select
                id={`${titleId}-status`}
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
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${titleId}-priority`} className="text-ui font-medium text-ink">
              Priority
            </label>
            <SelectWrap>
              <select
                id={`${titleId}-priority`}
                className="field"
                value={priority}
                onChange={(event) => setPriority(event.target.value as Priority)}
                disabled={busy}
              >
                {PRIORITIES.map((value) => (
                  <option key={value} value={value}>
                    {PRIORITY_LABEL[value]}
                  </option>
                ))}
              </select>
            </SelectWrap>
          </div>
        </div>

        {showAssigneePicker ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${titleId}-assignee`} className="text-ui font-medium text-ink">
              Assignee
            </label>
            <div className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <select
                  id={`${titleId}-assignee`}
                  className="field appearance-none pr-8"
                  value={assigneeId}
                  onChange={(event) => setAssigneeId(event.target.value)}
                  disabled={busy}
                >
                  <option value="">Unassigned</option>
                  {assignableMembers.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.displayName}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted"
                  aria-hidden="true"
                />
              </div>
              {session &&
              assigneeId !== session.id &&
              assignableMembers.some((member) => member.id === session.id) ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 shrink-0"
                  disabled={busy}
                  onClick={() => setAssigneeId(session.id)}
                >
                  Assign to me
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}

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
            Create task
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
