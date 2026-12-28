'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useMotionValue, useTransform, type PanInfo } from 'motion/react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Clock,
  Layers,
  Star,
  Undo2,
  X,
} from 'lucide-react'
import { accentDotClass } from '@/lib/workspace/accents'
import { formatDueDate, todayISO } from '@/lib/workspace/dates'
import { MAX_FOCUS_STARS } from '@/lib/workspace/focus-rhythm'
import { soundEngine } from '@/lib/workspace/sound-engine'
import { computeSnoozeDate, cyclePriority } from '@/lib/workspace/triage'
import { PRIORITY_LABEL, type Priority, type TodayTask } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'
import { Kbd, ChecklistBadge, PriorityMark, TagPill } from './ui/bits'
import { useScrollLock } from './ui/dialog'
import { useWorkspace } from './workspace-provider'

type TriageAction = 'star' | 'snooze' | 'priority' | 'complete'
type ExitDir = 'left' | 'right' | 'up' | 'down'

const FLICK_THRESHOLD_X = 95
const FLICK_THRESHOLD_Y = 85
const VELOCITY_THRESHOLD = 460
const PRIORITY_ORDER: Record<Priority, number> = { high: 0, medium: 1, low: 2 }

interface HistoryEntry {
  task: TodayTask
  action: TriageAction
  undo: () => Promise<void>
}

function isBacklogOrTodo(columnTitle: string): boolean {
  const title = columnTitle.trim().toLowerCase()
  return title === 'backlog' || title === 'todo' || title === 'to do' || title === 'inbox'
}

function triageReason(task: TodayTask, day: string): 'overdue' | 'backlog' | 'unscheduled' {
  if (task.dueDate !== null && task.dueDate < day) return 'overdue'
  if (/backlog/i.test(task.columnTitle)) return 'backlog'
  return 'unscheduled'
}

function triageCandidates(tasks: TodayTask[], day: string): TodayTask[] {
  return tasks
    .filter((task) => {
      if (!task.editable || task.completed || task.isTodayFocus) return false
      const overdue = task.dueDate !== null && task.dueDate < day
      return overdue || isBacklogOrTodo(task.columnTitle) || !task.dueDate
    })
    .sort((a, b) => {
      const aReason = triageReason(a, day)
      const bReason = triageReason(b, day)
      const rank = { overdue: 0, backlog: 1, unscheduled: 2 }
      if (rank[aReason] !== rank[bReason]) return rank[aReason] - rank[bReason]
      const priority = PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]
      if (priority !== 0) return priority
      return a.title.localeCompare(b.title)
    })
}

function readAudioEnabled(): boolean {
  try {
    return window.localStorage.getItem('lab-todo:focus-audio') === 'on'
  } catch {
    return false
  }
}

