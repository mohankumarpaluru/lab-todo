'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import { Plus } from 'lucide-react'
import { columnStatusDotClass } from '@/lib/workspace/accents'
import { columnTasks } from '@/lib/workspace/board-ops'
import { filterTasks } from '@/lib/workspace/filters'
import type { BoardWithTasks, Task } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'
import { KanbanColumn } from './kanban-column'
import { TaskCardStatic } from './task-card'
import { useWorkspace } from './workspace-provider'

interface DropTarget {
  columnId: string
  index: number
  slot: number
}

interface KanbanBoardProps {
  board: BoardWithTasks
  canEdit: boolean
  canManageBoard: boolean
}

interface ActiveRect {
  top: number
  height: number
}

export function KanbanBoard({ board, canEdit, canManageBoard }: KanbanBoardProps) {
  const { filters, moveTask, createTask, addColumn, openTask, setTaskCompleted, quickAdd } = useWorkspace()

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const scrollerRef = useRef<HTMLDivElement>(null)
  const listRefs = useRef(new Map<string, HTMLDivElement>())
  const columnRefs = useRef(new Map<string, HTMLElement>())
  const dragEndedAt = useRef(0)
  const lastQuickAddTick = useRef(quickAdd.tick)
  const lastPillUpdate = useRef(0)

  const [activeId, setActiveId] = useState<string | null>(null)
  const [dragWidth, setDragWidth] = useState<number | undefined>(undefined)
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null)
  const [addingColumnId, setAddingColumnId] = useState<string | null>(null)
  const [addingColumn, setAddingColumn] = useState(false)
  const [newColumnTitle, setNewColumnTitle] = useState('')
  const [pillColumnId, setPillColumnId] = useState<string>(board.columns[0]?.id ?? '')

  const visibleByColumn = useMemo(() => {
    const visible = filterTasks(board.tasks, filters)
    const map = new Map<string, Task[]>()
    for (const column of board.columns) {
      map.set(
        column.id,
        visible.filter((task) => task.columnId === column.id).sort((a, b) => a.order - b.order),
      )
    }
    return map
  }, [board.tasks, board.columns, filters])

  const activeTask = activeId ? board.tasks.find((task) => task.id === activeId) ?? null : null
  const resolvedPillId = board.columns.some((column) => column.id === pillColumnId)
    ? pillColumnId
    : board.columns[0]?.id ?? ''

  const registerListRef = useCallback((columnId: string, element: HTMLDivElement | null) => {
    if (element) listRefs.current.set(columnId, element)
    else listRefs.current.delete(columnId)
  }, [])

  const registerColumnRef = useCallback((columnId: string, element: HTMLElement | null) => {
    if (element) columnRefs.current.set(columnId, element)
    else columnRefs.current.delete(columnId)
  }, [])

  const scrollToColumn = useCallback((columnId: string) => {
    const scroller = scrollerRef.current
    const element = columnRefs.current.get(columnId)
    if (!scroller || !element) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const left =
      element.getBoundingClientRect().left - scroller.getBoundingClientRect().left + scroller.scrollLeft - 16
    scroller.scrollTo({ left: Math.max(0, left), behavior: reduce ? 'auto' : 'smooth' })
    setPillColumnId(columnId)
  }, [])

  // "N" from the command palette or keyboard shortcut opens the quick-add input.
  useEffect(() => {
    if (quickAdd.tick === lastQuickAddTick.current) return
    lastQuickAddTick.current = quickAdd.tick
    if (!canEdit) return
    const target =
      quickAdd.columnId ?? board.columns.find((column) => !column.isDone)?.id ?? board.columns[0]?.id
    if (!target) return
    setAddingColumnId(target)
    setPillColumnId(target)
    const frame = requestAnimationFrame(() => scrollToColumn(target))
    return () => cancelAnimationFrame(frame)
  }, [quickAdd, canEdit, board.columns, scrollToColumn])

  const collisionDetection = useCallback<CollisionDetection>((args) => {
    const pointerHits = pointerWithin(args)
    if (pointerHits.length > 0) return pointerHits
    return closestCorners(args).slice(0, 1)
  }, [])

  /**
   * Works out which column the pointer is over and where the card would land,
   * from the real on-screen card positions (so filtered-out tasks still map
   * back to the right index in the full column).
   */
  const resolveDrop = useCallback(
    (
      draggedId: string,
      over: DragOverEvent['over'] | DragEndEvent['over'],
      activeRect: ActiveRect | null | undefined,
    ): DropTarget | null => {
      const columnId = (over?.data.current as { columnId?: string } | undefined)?.columnId
      if (!columnId || !activeRect) return null
      const list = listRefs.current.get(columnId)
      if (!list) return null

      const center = activeRect.top + activeRect.height / 2
      const cards = Array.from(list.querySelectorAll<HTMLElement>('[data-task-id]')).filter(
        (element) => element.dataset.taskId !== draggedId,
      )
      let slot = 0
      for (const card of cards) {
        const rect = card.getBoundingClientRect()
        if (rect.top + rect.height / 2 < center) slot += 1
        else break
      }

      const visibleIds = cards.map((card) => card.dataset.taskId as string)
      const fullColumn = columnTasks(board.tasks, columnId, draggedId)
      let index = fullColumn.length
      if (slot === 0) {
        if (visibleIds.length > 0) {
          const at = fullColumn.findIndex((task) => task.id === visibleIds[0])
          index = at >= 0 ? at : fullColumn.length
        }
      } else {
        const anchor = visibleIds[slot - 1]
        const at = anchor ? fullColumn.findIndex((task) => task.id === anchor) : -1
        index = at >= 0 ? at + 1 : fullColumn.length
      }
      return { columnId, index, slot }
    },
    [board.tasks],
  )

  function handleDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id))
    setDragWidth(event.active.rect.current.initial?.width)
    setDropTarget(null)
  }

  function handleDragMove(event: DragMoveEvent | DragOverEvent) {
    const next = resolveDrop(String(event.active.id), event.over, event.active.rect.current.translated)
    setDropTarget((previous) => {
      if (!next) return null
      if (previous && previous.columnId === next.columnId && previous.index === next.index && previous.slot === next.slot) {
        return previous
      }
      return next
    })
  }

  function handleDragEnd(event: DragEndEvent) {
    const draggedId = String(event.active.id)
    dragEndedAt.current = Date.now()
    const target =
      resolveDrop(draggedId, event.over, event.active.rect.current.translated) ?? dropTarget
    setActiveId(null)
    setDragWidth(undefined)
    setDropTarget(null)
    if (!target) return
    const task = board.tasks.find((candidate) => candidate.id === draggedId)
    if (!task) return
    const originIndex = columnTasks(board.tasks, task.columnId).findIndex((candidate) => candidate.id === draggedId)
    if (task.columnId === target.columnId && originIndex === target.index) return
    void moveTask(board.id, draggedId, { columnId: target.columnId, index: target.index })
  }

  function handleDragCancel() {
    dragEndedAt.current = Date.now()
    setActiveId(null)
    setDragWidth(undefined)
    setDropTarget(null)
  }

  const shouldIgnoreClick = useCallback(() => Date.now() - dragEndedAt.current < 250, [])

  function handleScroll() {
    const scroller = scrollerRef.current
    if (!scroller) return
    const now = performance.now()
    if (now - lastPillUpdate.current < 60) return
    lastPillUpdate.current = now
    const edge = scroller.getBoundingClientRect().left + 24
    let closestId = ''
    let closestDistance = Number.POSITIVE_INFINITY
    for (const [columnId, element] of columnRefs.current) {
      const distance = Math.abs(element.getBoundingClientRect().left - edge)
      if (distance < closestDistance) {
        closestDistance = distance
        closestId = columnId
      }
    }
    if (closestId) setPillColumnId((previous) => (previous === closestId ? previous : closestId))
  }

  function handleAddingChange(columnId: string, adding: boolean) {
    setAddingColumnId((previous) => {
      if (adding) return columnId
      return previous === columnId ? null : previous
    })
  }

  async function submitNewColumn() {
    const title = newColumnTitle.trim()
    setAddingColumn(false)
    setNewColumnTitle('')
    if (!title) return
    await addColumn(board.id, title)
  }

  const columnTitle = (columnId: string | undefined) => board.columns.find((column) => column.id === columnId)?.title ?? 'column'
  const titleOf = (id: string | number | undefined) => board.tasks.find((task) => task.id === String(id))?.title ?? 'task'

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="no-scrollbar shrink-0 overflow-x-auto px-4 pb-2 md:hidden">
        <div className="flex w-max gap-1.5" role="tablist" aria-label="Board columns">
          {board.columns.map((column) => {
            const selected = resolvedPillId === column.id
            return (
              <button
                key={column.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => scrollToColumn(column.id)}
                className={cn(
                  'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-meta font-medium transition-colors duration-[120ms]',
                  selected ? 'bg-raised text-ink' : 'text-muted hover:text-ink',
                )}
              >
                <span aria-hidden="true" className={cn('size-1.5 rounded-full', columnStatusDotClass(column))} />
                {column.title}
                <span className="font-mono tabular-nums text-muted">{visibleByColumn.get(column.id)?.length ?? 0}</span>
              </button>
            )
          })}
        </div>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        onDragStart={handleDragStart}
        onDragOver={handleDragMove}
        onDragMove={handleDragMove}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
        accessibility={{
          screenReaderInstructions: {
            draggable:
              'To pick up a task, focus its drag handle and press Space. Use the arrow keys to move between columns and positions, press Space again to drop, or press Escape to cancel.',
          },
          announcements: {
            onDragStart: ({ active }) => `Picked up task ${titleOf(active.id)}.`,
            onDragOver: ({ active, over }) => {
              const columnId = (over?.data.current as { columnId?: string } | undefined)?.columnId
              const position = dropTarget && dropTarget.columnId === columnId ? dropTarget.index + 1 : undefined
              return `Task ${titleOf(active.id)} is over ${columnTitle(columnId)}${position ? `, position ${position}` : ''}.`
            },
            onDragEnd: ({ active, over }) => {
              const columnId = (over?.data.current as { columnId?: string } | undefined)?.columnId
              return columnId
                ? `Dropped task ${titleOf(active.id)} in ${columnTitle(columnId)}.`
                : `Dropped task ${titleOf(active.id)}.`
            },
            onDragCancel: ({ active }) => `Cancelled dragging task ${titleOf(active.id)}.`,
          },
        }}
      >
        <div
          ref={scrollerRef}
          onScroll={handleScroll}
          className="scroll-thin relative flex min-h-0 flex-1 snap-x snap-mandatory gap-4 overflow-x-auto overflow-y-hidden scroll-px-4 pb-1 pl-4 pr-1 md:snap-none md:gap-5 md:scroll-px-6 md:pl-6 md:pr-1"
        >
          {board.columns.map((column, index) => (
            <KanbanColumn
              key={column.id}
              board={board}
              column={column}
              columnIndex={index}
              tasks={visibleByColumn.get(column.id) ?? []}
              canEdit={canEdit}
              canManageBoard={canManageBoard}
              activeId={activeId}
              dropSlot={dropTarget && dropTarget.columnId === column.id ? dropTarget.slot : null}
              shouldIgnoreClick={shouldIgnoreClick}
              registerListRef={registerListRef}
              registerColumnRef={registerColumnRef}
              adding={addingColumnId === column.id}
              onAddingChange={(adding) => handleAddingChange(column.id, adding)}
              onCreateTask={(columnId, input) => {
                void createTask({ boardId: board.id, columnId, ...input })
              }}
              onOpenTask={openTask}
              onToggleComplete={(taskId, completed) => {
                void setTaskCompleted(board.id, taskId, completed)
              }}
            />
          ))}

          {canManageBoard ? (
            <div className="flex h-full shrink-0 snap-start flex-col pt-1">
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
                  className="field h-8 w-[200px] bg-surface text-ui"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setAddingColumn(true)}
                  className="inline-flex h-8 w-[124px] items-center justify-center gap-1.5 rounded-card border border-dashed border-line px-2 text-ui text-muted transition-colors duration-[120ms] hover:border-line-strong hover:text-ink"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  Add column
                </button>
              )}
            </div>
          ) : null}

          {/* Explicit flex spacer: scroll padding alone is ignored at the end of a scroll track in some browsers. */}
          <div aria-hidden="true" className="w-10 shrink-0" />
        </div>

        <DragOverlay dropAnimation={{ duration: 170, easing: 'cubic-bezier(0.2, 0, 0, 1)' }}>
          {activeTask ? (
            <div style={{ width: dragWidth }} className="pointer-events-none origin-center rotate-[1.5deg]">
              <TaskCardStatic task={activeTask} className="shadow-drag" />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  )
}
