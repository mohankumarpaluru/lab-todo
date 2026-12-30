'use client'

import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  Trash2,
} from 'lucide-react'
import { columnStatusDotClass, resolveAccent } from '@/lib/workspace/accents'
import { isTeamMode, resolveAssigneeDisplay } from '@/lib/workspace/members'
import { isFilterActive } from '@/lib/workspace/filters'
import {
  computeMoveTarget,
  isColumnCollapsed,
  readCollapsedMap,
  writeCollapsedMap,
  type MobileMoveAction,
} from '@/lib/workspace/mobile-accordion'
import type { BoardWithTasks, Column, Task } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'
import { useFocus } from './focus/focus-provider'
import { QuickAddInput, type QuickTaskInput } from './kanban-column'
import { MobileMoveSheet } from './mobile-move-sheet'
import { TaskMeta, TaskTitle } from './task-card'
import { TaskCheckbox } from './ui/checkbox'
import { ConfirmDialog } from './ui/dialog'
import { Menu } from './ui/floating'
import { RollNumber } from './ui/roll-number'
import { useWorkspace } from './workspace-provider'

interface MobileAccordionCardProps {
  task: Task
  board: BoardWithTasks
  canEdit: boolean
  isDimmed: boolean
  activeSpotlightTag: string | null
  onHoverTag: (tag: string | null) => void
  onClickTag: (tag: string) => void
  onOpenTask: (taskId: string) => void
  onToggleComplete: (taskId: string, completed: boolean) => void
  onOpenMove: (taskId: string, opener: HTMLButtonElement) => void
}

const COMPLETE_SETTLE_MS = 240
const UNCOMPLETE_SETTLE_MS = 150

