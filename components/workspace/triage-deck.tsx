'use client'

import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Flag, Star, Undo2, X } from 'lucide-react'
import { accentDotClass } from '@/lib/workspace/accents'
import { addDays, formatDueDate, parseISODate, toISODate, todayISO } from '@/lib/workspace/dates'
import { PRIORITY_LABEL, type Priority, type TodayTask } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'
import { IconButton } from './ui/button'
import { ChecklistBadge, Kbd, TagPill } from './ui/bits'
import { useScrollLock } from './ui/dialog'
import { useWorkspace } from './workspace-provider'

type TriageAction = 'star' | 'snooze' | 'priority' | 'complete'
type ExitDirection = 'right' | 'left' | 'up' | 'down'

const SPRING = { type: 'spring' as const, stiffness: 460, damping: 36, mass: 0.9 }
const PRIORITY_ORDER: Record<Priority, number> = { high: 0, medium: 1, low: 2 }
const NEXT_PRIORITY: Record<Priority, Priority> = { low: 'medium', medium: 'high', high: 'low' }
const KEY_ACTION: Record<string, TriageAction> = { t: 'star', s: 'snooze', p: 'priority', d: 'complete' }
const EXIT_OFFSET: Record<ExitDirection, { x: number; y: number }> = {
  right: { x: 460, y: 0 },
  left: { x: -460, y: 0 },
  up: { x: 0, y: -420 },
  down: { x: 0, y: 420 },
}

interface HistoryEntry {
  task: TodayTask
  undo: () => Promise<void>
}

function isBacklogOrTodo(columnTitle: string): boolean {
  const title = columnTitle.trim().toLowerCase()
  return title === 'backlog' || title === 'todo' || title === 'to do' || title === 'inbox'
}

/** Overdue tasks plus unstarred Backlog/Todo tasks on boards the member can edit. */
function triageCandidates(tasks: TodayTask[], day: string): TodayTask[] {
  return tasks
    .filter((task) => {
      if (!task.editable || task.completed || task.isTodayFocus) return false
      const overdue = task.dueDate !== null && task.dueDate < day
      return overdue || isBacklogOrTodo(task.columnTitle)
    })
    .sort((a, b) => {
      const aOverdue = a.dueDate !== null && a.dueDate < day ? 1 : 0
      const bOverdue = b.dueDate !== null && b.dueDate < day ? 1 : 0
      if (aOverdue !== bOverdue) return bOverdue - aOverdue
      const priority = PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]
      if (priority !== 0) return priority
      if (a.dueDate !== b.dueDate) {
        if (!a.dueDate) return 1
        if (!b.dueDate) return -1
        return a.dueDate.localeCompare(b.dueDate)
      }
      return a.title.localeCompare(b.title)
    })
}

function snoozeDueDate(dueDate: string | null, day: string): string {
  const base = dueDate && dueDate >= day ? parseISODate(dueDate) : parseISODate(day)
  return toISODate(addDays(base, 3))
}

function TriageCard({ task, day }: { task: TodayTask; day: string }) {
  const due = task.dueDate ? formatDueDate(task.dueDate) : null
  const overdue = due !== null && due.overdue
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex min-w-0 items-center gap-2 text-meta text-muted">
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', accentDotClass(task.boardAccent))} />
          <span className="truncate font-medium text-ink">{task.boardTitle}</span>
        </span>
        <span aria-hidden="true">/</span>
        <span className="truncate">{task.columnTitle}</span>
      </div>

      <h3 className="text-balance text-display font-semibold leading-7 text-ink">{task.title}</h3>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-meta text-muted">
        <span className="inline-flex items-center gap-1">
          <Flag
            className={cn(
              'size-3.5 shrink-0',
              task.priority === 'high'
                ? 'text-priority-high'
                : task.priority === 'medium'
                  ? 'text-priority-medium'
                  : 'text-priority-low',
            )}
            aria-hidden="true"
          />
          {PRIORITY_LABEL[task.priority]}
        </span>
        {due ? (
          <span
            className={cn(
              'inline-flex items-center gap-1 font-mono tabular-nums',
              overdue ? 'text-danger' : 'text-muted',
            )}
            title={due.full}
          >
            {due.label}
            {overdue ? ' · Overdue' : ''}
          </span>
        ) : null}
        <ChecklistBadge description={task.description} />
        {task.isTodayFocus ? (
          <span className="inline-flex items-center gap-1 text-accent">
            <Star className="size-3" fill="currentColor" aria-hidden="true" />
            Today
          </span>
        ) : null}
      </div>

      {task.tags.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {task.tags.slice(0, 4).map((tag) => (
            <TagPill key={tag} tag={tag} />
          ))}
          {task.tags.length > 4 ? <span className="text-meta text-muted">+{task.tags.length - 4}</span> : null}
        </div>
      ) : null}

      <p className="mt-auto font-mono text-meta text-muted">{day}</p>
    </div>
  )
}

