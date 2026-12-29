'use client'

import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowLeft, ArrowRight, ChevronDown, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { columnStatusDotClass } from '@/lib/workspace/accents'
import { parseQuickCapture } from '@/lib/workspace/quick-capture'
import type { BoardWithTasks, Column, Priority, Task } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'
import { QuickCaptureField } from './quick-capture-field'
import { IconButton } from './ui/button'
import { ConfirmDialog } from './ui/dialog'
import { Menu } from './ui/floating'
import { RollNumber } from './ui/roll-number'
import { SortableTaskCard } from './task-card'
import { useWorkspace } from './workspace-provider'

export interface QuickTaskInput {
  title: string
  priority?: Priority
  tags?: string[]
  dueDate?: string
}

interface QuickAddInputProps {
  columnTitle: string
  onCreate: (input: QuickTaskInput) => void
  onClose: () => void
}

export function QuickAddInput({ columnTitle, onCreate, onClose }: QuickAddInputProps) {
  const [value, setValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const parsed = parseQuickCapture(value)

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true })
  }, [])

  function submit() {
    if (!parsed.title) return
    setValue('')
    onCreate({
      title: parsed.title,
      ...(parsed.priority ? { priority: parsed.priority } : null),
      ...(parsed.tags.length > 0 ? { tags: parsed.tags } : null),
      ...(parsed.dueDate ? { dueDate: parsed.dueDate } : null),
    })
  }

  return (
    <QuickCaptureField
      inputRef={inputRef}
      value={value}
      onChange={setValue}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return
        if (event.key === 'Enter') {
          event.preventDefault()
          submit()
        } else if (event.key === 'Escape') {
          event.preventDefault()
          setValue('')
          onClose()
        }
      }}
      onBlur={() => {
        if (parsed.title) submit()
        onClose()
      }}
      placeholder={`Add to ${columnTitle}… !high @tomorrow #tag`}
      aria-label={`New task in ${columnTitle}`}
      maxLength={240}
      autoComplete="off"
      inputClassName="h-9 bg-surface text-ui"
      className="gap-1"
    />
  )
}

interface KanbanColumnProps {
  board: BoardWithTasks
  column: Column
  columnIndex: number
  tasks: Task[]
  canEdit: boolean
  canManageColumns: boolean
  activeId: string | null
  dropSlot: number | null
  lastDroppedTaskId?: string | null
  staggerEnabled?: boolean
  selectedCursorTaskId: string | null
  activeSpotlightTag: string | null
  onHoverTag: (tag: string | null) => void
  onClickTag: (tag: string) => void
  shouldIgnoreClick: () => boolean
  registerListRef: (columnId: string, element: HTMLDivElement | null) => void
  registerColumnRef: (columnId: string, element: HTMLElement | null) => void
  adding: boolean
  onAddingChange: (adding: boolean) => void
  onCreateTask: (columnId: string, input: QuickTaskInput) => void
  onOpenTask: (taskId: string) => void
  onToggleComplete: (taskId: string, completed: boolean) => void
}

