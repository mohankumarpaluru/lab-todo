'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion, useMotionValue, useSpring } from 'motion/react'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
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
import { Plus, X } from 'lucide-react'
import { columnStatusDotClass } from '@/lib/workspace/accents'
import { columnTasks } from '@/lib/workspace/board-ops'
import { filterTasks } from '@/lib/workspace/filters'
import { getKanbanNeighborTaskId } from '@/lib/workspace/kanban-nav'
import type { BoardWithTasks, Task } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'
import { useFocus } from './focus/focus-provider'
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
  const {
    filters,
    moveTask,
    createTask,
    addColumn,
    openTask,
    activeTaskId,
    setTaskCompleted,
    quickAdd,
    cursorTaskId,
    setCursorTaskId,
    echoKey,
    triageOpen,
    shutdownOpen,
    offClock,
  } = useWorkspace()
  const focus = useFocus()

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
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
  const [lastDroppedTaskId, setLastDroppedTaskId] = useState<string | null>(null)
  const [addingColumnId, setAddingColumnId] = useState<string | null>(null)
  const [addingColumn, setAddingColumn] = useState(false)
  const [newColumnTitle, setNewColumnTitle] = useState('')
  const [pillColumnId, setPillColumnId] = useState<string>(board.columns[0]?.id ?? '')
  const [hoveredTag, setHoveredTag] = useState<string | null>(null)
  const [pinnedTag, setPinnedTag] = useState<string | null>(null)

  // Velocity-reactive drag tilt (-4.5deg..+4.5deg) driven purely by motion values (zero React re-renders).
  const rawDragTilt = useMotionValue(0)
  const dragTilt = useSpring(rawDragTilt, { stiffness: 360, damping: 28, mass: 0.5 })
  const lastDragXRef = useRef<number | null>(null)
  const lastDragTimeRef = useRef<number>(0)
  const dropFlashTimerRef = useRef<number | null>(null)

  // Board-switch-only 18ms stagger (runs strictly once per board.id mount/switch; never on add/drag/refresh).
  const [staggerBoardId, setStaggerBoardId] = useState<string | null>(board.id)
  const seenBoardIdsRef = useRef<Set<string>>(new Set([board.id]))
  const currentBoardIdRef = useRef<string>(board.id)

  useEffect(() => {
    const isSwitch = currentBoardIdRef.current !== board.id
    currentBoardIdRef.current = board.id
    if (isSwitch) {
      seenBoardIdsRef.current.add(board.id)
      setStaggerBoardId(board.id)
    }
    const timer = window.setTimeout(() => {
      setStaggerBoardId((curr) => (curr === board.id ? null : curr))
    }, 420)
    return () => window.clearTimeout(timer)
  }, [board.id])

  useEffect(
    () => () => {
      if (dropFlashTimerRef.current !== null) window.clearTimeout(dropFlashTimerRef.current)
    },
    [],
  )

  const activeSpotlightTag = pinnedTag ?? hoveredTag

  const visibleTasks = useMemo(() => filterTasks(board.tasks, filters), [board.tasks, filters])

  const visibleByColumn = useMemo(() => {
    const map = new Map<string, Task[]>()
    for (const column of board.columns) {
      map.set(
        column.id,
        visibleTasks.filter((task) => task.columnId === column.id).sort((a, b) => a.order - b.order),
      )
    }
    return map
  }, [visibleTasks, board.columns])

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

  // Clear pinned spotlight when switching boards.
  useEffect(() => {
    setPinnedTag(null)
    setHoveredTag(null)
  }, [board.id])

  // 2D Gliding Keyboard Cursor (J/K/H/L, Enter, X) & Esc spotlight clear.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
      const target = event.target as HTMLElement | null
      const typing =
        !!target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      if (typing) return
      if (activeTaskId || focus.stageOpen || triageOpen || shutdownOpen || offClock) return
      if (document.querySelector('[role="dialog"]')) return

      if (event.key === 'Escape') {
        if (pinnedTag) {
          event.preventDefault()
          setPinnedTag(null)
          echoKey('Esc', 'Cleared spotlight')
        } else if (cursorTaskId) {
          setCursorTaskId(null)
        }
        return
      }

      const key = event.key.toLowerCase()
      const dir =
        key === 'j'
          ? 'next'
          : key === 'k'
            ? 'prev'
            : key === 'h'
              ? 'left'
              : key === 'l'
                ? 'right'
                : null

      if (dir) {
        event.preventDefault()
        const nextId = getKanbanNeighborTaskId(board.columns, visibleTasks, cursorTaskId, dir)
        if (nextId) {
          setCursorTaskId(nextId)
          echoKey(key.toUpperCase(), dir === 'next' ? 'Next task' : dir === 'prev' ? 'Prev task' : dir === 'left' ? 'Left col' : 'Right col')
          const el = document.querySelector<HTMLElement>(`[data-task-id="${nextId}"]`)
          el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        }
        return
      }

      if (!cursorTaskId) return
      if (event.key === 'Enter') {
        event.preventDefault()
        openTask(cursorTaskId)
        echoKey('↵', 'Open task')
      } else if (key === 'x' && canEdit) {
        event.preventDefault()
        const task = board.tasks.find((item) => item.id === cursorTaskId)
        if (task) {
          void setTaskCompleted(board.id, task.id, !task.completed)
          echoKey('X', task.completed ? 'Reopened' : 'Completed')
        }
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [
    board.id,
    board.columns,
    board.tasks,
    visibleTasks,
    cursorTaskId,
    setCursorTaskId,
    openTask,
    setTaskCompleted,
    canEdit,
    activeTaskId,
    focus.stageOpen,
    triageOpen,
    shutdownOpen,
    offClock,
    pinnedTag,
    echoKey,
  ])

  const handleClickTag = useCallback((tag: string) => {
    setPinnedTag((prev) => (prev === tag ? null : tag))
  }, [])

  const collisionDetection = useCallback<CollisionDetection>((args) => {
    const pointerHits = pointerWithin(args)
    if (pointerHits.length > 0) return pointerHits
    return closestCorners(args).slice(0, 1)
  }, [])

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
    lastDragXRef.current = event.active.rect.current.translated?.left ?? null
    lastDragTimeRef.current = performance.now()
    rawDragTilt.set(0)
  }

  function handleDragMove(event: DragMoveEvent | DragOverEvent) {
    const left = event.active.rect.current.translated?.left
    const now = performance.now()
    if (typeof left === 'number' && lastDragXRef.current !== null) {
      const dt = Math.max(8, now - lastDragTimeRef.current)
      const vx = ((left - lastDragXRef.current) / dt) * 16
      rawDragTilt.set(Math.max(-4.5, Math.min(4.5, vx * 0.45)))
    }
    if (typeof left === 'number') {
      lastDragXRef.current = left
      lastDragTimeRef.current = now
    }

    const next = resolveDrop(String(event.active.id), event.over, event.active.rect.current.translated)
    setDropTarget((previous) => {
      if (!next) return null
      if (
        previous &&
        previous.columnId === next.columnId &&
        previous.index === next.index &&
        previous.slot === next.slot
      ) {
        return previous
      }
      return next
    })
  }

  function handleDragEnd(event: DragEndEvent) {
    const draggedId = String(event.active.id)
    dragEndedAt.current = Date.now()
    const target = resolveDrop(draggedId, event.over, event.active.rect.current.translated) ?? dropTarget
    setActiveId(null)
    setDragWidth(undefined)
    setDropTarget(null)
    lastDragXRef.current = null
    rawDragTilt.set(0)
    if (!target) return
    const task = board.tasks.find((candidate) => candidate.id === draggedId)
    if (!task) return
    const originIndex = columnTasks(board.tasks, task.columnId).findIndex((candidate) => candidate.id === draggedId)
    if (task.columnId === target.columnId && originIndex === target.index) return
    setLastDroppedTaskId(draggedId)
    if (dropFlashTimerRef.current !== null) window.clearTimeout(dropFlashTimerRef.current)
    dropFlashTimerRef.current = window.setTimeout(() => setLastDroppedTaskId(null), 460)
    void moveTask(board.id, draggedId, { columnId: target.columnId, index: target.index })
  }

  function handleDragCancel() {
    dragEndedAt.current = Date.now()
    setActiveId(null)
    setDragWidth(undefined)
    setDropTarget(null)
    lastDragXRef.current = null
    rawDragTilt.set(0)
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

  const columnTitle = (columnId: string | undefined) =>
    board.columns.find((column) => column.id === columnId)?.title ?? 'column'
  const titleOf = (id: string | number | undefined) =>
    board.tasks.find((task) => task.id === String(id))?.title ?? 'task'

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Pinned Light Table tag spotlight strip */}
      {pinnedTag ? (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line bg-recessed/70 px-4 py-1.5 sm:px-6">
          <div className="flex items-center gap-2 font-mono text-[11px] text-ink">
            <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
            <span>
              Spotlight: <strong className="text-accent">#{pinnedTag}</strong>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setPinnedTag(null)}
            className="inline-flex h-6 items-center gap-1 rounded-[5px] border border-line bg-surface px-2 font-mono text-[11px] text-muted transition-colors hover:border-line-strong hover:text-ink"
          >
            <X className="size-3" aria-hidden="true" />
            Clear
          </button>
        </div>
      ) : null}

      {/* Mobile column quick-jump pills */}
      <div className="no-scrollbar shrink-0 overflow-x-auto px-4 pb-2 pt-2 md:hidden">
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
                  'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-meta font-medium transition-colors duration-[120ms]',
                  selected ? 'border-line-strong bg-raised text-ink' : 'border-transparent text-muted hover:text-ink',
                )}
              >
                <span aria-hidden="true" className={cn('size-1.5 rounded-full', columnStatusDotClass(column))} />
                {column.title}
                <span className="font-mono tabular-nums text-dim">{visibleByColumn.get(column.id)?.length ?? 0}</span>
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
          className="scroll-thin relative flex min-h-0 flex-1 snap-x snap-mandatory gap-4 overflow-x-auto overflow-y-auto scroll-px-4 pb-1 pl-4 pr-6 pt-2 md:snap-none md:gap-5 md:overflow-y-hidden md:scroll-px-6 md:pl-6 md:pr-6"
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
              lastDroppedTaskId={lastDroppedTaskId}
              staggerEnabled={staggerBoardId === board.id}
              selectedCursorTaskId={cursorTaskId}
              activeSpotlightTag={activeSpotlightTag}
              onHoverTag={setHoveredTag}
              onClickTag={handleClickTag}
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
                  className="lab-press inline-flex h-8 w-[132px] items-center justify-center gap-1.5 rounded-[10px] border border-dashed border-line-strong/70 bg-surface/40 px-2.5 text-ui text-muted transition-colors duration-[120ms] hover:border-accent/60 hover:text-ink"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  Add column
                </button>
              )}
            </div>
          ) : null}

        </div>

        <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.2, 0, 0, 1)' }}>
          {activeTask ? (
            <motion.div
              style={{ width: dragWidth, rotate: dragTilt }}
              className="pointer-events-none origin-center"
            >
              <TaskCardStatic task={activeTask} className="shadow-drag" />
            </motion.div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  )
}