export function TriageDeck() {
  const {
    triageOpen: open,
    closeTriage,
    today,
    updateTask,
    toggleTodayFocus,
    setTaskCompletedAnywhere,
  } = useWorkspace()
  const [queue, setQueue] = useState<TodayTask[]>([])
  const [total, setTotal] = useState(0)
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [exitDirection, setExitDirection] = useState<ExitDirection>('right')
  const [lastAction, setLastAction] = useState('')
  const panelRef = useRef<HTMLDivElement>(null)
  const day = today?.day ?? todayISO()

  useScrollLock(open)

  // Snapshot the deck each time the overlay opens.
  useEffect(() => {
    if (!open) return
    const candidates = triageCandidates(today?.attachable ?? [], today?.day ?? todayISO())
    setQueue(candidates)
    setTotal(candidates.length)
    setHistory([])
    setExitDirection('right')
    setLastAction('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // Today may arrive a beat after opening (e.g. launched from the dock); fill the deck once it does.
  useEffect(() => {
    if (!open || queue.length > 0 || history.length > 0 || !today) return
    const candidates = triageCandidates(today.attachable, today.day)
    if (candidates.length === 0) return
    setQueue(candidates)
    setTotal(candidates.length)
  }, [open, today, queue.length, history.length])

  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => panelRef.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(frame)
  }, [open])

  function takeAction(action: TriageAction) {
    const task = queue[0]
    if (!task) return
    setExitDirection(({ star: 'right', snooze: 'left', priority: 'up', complete: 'down' } as const)[action])
    setQueue((previous) => previous.slice(1))

    let undo: () => Promise<void>
    if (action === 'star') {
      void toggleTodayFocus(task.boardId, task.id, true)
      undo = () => toggleTodayFocus(task.boardId, task.id, false)
      setLastAction(`Starred “${task.title}” for today`)
    } else if (action === 'snooze') {
      const next = snoozeDueDate(task.dueDate, day)
      void updateTask(task.boardId, task.id, { dueDate: next })
      undo = () => updateTask(task.boardId, task.id, { dueDate: task.dueDate })
      setLastAction(`Snoozed “${task.title}” to ${formatDueDate(next).label}`)
    } else if (action === 'priority') {
      const next = NEXT_PRIORITY[task.priority]
      void updateTask(task.boardId, task.id, { priority: next })
      undo = () => updateTask(task.boardId, task.id, { priority: task.priority })
      setLastAction(`Priority for “${task.title}” is now ${PRIORITY_LABEL[next]}`)
    } else {
      void setTaskCompletedAnywhere(task.boardId, task.id, true)
      undo = () => setTaskCompletedAnywhere(task.boardId, task.id, false)
      setLastAction(`Completed “${task.title}”`)
    }
    setHistory((previous) => [...previous, { task, undo }])
  }

  function undoLast() {
    const entry = history[history.length - 1]
    if (!entry) return
    setHistory((previous) => previous.slice(0, -1))
    void entry.undo()
    setQueue((previous) => [entry.task, ...previous])
    setLastAction(`Undid the last action for “${entry.task.title}”`)
  }

  const takeActionRef = useRef(takeAction)
  const undoLastRef = useRef(undoLast)
  takeActionRef.current = takeAction
  undoLastRef.current = undoLast

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
      ) {
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        closeTriage()
        return
      }
      const key = event.key.toLowerCase()
      if (KEY_ACTION[key]) {
        event.preventDefault()
        takeActionRef.current(KEY_ACTION[key])
      } else if (key === 'z') {
        event.preventDefault()
        undoLastRef.current()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, closeTriage])

  const current = queue[0] ?? null
  const peek = queue.slice(1, 3)
  const triaged = Math.max(0, total - queue.length)
  const percent = total > 0 ? Math.round((triaged / total) * 100) : 100
  const offset = EXIT_OFFSET[exitDirection]

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          key="triage-deck"
          role="dialog"
          aria-modal="true"
          aria-label="Triage deck"
          className="fixed inset-0 z-[82] flex items-center justify-center px-4 py-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.14 } }}
        >
          <motion.div
            className="absolute inset-0 bg-scrim backdrop-blur-[2px]"
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={closeTriage}
          />

          <motion.div
            ref={panelRef}
            tabIndex={-1}
            className="relative flex w-full max-w-[460px] flex-col gap-4 outline-none"
            initial={{ opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98, transition: { duration: 0.14 } }}
            transition={SPRING}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-baseline gap-2">
                <h2 className="text-title font-semibold text-ink">Triage</h2>
                <span className="font-mono text-meta tabular-nums text-muted">
                  {triaged} of {total} triaged
                </span>
              </div>
              <IconButton label="Close triage deck" onClick={closeTriage} className="bg-surface">
                <X className="size-4" aria-hidden="true" />
              </IconButton>
            </div>

            <div className="h-1 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={triaged} aria-label="Triage progress">
              <motion.div
                className="h-full rounded-full bg-accent"
                initial={false}
                animate={{ width: `${percent}%` }}
                transition={{ type: 'spring', stiffness: 260, damping: 30 }}
              />
            </div>

            <div className="relative h-[248px] w-full">
              {peek
                .map((task, index) => ({ task, depth: index + 1 }))
                .reverse()
                .map(({ task, depth }) => (
                  <div
                    key={`peek-${task.boardId}-${task.id}`}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-dialog border border-line bg-surface shadow-modal"
                    style={{
                      transform: `translateY(${depth * 14}px) scale(${1 - depth * 0.05})`,
                      opacity: 1 - depth * 0.28,
                      zIndex: 10 - depth,
                    }}
                  />
                ))}

              <AnimatePresence initial={false}>
                {current ? (
                  <motion.div
                    key={`${current.boardId}-${current.id}`}
                    drag
                    dragSnapToOrigin
                    dragElastic={0.8}
                    dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
                    dragTransition={{ bounceStiffness: 480, bounceDamping: 34 }}
                    whileDrag={{ scale: 1.03, cursor: 'grabbing' }}
                    onDragEnd={(_, info) => {
                      const distance = Math.max(Math.abs(info.offset.x), Math.abs(info.offset.y))
                      const velocity = Math.max(Math.abs(info.velocity.x), Math.abs(info.velocity.y))
                      if (distance < 88 && velocity < 420) return
                      if (Math.abs(info.offset.x) >= Math.abs(info.offset.y)) {
                        takeActionRef.current(info.offset.x > 0 ? 'star' : 'snooze')
                      } else {
                        takeActionRef.current(info.offset.y < 0 ? 'priority' : 'complete')
                      }
                    }}
                    initial={{ opacity: 0, y: 18, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ x: offset.x, y: offset.y, opacity: 0, transition: { duration: 0.16, ease: [0.2, 0, 0, 1] } }}
                    transition={SPRING}
                    className="absolute inset-0 z-20 cursor-grab touch-none select-none overflow-hidden rounded-dialog border border-line bg-surface p-5 shadow-modal active:cursor-grabbing"
                  >
                    <TriageCard task={current} day={day} />
                  </motion.div>
                ) : (
                  <motion.div
                    key="triage-empty"
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0 }}
                    transition={SPRING}
                    className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 rounded-dialog border border-line bg-surface px-6 text-center shadow-modal"
                  >
                    <span
                      aria-hidden="true"
                      className="inline-flex size-9 items-center justify-center rounded-full border border-line bg-raised text-accent"
                    >
                      <Flag className="size-4" aria-hidden="true" />
                    </span>
                    <p className="text-title font-semibold text-ink">Backlog clear.</p>
                    <p className="text-ui text-muted">Nothing overdue or waiting in Backlog / Todo.</p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="flex flex-col gap-2.5 rounded-dialog border border-line bg-surface px-3.5 py-3">
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 font-mono text-meta text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <Kbd>T</Kbd> <span aria-hidden="true">→</span> <span className="font-sans">Star for today</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Kbd>S</Kbd> <span aria-hidden="true">←</span> <span className="font-sans">Snooze +3d</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Kbd>P</Kbd> <span aria-hidden="true">↑</span> <span className="font-sans">Cycle priority</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Kbd>D</Kbd> <span aria-hidden="true">↓</span> <span className="font-sans">Complete</span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-line pt-2.5">
                <span className="font-sans text-meta text-muted">Drag the card or use the keys</span>
                <button
                  type="button"
                  onClick={undoLast}
                  disabled={history.length === 0}
                  className="inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-meta font-medium text-ink transition-colors duration-[120ms] hover:border-line-strong hover:bg-raised disabled:opacity-45"
                >
                  <Undo2 className="size-3.5" aria-hidden="true" />
                  Undo
                  <Kbd>Z</Kbd>
                </button>
              </div>
            </div>

            <p aria-live="polite" className="sr-only">
              {lastAction}
            </p>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}