function TriageTopCard({
  task,
  day,
  exitDir,
  dragDistance,
  onTrigger,
}: {
  task: TodayTask
  day: string
  exitDir: ExitDir | null
  dragDistance: ReturnType<typeof useMotionValue<number>>
  onTrigger: (action: TriageAction) => void
}) {
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const rotate = useTransform(x, [-220, 0, 220], [-10, 0, 10])

  useEffect(() => {
    const sync = () => dragDistance.set(Math.min(1, Math.hypot(x.get(), y.get()) / 150))
    const unsubX = x.on('change', sync)
    const unsubY = y.on('change', sync)
    return () => {
      unsubX()
      unsubY()
      dragDistance.set(0)
    }
  }, [x, y, dragDistance])

  const rightOpacity = useTransform(x, [24, 105], [0, 1])
  const leftOpacity = useTransform(x, [-24, -105], [0, 1])
  const upOpacity = useTransform(y, [-24, -90], [0, 1])
  const downOpacity = useTransform(y, [24, 90], [0, 1])

  const reason = triageReason(task, day)
  const due = task.dueDate ? formatDueDate(task.dueDate) : null

  function handleDragEnd(_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) {
    const absX = Math.abs(info.offset.x)
    const absY = Math.abs(info.offset.y)
    if (absX >= absY) {
      if (info.offset.x > FLICK_THRESHOLD_X || info.velocity.x > VELOCITY_THRESHOLD) onTrigger('star')
      else if (info.offset.x < -FLICK_THRESHOLD_X || info.velocity.x < -VELOCITY_THRESHOLD) onTrigger('snooze')
    } else {
      if (info.offset.y < -FLICK_THRESHOLD_Y || info.velocity.y < -VELOCITY_THRESHOLD) onTrigger('priority')
      else if (info.offset.y > FLICK_THRESHOLD_Y || info.velocity.y > VELOCITY_THRESHOLD) onTrigger('complete')
    }
  }

  const exitVariant =
    exitDir === 'right'
      ? { x: 420, y: -18, rotate: 14, opacity: 0 }
      : exitDir === 'left'
        ? { x: -420, y: -18, rotate: -14, opacity: 0 }
        : exitDir === 'up'
          ? { y: -320, scale: 0.96, opacity: 0 }
          : exitDir === 'down'
            ? { y: 340, scale: 0.94, opacity: 0 }
            : { opacity: 0, scale: 0.96 }

  return (
    <motion.div
      drag
      dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
      dragElastic={0.85}
      onDragEnd={handleDragEnd}
      style={{ x, y, rotate }}
      initial={{ scale: 0.94, y: 18, opacity: 0 }}
      animate={{ scale: 1, y: 0, opacity: 1 }}
      exit={exitVariant}
      transition={{ type: 'spring', stiffness: 420, damping: 30, mass: 0.85 }}
      data-testid="triage-active-card"
      className="relative z-20 flex min-h-[258px] w-full cursor-grab touch-none select-none flex-col justify-between rounded-[16px] border border-line-strong bg-surface p-5 shadow-modal active:cursor-grabbing"
    >
      {/* Directional drag intent stamps */}
      <motion.span
        style={{ opacity: rightOpacity }}
        className="pointer-events-none absolute left-4 top-4 rounded-[6px] border border-accent bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-accent"
      >
        Today’s Focus
      </motion.span>
      <motion.span
        style={{ opacity: leftOpacity }}
        className="pointer-events-none absolute right-4 top-4 rounded-[6px] border border-line-strong bg-raised px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-ink"
      >
        Snooze
      </motion.span>
      <motion.span
        style={{ opacity: upOpacity }}
        className="pointer-events-none absolute left-1/2 top-4 -translate-x-1/2 rounded-[6px] border border-priority-medium bg-raised px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-ink"
      >
        Cycle Priority
      </motion.span>
      <motion.span
        style={{ opacity: downOpacity }}
        className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-[6px] border border-break-accent bg-break-soft px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-break-accent"
      >
        Complete
      </motion.span>

      <div>
        <div className="flex items-center justify-between gap-2 text-[12px]">
          <span className="inline-flex min-w-0 items-center gap-1.5 text-muted">
            <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', accentDotClass(task.boardAccent))} />
            <span className="truncate font-medium">{task.boardTitle}</span>
            <span aria-hidden="true" className="text-dim">
              /
            </span>
            <span className="truncate text-dim">{task.columnTitle}</span>
          </span>
          <span
            className={cn(
              'shrink-0 rounded-[5px] border px-1.5 py-px font-mono text-[10px] uppercase tracking-wider',
              reason === 'overdue'
                ? 'border-danger/40 bg-danger-soft text-danger'
                : 'border-line bg-recessed text-dim',
            )}
          >
            {reason}
          </span>
        </div>

        <h3 className="mt-4 text-[19px] font-semibold leading-snug tracking-tight text-ink text-balance">
          {task.title}
        </h3>

        {task.description.trim() ? (
          <p className="mt-2 line-clamp-3 whitespace-pre-line text-[13px] leading-relaxed text-muted">
            {task.description
              .replace(/^\s*[-*]\s+\[[xX]\]\s*/gm, '☑ ')
              .replace(/^\s*[-*]\s+\[\s\]\s*/gm, '☐ ')
              .replace(/[#*_`]/g, '')
              .trim()}
          </p>
        ) : null}
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-line pt-3.5 text-[12px] text-muted">
        <PriorityMark priority={task.priority} />
        {due ? (
          <span
            className={cn('inline-flex items-center gap-1 font-mono text-[11px] tabular-nums', reason === 'overdue' && 'text-danger')}
          >
            <Clock className="size-3" aria-hidden="true" />
            {due.label}
          </span>
        ) : null}
        <ChecklistBadge description={task.description} />
        {task.tags.slice(0, 3).map((tag) => (
          <TagPill key={tag} tag={tag} />
        ))}
      </div>
    </motion.div>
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
    pushToast,
  } = useWorkspace()
  const [queue, setQueue] = useState<TodayTask[]>([])
  const [total, setTotal] = useState(0)
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [exitDir, setExitDir] = useState<ExitDir | null>(null)
  const dragDistance = useMotionValue(0)
  const peek1Y = useTransform(dragDistance, [0, 1], [14, 2])
  const peek1Scale = useTransform(dragDistance, [0, 1], [0.958, 0.996])
  const peek2Y = useTransform(dragDistance, [0, 1], [28, 14])
  const peek2Scale = useTransform(dragDistance, [0, 1], [0.916, 0.958])
  const panelRef = useRef<HTMLDivElement>(null)
  const wasOpenRef = useRef(false)
  const day = today?.day ?? todayISO()

  useScrollLock(open)

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      const candidates = triageCandidates(today?.attachable ?? [], day)
      setQueue(candidates)
      setTotal(candidates.length)
      setHistory([])
      setExitDir(null)
    }
    wasOpenRef.current = open
  }, [open, today, day])

  useEffect(() => {
    if (!open || queue.length > 0 || history.length > 0 || !today) return
    const candidates = triageCandidates(today.attachable, today.day)
    if (candidates.length > 0) {
      setQueue(candidates)
      setTotal(candidates.length)
    }
  }, [open, today, queue.length, history.length])

  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => panelRef.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(frame)
  }, [open])

  const takeAction = useCallback(
    (action: TriageAction) => {
      const task = queue[0]
      if (!task) return
      soundEngine.playCardFlick(readAudioEnabled())

      if (action === 'priority') {
        const nextPriority = cyclePriority(task.priority)
        void updateTask(task.boardId, task.id, { priority: nextPriority })
        setQueue((prev) =>
          prev.map((item, idx) => (idx === 0 ? { ...item, priority: nextPriority } : item)),
        )
        pushToast({ message: `Priority → ${PRIORITY_LABEL[nextPriority]}`, duration: 1400 })
        return
      }

      if (action === 'star') {
        const openStarred = (today?.tasks ?? []).filter((t) => !t.completed && t.isTodayFocus).length
        if (openStarred >= MAX_FOCUS_STARS) {
          pushToast({
            message: `Today’s Focus holds up to ${MAX_FOCUS_STARS} tasks.`,
            detail: 'Unpin one slot first.',
            duration: 2800,
          })
          return
        }
        setExitDir('right')
        void toggleTodayFocus(task.boardId, task.id, true)
        setQueue((prev) => prev.slice(1))
        setHistory((prev) => [
          ...prev,
          { task, action, undo: () => toggleTodayFocus(task.boardId, task.id, false) },
        ])
        return
      }

      if (action === 'snooze') {
        setExitDir('left')
        const nextDue = computeSnoozeDate(task.dueDate)
        void updateTask(task.boardId, task.id, { dueDate: nextDue })
        setQueue((prev) => prev.slice(1))
        setHistory((prev) => [
          ...prev,
          { task, action, undo: () => updateTask(task.boardId, task.id, { dueDate: task.dueDate }) },
        ])
        return
      }

      setExitDir('down')
      void setTaskCompletedAnywhere(task.boardId, task.id, true)
      setQueue((prev) => prev.slice(1))
      setHistory((prev) => [
        ...prev,
        { task, action, undo: () => setTaskCompletedAnywhere(task.boardId, task.id, false) },
      ])
    },
    [queue, today?.tasks, updateTask, toggleTodayFocus, setTaskCompletedAnywhere, pushToast],
  )

  const undoLast = useCallback(() => {
    const entry = history[history.length - 1]
    if (!entry) return
    setHistory((prev) => prev.slice(0, -1))
    void entry.undo()
    setQueue((prev) => [entry.task, ...prev])
    setExitDir(null)
  }, [history])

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
      if (key === 't' || event.key === 'ArrowRight') {
        event.preventDefault()
        takeAction('star')
      } else if (key === 's' || event.key === 'ArrowLeft') {
        event.preventDefault()
        takeAction('snooze')
      } else if (key === 'p' || event.key === 'ArrowUp') {
        event.preventDefault()
        takeAction('priority')
      } else if (key === 'd' || event.key === 'ArrowDown') {
        event.preventDefault()
        takeAction('complete')
      } else if (key === 'z') {
        event.preventDefault()
        undoLast()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, closeTriage, takeAction, undoLast])

  const current = queue[0] ?? null
  const peek = queue.slice(1, 3)
  const triaged = Math.max(0, total - queue.length)
  const percent = total > 0 ? Math.round((triaged / total) * 100) : 100

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          key="triage-deck"
          role="dialog"
          aria-modal="true"
          aria-label="Rapid-Fire Triage Deck"
          className="fixed inset-0 z-[80] flex items-center justify-center px-4 py-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.14 } }}
        >
          {/* Calm near-opaque blurred backdrop so page content and dock never bleed through */}
          <div
            className="absolute inset-0 bg-canvas/94 backdrop-blur-md"
            aria-hidden="true"
            onClick={closeTriage}
          />

          <motion.div
            ref={panelRef}
            tabIndex={-1}
            initial={{ opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98, transition: { duration: 0.14 } }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="relative flex w-full max-w-[460px] flex-col items-center outline-none"
          >
            {/* Unboxed minimal gallery header + single thin progress hairline */}
            <div className="mb-5 w-full">
              <div className="mb-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Layers className="size-4 text-accent" aria-hidden="true" />
                  <h2 className="text-[14px] font-semibold tracking-tight text-ink">Rapid-Fire Triage</h2>
                </div>
                <div className="flex items-center gap-2.5">
                  <span
                    data-testid="triage-progress-label"
                    className="font-mono text-[12px] tabular-nums text-muted"
                  >
                    {total > 0 ? `${Math.min(triaged, total)} of ${total} triaged` : '0 pending'}
                  </span>
                  <button
                    type="button"
                    onClick={closeTriage}
                    aria-label="Close triage deck"
                    className="lab-press inline-flex size-8 items-center justify-center rounded-[8px] border border-line bg-surface text-muted transition-colors hover:border-line-strong hover:text-ink"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div
                className="h-[3px] w-full overflow-hidden rounded-full bg-raised"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={total}
                aria-valuenow={triaged}
              >
                <motion.div
                  className="h-full rounded-full bg-accent"
                  initial={false}
                  animate={{ width: `${percent}%` }}
                  transition={{ type: 'spring', stiffness: 320, damping: 32 }}
                />
              </div>
            </div>

            {/* Physical peeking 2-card stack (lifts smoothly as top card is dragged) */}
            <div className="relative min-h-[296px] w-full pb-4">
              {peek
                .map((task, idx) => ({ task, depth: idx + 1 }))
                .reverse()
                .map(({ task, depth }) => (
                  <motion.div
                    key={`peek-${task.boardId}-${task.id}`}
                    aria-hidden="true"
                    style={{
                      y: depth === 1 ? peek1Y : peek2Y,
                      scale: depth === 1 ? peek1Scale : peek2Scale,
                      opacity: depth === 1 ? 0.92 : 0.72,
                      zIndex: 10 - depth,
                    }}
                    className="pointer-events-none absolute inset-x-0 top-0 min-h-[258px] rounded-[16px] border border-line-strong bg-raised p-5"
                  >
                    <div className="flex items-center gap-1.5 text-[11px] font-mono text-dim">
                      <span className={cn('size-1.5 rounded-full', accentDotClass(task.boardAccent))} />
                      <span className="truncate">{task.boardTitle}</span>
                    </div>
                  </motion.div>
                ))}

              <AnimatePresence mode="popLayout">
                {current ? (
                  <TriageTopCard
                    key={`${current.boardId}-${current.id}`}
                    task={current}
                    day={day}
                    exitDir={exitDir}
                    dragDistance={dragDistance}
                    onTrigger={takeAction}
                  />
                ) : (
                  <motion.div
                    key="triage-clear"
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="relative z-20 flex min-h-[258px] flex-col items-center justify-center gap-2 rounded-[16px] border border-line-strong bg-surface px-6 text-center shadow-modal"
                  >
                    <span className="inline-flex size-10 items-center justify-center rounded-full border border-line bg-recessed text-break-accent">
                      <Check className="size-5" aria-hidden="true" />
                    </span>
                    <p className="text-title font-semibold text-ink">Backlog clear.</p>
                    <p className="text-ui text-muted">Nothing overdue or waiting for triage.</p>
                    <button
                      type="button"
                      onClick={closeTriage}
                      className="lab-press mt-3 inline-flex h-9 items-center rounded-[9px] bg-accent px-4 text-[13px] font-medium text-on-accent"
                    >
                      Return to workspace
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* 4 standalone uniform keycap buttons + quiet Undo link */}
            {current ? (
              <div className="mt-4 grid w-full grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => takeAction('snooze')}
                  className="lab-press flex flex-col items-center gap-1 rounded-[10px] border border-line bg-surface py-2.5 text-[12px] text-ink transition-colors hover:border-line-strong"
                >
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-dim">
                    <ArrowLeft className="size-3" aria-hidden="true" /> S
                  </span>
                  <span className="font-medium">Snooze</span>
                </button>
                <button
                  type="button"
                  onClick={() => takeAction('priority')}
                  className="lab-press flex flex-col items-center gap-1 rounded-[10px] border border-line bg-surface py-2.5 text-[12px] text-ink transition-colors hover:border-priority-medium/60"
                >
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-dim">
                    <ArrowUp className="size-3" aria-hidden="true" /> P
                  </span>
                  <span className="font-medium">Priority</span>
                </button>
                <button
                  type="button"
                  onClick={() => takeAction('complete')}
                  className="lab-press flex flex-col items-center gap-1 rounded-[10px] border border-line bg-surface py-2.5 text-[12px] text-ink transition-colors hover:border-break-accent/60"
                >
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-dim">
                    <ArrowDown className="size-3" aria-hidden="true" /> D
                  </span>
                  <span className="font-medium">Done</span>
                </button>
                <button
                  type="button"
                  onClick={() => takeAction('star')}
                  className="lab-press flex flex-col items-center gap-1 rounded-[10px] border border-accent/50 bg-accent-soft py-2.5 text-[12px] text-accent transition-colors hover:bg-accent hover:text-on-accent"
                >
                  <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                    T <ArrowRight className="size-3" aria-hidden="true" />
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium">
                    <Star className="size-3" aria-hidden="true" /> Today
                  </span>
                </button>
              </div>
            ) : null}

            <button
              type="button"
              onClick={undoLast}
              disabled={history.length === 0}
              className="lab-press mt-3 inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 font-mono text-[12px] text-muted transition-colors hover:bg-raised hover:text-ink disabled:opacity-40"
            >
              <Undo2 className="size-3.5" aria-hidden="true" />
              Undo
              <Kbd>Z</Kbd>
            </button>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}