function MobileAccordionCard({
  task,
  board,
  canEdit,
  isDimmed,
  activeSpotlightTag,
  onHoverTag,
  onClickTag,
  onOpenTask,
  onToggleComplete,
  onOpenMove,
}: MobileAccordionCardProps) {
  const { toggleTodayFocus, users } = useWorkspace()
  const focus = useFocus()
  const assignee = isTeamMode(board) ? resolveAssigneeDisplay(task, board, users) : null
  const [pending, setPending] = useState<boolean | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  const completed = pending ?? task.completed
  const isTimerActive = focus.active && focus.state.attachment?.taskId === task.id

  function handleToggle() {
    if (!canEdit || pending !== null) return
    const target = !task.completed
    setPending(target)
    timer.current = setTimeout(
      () => {
        setPending(null)
        onToggleComplete(task.id, target)
      },
      target ? COMPLETE_SETTLE_MS : UNCOMPLETE_SETTLE_MS,
    )
  }

  function handleFocus(event: ReactMouseEvent<HTMLButtonElement>) {
    event.stopPropagation()
    if (canEdit) {
      focus.startWithTask({
        boardId: task.boardId,
        taskId: task.id,
        title: task.title,
        boardTitle: board.title,
        accent: resolveAccent(board.accent),
        editable: true,
      })
    } else if (focus.state.status !== 'running') {
      // Viewers keep a local-only focus timer (zero API writes).
      focus.start()
    }
    focus.openStage()
  }

  const showFooter = !completed || canEdit

  return (
    <li className="list-none">
      <article
        data-mobile-task-id={task.id}
        data-dimmed={isDimmed ? 'true' : 'false'}
        className={cn(
          'rounded-[10px] border bg-surface transition-opacity duration-150',
          isTimerActive ? 'border-accent/70 ring-1 ring-accent/20' : 'border-line',
          isDimmed && 'opacity-30',
        )}
      >
        <div className="flex items-start pr-2 pt-0.5">
          <div className="flex size-11 shrink-0 items-center justify-center">
            <TaskCheckbox
              checked={completed}
              onToggle={handleToggle}
              label={completed ? `Mark “${task.title}” as not completed` : `Mark “${task.title}” as completed`}
              disabled={!canEdit}
            />
          </div>
          <button
            type="button"
            onClick={() => onOpenTask(task.id)}
            className="flex min-h-[44px] min-w-0 flex-1 items-center py-2 text-left"
          >
            <TaskTitle title={task.title} completed={completed} lines={2} />
          </button>
        </div>

        <div className={cn('pl-5 pr-3 pb-2 transition-opacity duration-200', completed && 'opacity-65')}>
          <TaskMeta
            task={task}
            completed={completed}
            showTodayStar={canEdit}
            assignee={assignee}
            activeSpotlightTag={activeSpotlightTag}
            onHoverTag={onHoverTag}
            onClickTag={onClickTag}
            onToggleTodayFocus={
              canEdit ? () => void toggleTodayFocus(board.id, task.id, !task.isTodayFocus) : undefined
            }
          />
        </div>

        {showFooter ? (
          <div className="flex items-center justify-end gap-2 border-t border-line/60 px-2 py-0.5">
            {!completed ? (
              <button
                type="button"
                onClick={handleFocus}
                aria-label={canEdit ? `Focus on “${task.title}”` : `Start a focus timer for “${task.title}”`}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-[8px] px-3 text-[12px] font-medium text-muted transition-colors hover:bg-raised hover:text-accent"
              >
                <Play className="size-3.5" aria-hidden="true" />
                <span>Focus</span>
              </button>
            ) : null}
            {canEdit ? (
              <button
                type="button"
                data-mobile-move-btn={task.id}
                onClick={(event) => {
                  event.stopPropagation()
                  onOpenMove(task.id, event.currentTarget)
                }}
                aria-label={`Move “${task.title}”`}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-[8px] px-3 text-[12px] font-medium text-muted transition-colors hover:bg-raised hover:text-ink"
              >
                <ArrowUpDown className="size-3.5" aria-hidden="true" />
                <span>Move</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </article>
    </li>
  )
}

function MobileQuickAddSlot({
  columnTitle,
  onCreate,
  onClose,
}: {
  columnTitle: string
  onCreate: (input: QuickTaskInput) => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const frame = requestAnimationFrame(() => {
      el.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' })
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  return (
    <div ref={ref} className="pb-2 pt-1">
      <QuickAddInput columnTitle={columnTitle} onCreate={onCreate} onClose={onClose} />
    </div>
  )
}

interface MobileColumnSectionProps {
  board: BoardWithTasks
  column: Column
  columnIndex: number
  tasks: Task[]
  collapsed: boolean
  adding: boolean
  filtersActive: boolean
  canEdit: boolean
  canManageColumns: boolean
  activeSpotlightTag: string | null
  onHoverTag: (tag: string | null) => void
  onClickTag: (tag: string) => void
  onToggleCollapse: (columnId: string) => void
  onStartAdd: (columnId: string) => void
  onCloseAdd: () => void
  onCreateTask: (columnId: string, input: QuickTaskInput) => void
  onOpenTask: (taskId: string) => void
  onToggleComplete: (taskId: string, completed: boolean) => void
  onOpenMove: (taskId: string, opener: HTMLButtonElement) => void
}

function MobileColumnSection({
  board,
  column,
  columnIndex,
  tasks,
  collapsed,
  adding,
  filtersActive,
  canEdit,
  canManageColumns,
  activeSpotlightTag,
  onHoverTag,
  onClickTag,
  onToggleCollapse,
  onStartAdd,
  onCloseAdd,
  onCreateTask,
  onOpenTask,
  onToggleComplete,
  onOpenMove,
}: MobileColumnSectionProps) {
  const { renameColumn, moveColumn, deleteColumn } = useWorkspace()
  const [renaming, setRenaming] = useState(false)
  const [renameDraft, setRenameDraft] = useState(column.title)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [destination, setDestination] = useState('')
  const renameRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (renaming) {
      renameRef.current?.focus()
      renameRef.current?.select()
    }
  }, [renaming])

  const panelId = `mobile-col-panel-${column.id}`
  const totalInColumn = board.tasks.filter((task) => task.columnId === column.id).length
  const otherColumns = board.columns.filter((candidate) => candidate.id !== column.id)
  const isLast = columnIndex === board.columns.length - 1

  function commitRename() {
    const next = renameDraft.trim()
    setRenaming(false)
    if (next && next !== column.title) {
      void renameColumn(board.id, column.id, next)
    }
  }

  function openDelete() {
    const firstOpen = otherColumns.find((candidate) => !candidate.isDone) ?? otherColumns[0]
    setDestination(firstOpen?.id ?? '')
    setDeleteOpen(true)
  }

  async function confirmDelete() {
    if (totalInColumn > 0 && !destination) return
    setDeleteBusy(true)
    await deleteColumn(board.id, column.id, totalInColumn > 0 ? destination : null)
    setDeleteBusy(false)
    setDeleteOpen(false)
  }

  return (
    <section aria-label={column.title} className="border-b border-line/70 last:border-b-0">
      <div className="eink-opaque sticky-header-surface sticky top-0 z-10 flex min-h-[48px] items-center bg-canvas/95 px-2 backdrop-blur-sm">
        {renaming ? (
          <div className="flex flex-1 items-center px-2 py-1">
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
              className="field h-9 bg-surface text-ui font-semibold"
            />
          </div>
        ) : (
          <>
            <button
              type="button"
              data-mobile-col-toggle={column.id}
              aria-expanded={!collapsed}
              aria-controls={panelId}
              onClick={() => onToggleCollapse(column.id)}
              className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 rounded-[8px] px-2 text-left transition-colors hover:bg-raised/60"
            >
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  'size-4 shrink-0 text-muted transition-transform duration-150 motion-reduce:transition-none',
                  collapsed && '-rotate-90',
                )}
              />
              <span
                aria-hidden="true"
                className={cn('size-2 shrink-0 rounded-full', columnStatusDotClass(column))}
              />
              <span className="truncate text-[14px] font-semibold tracking-tight text-ink">{column.title}</span>
              <span className="shrink-0 font-mono text-[12px] tabular-nums text-muted">
                <RollNumber value={tasks.length} />
              </span>
            </button>

            {canEdit ? (
              <button
                type="button"
                aria-label={`Add task to ${column.title}`}
                onClick={() => onStartAdd(column.id)}
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-[8px] text-muted transition-colors hover:bg-raised hover:text-ink"
              >
                <Plus className="size-4" aria-hidden="true" />
              </button>
            ) : null}

            {canManageColumns ? (
              <Menu
                align="end"
                label={`Column actions for ${column.title}`}
                minWidth={192}
                renderTrigger={(props) => (
                  <button
                    {...props}
                    aria-label={`Column actions for ${column.title}`}
                    className="inline-flex size-11 shrink-0 items-center justify-center rounded-[8px] text-muted transition-colors hover:bg-raised hover:text-ink"
                  >
                    <MoreHorizontal className="size-4" aria-hidden="true" />
                  </button>
                )}
                entries={[
                  {
                    id: 'rename',
                    label: 'Rename',
                    icon: Pencil,
                    onSelect: () => {
                      setRenameDraft(column.title)
                      setRenaming(true)
                    },
                  },
                  {
                    id: 'up',
                    label: 'Move up',
                    icon: ArrowUp,
                    disabled: columnIndex === 0,
                    onSelect: () => void moveColumn(board.id, column.id, -1),
                  },
                  {
                    id: 'down',
                    label: 'Move down',
                    icon: ArrowDown,
                    disabled: isLast,
                    onSelect: () => void moveColumn(board.id, column.id, 1),
                  },
                  { type: 'separator', id: 'mobile-column-sep' },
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
          </>
        )}
      </div>

      <AnimatePresence initial={false}>
        {!collapsed ? (
          <motion.div
            key="content"
            id={panelId}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.1 } }}
            transition={{ duration: 0.14 }}
            className="px-4 pb-3 pt-2"
          >
            {adding && canEdit ? (
              <MobileQuickAddSlot
                columnTitle={column.title}
                onCreate={(input) => onCreateTask(column.id, input)}
                onClose={onCloseAdd}
              />
            ) : null}

            {tasks.length === 0 && !adding ? (
              <p className="py-2 font-mono text-[11px] text-dim">
                {filtersActive ? 'No matching tasks.' : 'No tasks.'}
              </p>
            ) : tasks.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {tasks.map((task) => {
                  const isDimmed = activeSpotlightTag !== null && !task.tags.includes(activeSpotlightTag)
                  return (
                    <MobileAccordionCard
                      key={task.id}
                      task={task}
                      board={board}
                      canEdit={canEdit}
                      isDimmed={isDimmed}
                      activeSpotlightTag={activeSpotlightTag}
                      onHoverTag={onHoverTag}
                      onClickTag={onClickTag}
                      onOpenTask={onOpenTask}
                      onToggleComplete={onToggleComplete}
                      onOpenMove={onOpenMove}
                    />
                  )
                })}
              </ul>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>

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
            <label htmlFor={`mobile-${column.id}-destination`} className="text-ui font-medium text-ink">
              Move tasks to
            </label>
            <div className="relative">
              <select
                id={`mobile-${column.id}-destination`}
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

interface MobileKanbanAccordionProps {
  board: BoardWithTasks
  visibleByColumn: Map<string, Task[]>
  canEdit: boolean
  canManageColumns: boolean
  addingColumnId: string | null
  onAddingColumnChange: (columnId: string | null) => void
  activeSpotlightTag: string | null
  onHoverTag: (tag: string | null) => void
  onClickTag: (tag: string) => void
}

export function MobileKanbanAccordion({
  board,
  visibleByColumn,
  canEdit,
  canManageColumns,
  addingColumnId,
  onAddingColumnChange,
  activeSpotlightTag,
  onHoverTag,
  onClickTag,
}: MobileKanbanAccordionProps) {
  const { filters, moveTask, createTask, addColumn, openTask, setTaskCompleted, pushToast } = useWorkspace()
  const filtersActive = isFilterActive(filters)

  const [collapsedOverrides, setCollapsedOverrides] = useState<Record<string, boolean>>({})
  const [movingTaskId, setMovingTaskId] = useState<string | null>(null)
  const [addingColumn, setAddingColumn] = useState(false)
  const [newColumnTitle, setNewColumnTitle] = useState('')
  const openerRef = useRef<HTMLButtonElement | null>(null)
  const openerColumnIdRef = useRef<string | null>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setCollapsedOverrides(readCollapsedMap(board.id))
    setMovingTaskId(null)
    setAddingColumn(false)
    setNewColumnTitle('')
  }, [board.id])

  // Auto-expand the target column when Quick Add opens on a collapsed section.
  useEffect(() => {
    if (!addingColumnId) return
    const target = board.columns.find((col) => col.id === addingColumnId)
    if (!target) return
    setCollapsedOverrides((prev) => {
      if (!isColumnCollapsed(target, prev)) return prev
      const next = { ...prev, [target.id]: false }
      writeCollapsedMap(board.id, next)
      return next
    })
  }, [addingColumnId, board.columns, board.id])

  const movingTask = movingTaskId ? board.tasks.find((task) => task.id === movingTaskId) ?? null : null

  function toggleCollapse(columnId: string) {
    const column = board.columns.find((col) => col.id === columnId)
    if (!column) return
    setCollapsedOverrides((prev) => {
      const next = { ...prev, [columnId]: !isColumnCollapsed(column, prev) }
      writeCollapsedMap(board.id, next)
      return next
    })
  }

  function handleStartAdd(columnId: string) {
    const column = board.columns.find((col) => col.id === columnId)
    if (column && isColumnCollapsed(column, collapsedOverrides)) {
      const next = { ...collapsedOverrides, [columnId]: false }
      setCollapsedOverrides(next)
      writeCollapsedMap(board.id, next)
    }
    onAddingColumnChange(columnId)
  }

  function handleOpenMove(taskId: string, opener: HTMLButtonElement) {
    const task = board.tasks.find((item) => item.id === taskId)
    openerRef.current = opener
    openerColumnIdRef.current = task?.columnId ?? null
    setMovingTaskId(taskId)
  }

  function focusElement(selector: string, fallbackSelector?: string) {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const root = scrollerRef.current ?? document
        const el =
          root.querySelector<HTMLElement>(selector) ??
          (fallbackSelector ? root.querySelector<HTMLElement>(fallbackSelector) : null)
        el?.focus({ preventScroll: false })
      })
    })
  }

  function handleDismissMove() {
    const opener = openerRef.current
    const fallbackCol = openerColumnIdRef.current
    setMovingTaskId(null)
    requestAnimationFrame(() => {
      if (opener && opener.isConnected) opener.focus({ preventScroll: true })
      else if (fallbackCol) focusElement(`[data-mobile-col-toggle="${fallbackCol}"]`)
    })
  }

  function handleSelectMove(task: Task, action: MobileMoveAction) {
    if (action.type !== 'column' && filtersActive) return
    const target = computeMoveTarget(board.tasks, task.id, action)
    setMovingTaskId(null)
    if (!target) {
      focusElement(`[data-mobile-move-btn="${task.id}"]`, `[data-mobile-col-toggle="${task.columnId}"]`)
      return
    }
    const targetColumn = board.columns.find((col) => col.id === target.columnId)
    const targetCollapsed = targetColumn ? isColumnCollapsed(targetColumn, collapsedOverrides) : false

    void moveTask(board.id, task.id, target)

    if (targetColumn && targetCollapsed) {
      pushToast({ message: `Moved to ${targetColumn.title}` })
      focusElement(`[data-mobile-col-toggle="${targetColumn.id}"]`)
    } else {
      focusElement(`[data-mobile-move-btn="${task.id}"]`, `[data-mobile-col-toggle="${target.columnId}"]`)
    }
  }

  async function submitNewColumn() {
    const title = newColumnTitle.trim()
    setAddingColumn(false)
    setNewColumnTitle('')
    if (!title) return
    await addColumn(board.id, title)
  }

  return (
    <div
      ref={scrollerRef}
      data-mobile-kanban-accordion="true"
      className="scroll-thin min-h-0 flex-1 overflow-y-auto overflow-x-hidden pb-[calc(7rem+env(safe-area-inset-bottom))]"
    >
      {board.columns.map((column, index) => (
        <MobileColumnSection
          key={column.id}
          board={board}
          column={column}
          columnIndex={index}
          tasks={visibleByColumn.get(column.id) ?? []}
          collapsed={isColumnCollapsed(column, collapsedOverrides)}
          adding={addingColumnId === column.id}
          filtersActive={filtersActive}
          canEdit={canEdit}
          canManageColumns={canManageColumns}
          activeSpotlightTag={activeSpotlightTag}
          onHoverTag={onHoverTag}
          onClickTag={onClickTag}
          onToggleCollapse={toggleCollapse}
          onStartAdd={handleStartAdd}
          onCloseAdd={() => onAddingColumnChange(null)}
          onCreateTask={(columnId, input) => {
            void createTask({ boardId: board.id, columnId, ...input })
          }}
          onOpenTask={openTask}
          onToggleComplete={(taskId, completed) => {
            void setTaskCompleted(board.id, taskId, completed)
          }}
          onOpenMove={handleOpenMove}
        />
      ))}

      {canManageColumns ? (
        <div className="px-4 pt-3">
          {addingColumn ? (
            <input
              autoFocus
              value={newColumnTitle}
              onChange={(event) => setNewColumnTitle(event.target.value)}
              onBlur={() => void submitNewColumn()}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.keyCode === 229) return
                if (event.key === 'Enter') {
                  event.preventDefault()
                  void submitNewColumn()
                } else if (event.key === 'Escape') {
                  event.preventDefault()
                  setNewColumnTitle('')
                  setAddingColumn(false)
                }
              }}
              placeholder="Column name"
              aria-label="New column name"
              maxLength={40}
              autoComplete="off"
              className="field min-h-[44px] w-full bg-surface text-ui"
            />
          ) : (
            <button
              type="button"
              onClick={() => setAddingColumn(true)}
              className="lab-press inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[10px] border border-dashed border-line-strong/70 bg-surface/40 px-3 text-ui font-medium text-muted transition-colors duration-[120ms] hover:border-accent/60 hover:text-ink"
            >
              <Plus className="size-4" aria-hidden="true" />
              Add column
            </button>
          )}
        </div>
      ) : null}

      <MobileMoveSheet
        task={canEdit ? movingTask : null}
        allTasks={board.tasks}
        columns={board.columns}
        filtersActive={filtersActive}
        onSelect={handleSelectMove}
        onDismiss={handleDismissMove}
      />
    </div>
  )
}