export function KanbanColumn({
  board,
  column,
  columnIndex,
  tasks,
  canEdit,
  canManageColumns,
  activeId,
  dropSlot,
  lastDroppedTaskId = null,
  staggerEnabled = false,
  selectedCursorTaskId,
  activeSpotlightTag,
  onHoverTag,
  onClickTag,
  shouldIgnoreClick,
  registerListRef,
  registerColumnRef,
  adding,
  onAddingChange,
  onCreateTask,
  onOpenTask,
  onToggleComplete,
}: KanbanColumnProps) {
  const { renameColumn, moveColumn, deleteColumn } = useWorkspace()
  const { setNodeRef: setDropRef } = useDroppable({
    id: `column:${column.id}`,
    data: { type: 'column', columnId: column.id },
  })
  const [renaming, setRenaming] = useState(false)
  const [renameDraft, setRenameDraft] = useState(column.title)
  const renameRef = useRef<HTMLInputElement>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [destination, setDestination] = useState('')
  const [deleteBusy, setDeleteBusy] = useState(false)

  useEffect(() => {
    if (!renaming) return
    const input = renameRef.current
    if (input) {
      input.focus()
      input.select()
    }
  }, [renaming])

  const otherColumns = board.columns.filter((candidate) => candidate.id !== column.id)
  const totalInColumn = board.tasks.filter((task) => task.columnId === column.id).length
  const nonActive = tasks.filter((task) => task.id !== activeId)
  const slotBeforeId = dropSlot !== null ? (nonActive[dropSlot]?.id ?? 'end') : null
  const isLast = columnIndex >= board.columns.length - 1

  function startRename() {
    setRenameDraft(column.title)
    setRenaming(true)
  }

  function commitRename() {
    const value = renameDraft.trim()
    setRenaming(false)
    if (!value || value === column.title) return
    void renameColumn(board.id, column.id, value)
  }

  function openDelete() {
    const preferred = otherColumns.find((candidate) => !candidate.isDone) ?? otherColumns[0]
    setDestination(preferred?.id ?? '')
    setDeleteOpen(true)
  }

  async function confirmDelete() {
    setDeleteBusy(true)
    await deleteColumn(board.id, column.id, totalInColumn > 0 ? destination : null)
    setDeleteBusy(false)
    setDeleteOpen(false)
  }

  const setListElement = useCallback(
    (element: HTMLDivElement | null) => {
      setDropRef(element)
      registerListRef(column.id, element)
    },
    [setDropRef, registerListRef, column.id],
  )

  const setSectionElement = useCallback(
    (element: HTMLElement | null) => registerColumnRef(column.id, element),
    [registerColumnRef, column.id],
  )

  return (
    <section
      ref={setSectionElement}
      aria-label={column.title}
      className="flex h-auto w-[calc(100vw-52px)] max-w-[330px] shrink-0 snap-start flex-col md:h-full md:w-auto md:min-w-[238px] md:max-w-[380px] md:flex-[1_1_276px]"
    >
      <header
        className={cn(
          'shrink-0 items-center gap-1.5 pl-1 pr-0.5 md:flex md:h-10',
          renaming || canEdit || canManageColumns ? 'flex h-9' : 'hidden',
        )}
      >
        {renaming ? (
          <input
            ref={renameRef}
            value={renameDraft}
            onChange={(event) => setRenameDraft(event.target.value)}
            onBlur={commitRename}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return
              if (event.key === 'Enter') {
                event.preventDefault()
                commitRename()
              } else if (event.key === 'Escape') {
                event.preventDefault()
                setRenaming(false)
              }
            }}
            maxLength={40}
            aria-label={`Rename column ${column.title}`}
            className="h-7 w-full min-w-0 rounded-[6px] border border-accent bg-surface px-2 text-ui font-semibold text-ink outline-none"
          />
        ) : (
          <>
            <h2 className="hidden min-w-0 items-center gap-1.5 text-ui font-semibold leading-5 tracking-[0.01em] text-ink md:flex">
              <span
                aria-hidden="true"
                className={cn('size-1.5 shrink-0 rounded-full', columnStatusDotClass(column))}
              />
              <span className="truncate">{column.title}</span>
            </h2>
            <span className="hidden shrink-0 font-mono text-meta tabular-nums text-muted md:inline">
              <RollNumber value={tasks.length} />
            </span>
            <span className="ml-auto flex shrink-0 items-center">
              {canEdit ? (
                <IconButton size="sm" label={`Add task to ${column.title}`} onClick={() => onAddingChange(true)}>
                  <Plus className="size-4" aria-hidden="true" />
                </IconButton>
              ) : null}
              {canManageColumns ? (
                <Menu
                  align="end"
                  label={`Column actions for ${column.title}`}
                  minWidth={192}
                  renderTrigger={(props) => (
                    <IconButton {...props} size="sm" label={`Column actions for ${column.title}`}>
                      <MoreHorizontal className="size-4" aria-hidden="true" />
                    </IconButton>
                  )}
                  entries={[
                    { id: 'rename', label: 'Rename', icon: Pencil, onSelect: startRename },
                    {
                      id: 'left',
                      label: 'Move left',
                      icon: ArrowLeft,
                      disabled: columnIndex === 0,
                      onSelect: () => void moveColumn(board.id, column.id, -1),
                    },
                    {
                      id: 'right',
                      label: 'Move right',
                      icon: ArrowRight,
                      disabled: isLast,
                      onSelect: () => void moveColumn(board.id, column.id, 1),
                    },
                    { type: 'separator', id: 'column-sep' },
                    {
                      id: 'delete',
                      label: 'Delete column',
                      icon: Trash2,
                      danger: true,
                      disabled: board.columns.length <= 1,
                      onSelect: openDelete,
                    },
                  ]}
                />
              ) : null}
            </span>
          </>
        )}
      </header>

      <div
        ref={setListElement}
        className="scroll-thin relative flex min-h-0 flex-1 flex-col gap-2 pb-28 md:overflow-y-auto md:overscroll-contain"
      >
        <AnimatePresence initial={false}>
          {adding && canEdit ? (
            <motion.div
              key="quick-add"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
            >
              <QuickAddInput
                columnTitle={column.title}
                onCreate={(input) => onCreateTask(column.id, input)}
                onClose={() => onAddingChange(false)}
              />
            </motion.div>
          ) : null}
        </AnimatePresence>

        <SortableContext items={tasks.map((task) => task.id)} strategy={verticalListSortingStrategy}>
          <ul className="flex flex-col gap-2">
            {tasks.map((task, idx) => {
              const isDimmed = activeSpotlightTag !== null && !task.tags.includes(activeSpotlightTag)
              return (
                <Fragment key={task.id}>
                  {slotBeforeId === task.id ? (
                    <li aria-hidden="true" className="pointer-events-none list-none">
                      <span className="block h-[2px] rounded-full bg-accent" />
                    </li>
                  ) : null}
                  <SortableTaskCard
                    task={task}
                    canEdit={canEdit}
                    isFocused={selectedCursorTaskId === task.id}
                    isDimmed={isDimmed}
                    justDropped={lastDroppedTaskId === task.id}
                    staggerIndex={staggerEnabled && idx < 8 ? idx : null}
                    activeSpotlightTag={activeSpotlightTag}
                    onHoverTag={onHoverTag}
                    onClickTag={onClickTag}
                    onOpen={onOpenTask}
                    onToggleComplete={onToggleComplete}
                    shouldIgnoreClick={shouldIgnoreClick}
                  />
                </Fragment>
              )
            })}
            {slotBeforeId === 'end' ? (
              <li aria-hidden="true" className="pointer-events-none list-none">
                <span className="block h-[2px] rounded-full bg-accent" />
              </li>
            ) : null}
          </ul>
        </SortableContext>
      </div>

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={confirmDelete}
        title={`Delete “${column.title}”?`}
        description={
          totalInColumn > 0
            ? `${column.title} has ${totalInColumn} ${totalInColumn === 1 ? 'task' : 'tasks'}. Choose where they should go.`
            : 'This column is empty, so nothing else changes.'
        }
        confirmLabel="Delete column"
        busy={deleteBusy}
        confirmDisabled={totalInColumn > 0 && !destination}
      >
        {totalInColumn > 0 ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${column.id}-destination`} className="text-ui font-medium text-ink">
              Move tasks to
            </label>
            <div className="relative">
              <select
                id={`${column.id}-destination`}
                className="field"
                value={destination}
                onChange={(event) => setDestination(event.target.value)}
              >
                {otherColumns.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.title}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
            </div>
          </div>
        ) : null}
      </ConfirmDialog>
    </section>
  )
}
