'use client'

import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { motion } from 'motion/react'
import { Check, GripVertical, Play, Star } from 'lucide-react'
import { resolveAccent } from '@/lib/workspace/accents'
import { formatDueDate, formatDuration } from '@/lib/workspace/dates'
import { formatAssigneeOptionLabel, isTeamMode, resolveAssigneeDisplay, type ResolvedAssignee } from '@/lib/workspace/members'
import type { Task } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'
import { useFocus } from './focus/focus-provider'
import { ChecklistBadge, Initials, PriorityMark, TagPill } from './ui/bits'
import { TaskCheckbox } from './ui/checkbox'
import { useWorkspace } from './workspace-provider'

export function FocusBadges({ task }: { task: Task }) {
  const pomodoros = task.pomodoroCount ?? 0
  const spent = task.timeSpentSeconds ?? 0
  if (pomodoros === 0 && spent === 0) return null
  const label = [pomodoros > 0 ? `${pomodoros}×` : null, spent > 0 ? formatDuration(spent) : null]
    .filter(Boolean)
    .join(' · ')
  return (
    <span
      className="inline-flex shrink-0 items-center font-mono text-[11px] tabular-nums text-muted"
      title={`${label} focused`}
    >
      {label}
    </span>
  )
}

interface TaskTitleProps {
  title: string
  completed: boolean
  animate?: boolean
  lines?: 1 | 2
}

export function TaskTitle({ title, completed, animate = true, lines = 1 }: TaskTitleProps) {
  const multiline = lines === 2
  if (multiline) {
    return (
      <span className="relative block max-w-full align-top">
        <span
          className={cn(
            'task-title-strike line-clamp-2 text-[13px] font-medium leading-[1.4]',
            completed ? 'text-muted' : 'text-ink',
          )}
          data-completed={completed ? 'true' : 'false'}
        >
          {title}
        </span>
        {completed ? <span className="sr-only"> (completed)</span> : null}
      </span>
    )
  }

  return (
    <span className="relative inline-block max-w-full align-top">
      <span
        className={cn(
          'block truncate text-[13px] font-medium leading-5 transition-colors duration-200',
          completed ? 'text-muted' : 'text-ink',
        )}
      >
        {title}
      </span>
      {animate ? (
        <motion.span
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-1/2 h-px w-full origin-left bg-muted"
          initial={false}
          animate={{ scaleX: completed ? 1 : 0 }}
          transition={{ duration: 0.24, ease: [0.25, 1, 0.5, 1] }}
        />
      ) : completed ? (
        <span aria-hidden="true" className="pointer-events-none absolute left-0 top-1/2 h-px w-full bg-muted" />
      ) : null}
      {completed ? <span className="sr-only"> (completed)</span> : null}
    </span>
  )
}

interface TaskMetaProps {
  task: Task
  completed: boolean
  onToggleTodayFocus?: () => void
  showTodayStar?: boolean
  assignee?: ResolvedAssignee | null
  activeSpotlightTag?: string | null
  onHoverTag?: (tag: string | null) => void
  onClickTag?: (tag: string) => void
}

export function TaskMeta({
  task,
  completed,
  onToggleTodayFocus,
  showTodayStar = false,
  assignee = null,
  activeSpotlightTag = null,
  onHoverTag,
  onClickTag,
}: TaskMetaProps) {
  const due = task.dueDate ? formatDueDate(task.dueDate) : null
  const overdue = due !== null && due.overdue && !completed
  const extraTags = task.tags.length - 2

  return (
    <div className="mt-1.5 pl-6">
      <div className="flex min-w-0 items-center gap-x-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <PriorityMark priority={task.priority} />
          {due ? (
            <span
              className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums text-muted"
              title={overdue ? `${due.full} · Overdue` : due.full}
            >
              <span className={cn('shrink-0 whitespace-nowrap', overdue && 'text-danger')}>{due.label}</span>
              {overdue ? (
                <span className="inline-flex h-4 shrink-0 items-center rounded-[4px] bg-danger-soft px-1 font-sans text-[10px] font-medium leading-none text-danger">
                  Overdue
                </span>
              ) : null}
            </span>
          ) : null}
          <ChecklistBadge description={task.description} />
          <FocusBadges task={task} />
        </div>
        {assignee ? (
          <span
            className="inline-flex shrink-0 items-center"
            title={`Assigned to ${formatAssigneeOptionLabel(assignee)}`}
            aria-label={`Assigned to ${formatAssigneeOptionLabel(assignee)}`}
          >
            <Initials name={assignee.displayName} className="size-5 text-[9px]" />
          </span>
        ) : null}
        {showTodayStar && onToggleTodayFocus ? (
          <button
            type="button"
            aria-pressed={task.isTodayFocus === true}
            aria-label={task.isTodayFocus ? `Remove “${task.title}” from today` : `Star “${task.title}” for today`}
            title={task.isTodayFocus ? 'In today’s focus' : 'Star for today'}
            onClick={(event) => {
              event.stopPropagation()
              onToggleTodayFocus()
            }}
            onPointerDown={(event) => event.stopPropagation()}
            className={cn(
              'pointer-events-auto -my-1 ml-auto inline-flex size-5 shrink-0 items-center justify-center rounded-[4px] transition-colors duration-[120ms] hover:bg-raised',
              task.isTodayFocus ? 'text-accent' : 'text-muted hover:text-ink',
            )}
          >
            <Star className="size-3.5" fill={task.isTodayFocus ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {task.tags.length > 0 ? (
        <div className="pointer-events-auto relative z-[2] mt-1.5 flex min-w-0 items-center gap-1.5">
          {task.tags.slice(0, 2).map((tag) => (
            <TagPill
              key={tag}
              tag={tag}
              active={activeSpotlightTag === tag}
              onMouseEnter={onHoverTag ? () => onHoverTag(tag) : undefined}
              onMouseLeave={onHoverTag ? () => onHoverTag(null) : undefined}
              onClick={onClickTag ? () => onClickTag(tag) : undefined}
            />
          ))}
          {extraTags > 0 ? (
            <span
              className="shrink-0 font-mono text-[11px] text-dim"
              title={task.tags.slice(2).map((tag) => `#${tag}`).join(' ')}
            >
              +{extraTags}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export function TaskCardStatic({ task, className }: { task: Task; className?: string }) {
  return (
    <div
      className={cn(
        'lab-surface-card rounded-[10px] border border-accent/60 bg-surface px-3 py-2.5',
        className,
      )}
    >
      <div className="flex items-start gap-2">
        <span
          aria-hidden="true"
          className={cn(
            'mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-[5px] border',
            task.completed ? 'border-accent bg-accent text-on-accent' : 'border-line-strong',
          )}
        >
          {task.completed ? <Check className="size-3" strokeWidth={2.4} /> : null}
        </span>
        <TaskTitle title={task.title} completed={task.completed} animate={false} lines={2} />
      </div>
      <TaskMeta task={task} completed={task.completed} />
    </div>
  )
}

interface SortableTaskCardProps {
  task: Task
  canEdit: boolean
  isFocused?: boolean
  isDimmed?: boolean
  justDropped?: boolean
  staggerIndex?: number | null
  activeSpotlightTag?: string | null
  onHoverTag?: (tag: string | null) => void
  onClickTag?: (tag: string) => void
  onOpen: (taskId: string) => void
  onToggleComplete: (taskId: string, completed: boolean) => void
  shouldIgnoreClick: () => boolean
}

const COMPLETE_SETTLE_MS = 240
const UNCOMPLETE_SETTLE_MS = 150

export function SortableTaskCard({
  task,
  canEdit,
  isFocused = false,
  isDimmed = false,
  justDropped = false,
  staggerIndex = null,
  activeSpotlightTag = null,
  onHoverTag,
  onClickTag,
  onOpen,
  onToggleComplete,
  shouldIgnoreClick,
}: SortableTaskCardProps) {
  const { attributes, listeners, setNodeRef, isDragging } = useSortable({
    id: task.id,
    data: { type: 'task', columnId: task.columnId },
    disabled: !canEdit,
  })
  const { board, toggleTodayFocus, users } = useWorkspace()
  const focus = useFocus()
  const assignee = isTeamMode(board) ? resolveAssigneeDisplay(task, board, users) : null
  const [pending, setPending] = useState<boolean | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pointerDown = listeners?.onPointerDown as ((event: ReactPointerEvent) => void) | undefined
  const keyDown = listeners?.onKeyDown as ((event: React.KeyboardEvent) => void) | undefined

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  const completed = pending ?? task.completed
  const isTimerActive = focus.active && focus.state.attachment?.taskId === task.id

  function handleFocus(event: ReactMouseEvent<HTMLButtonElement>) {
    event.stopPropagation()
    if (canEdit) {
      focus.startWithTask({
        boardId: task.boardId,
        taskId: task.id,
        title: task.title,
        boardTitle: board?.title ?? 'Board',
        accent: resolveAccent(board?.accent),
        editable: true,
      })
    } else if (focus.state.status !== 'running') {
      focus.start()
    }
    focus.openStage()
  }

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

  function handleCardPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'mouse') return
    const rect = event.currentTarget.getBoundingClientRect()
    event.currentTarget.style.setProperty('--spot-x', `${event.clientX - rect.left}px`)
    event.currentTarget.style.setProperty('--spot-y', `${event.clientY - rect.top}px`)
  }

  return (
    <motion.li
      ref={setNodeRef}
      layout="position"
      initial={staggerIndex !== null ? { opacity: 0, y: 8 } : false}
      animate={
        justDropped
          ? { opacity: isDragging ? 0 : isDimmed ? 0.25 : 1, y: 0, scale: [1.028, 1] }
          : { opacity: isDragging ? 0 : isDimmed ? 0.25 : 1, y: 0, scale: 1 }
      }
      transition={{
        layout: { type: 'spring', stiffness: 520, damping: 42, mass: 0.7 },
        opacity: { duration: 0.18, delay: staggerIndex !== null ? staggerIndex * 0.018 : 0 },
        y: { duration: 0.2, delay: staggerIndex !== null ? staggerIndex * 0.018 : 0, ease: [0.22, 1, 0.36, 1] },
        scale: justDropped ? { type: 'spring', stiffness: 540, damping: 24 } : { duration: 0.12 },
      }}
      data-task-id={task.id}
      data-dimmed={isDimmed ? 'true' : 'false'}
      data-cursor-focused={isFocused ? 'true' : 'false'}
      className={cn('group relative list-none', isDragging && 'z-10')}
    >
      <div
        onPointerMove={handleCardPointerMove}
        onPointerDown={(event) => {
          if (!canEdit || event.pointerType !== 'mouse' || event.button !== 0) return
          pointerDown?.(event)
        }}
        className={cn(
          'lab-surface-card relative rounded-[10px] border bg-surface hover:border-line-strong',
          isTimerActive ? 'border-accent/70 ring-1 ring-accent/20' : 'border-line',
        )}
      >
        <span
          aria-hidden="true"
          className="tile-spotlight pointer-events-none absolute inset-0 rounded-[9px] opacity-0 transition-opacity duration-200 group-hover:opacity-100"
        />
        {justDropped ? (
          <span
            aria-hidden="true"
            className="drop-flash-ring pointer-events-none absolute inset-0 z-[3] rounded-[10px] border border-accent"
          />
        ) : null}
        {/* Gliding keyboard cursor selection frame (J/K/H/L) */}
        {isFocused && !isDragging ? (
          <motion.div
            layoutId="kanban-cursor-frame"
            transition={{ type: 'spring', stiffness: 520, damping: 38 }}
            aria-hidden="true"
            className="pointer-events-none absolute -inset-[2px] z-[3] rounded-[12px] border-[1.5px] border-accent"
            style={{ boxShadow: '0 0 0 3px var(--accent-soft)' }}
          />
        ) : null}

        <button
          type="button"
          onClick={() => {
            if (shouldIgnoreClick()) return
            onOpen(task.id)
          }}
          aria-label={`Open task: ${task.title}`}
          className="absolute inset-0 z-0 rounded-[9px]"
        />

        <div className="pointer-events-none relative z-[1] flex items-start gap-2.5 px-3 py-2.5">
          <span className="pointer-events-auto mt-0.5">
            <TaskCheckbox
              checked={completed}
              onToggle={handleToggle}
              label={completed ? `Mark “${task.title}” as not completed` : `Mark “${task.title}” as completed`}
              disabled={!canEdit}
            />
          </span>

          <div className="min-w-0 flex-1">
            <span className={cn('block min-w-0', canEdit ? 'pr-12' : 'pr-6')} title={task.title}>
              <TaskTitle title={task.title} completed={completed} lines={2} />
            </span>
            <div className={cn('transition-opacity duration-200', completed && 'opacity-65')}>
              <TaskMeta
                task={task}
                completed={completed}
                showTodayStar={canEdit}
                assignee={assignee}
                activeSpotlightTag={activeSpotlightTag}
                onHoverTag={onHoverTag}
                onClickTag={onClickTag}
                onToggleTodayFocus={
                  canEdit && board
                    ? () => void toggleTodayFocus(board.id, task.id, !task.isTodayFocus)
                    : undefined
                }
              />
            </div>
          </div>
        </div>

        {!completed ? (
          <button
            type="button"
            onClick={handleFocus}
            onPointerDown={(event) => event.stopPropagation()}
            aria-label={canEdit ? `Focus on “${task.title}”` : `Start a focus timer for “${task.title}”`}
            title="Focus"
            className={cn(
              'absolute top-2 z-[2] inline-flex size-6 items-center justify-center rounded-[6px] bg-surface text-muted opacity-100 transition-[opacity,background-color,color] duration-[120ms] hover:bg-raised hover:text-accent focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100',
              canEdit ? 'right-8' : 'right-1.5',
            )}
          >
            <Play className="size-3.5" aria-hidden="true" />
          </button>
        ) : null}

        {canEdit ? (
          <button
            type="button"
            {...attributes}
            aria-label={`Reorder “${task.title}”`}
            onKeyDown={(event) => keyDown?.(event)}
            onPointerDown={(event) => {
              if (event.pointerType === 'mouse') return
              event.stopPropagation()
              pointerDown?.(event)
            }}
            className="absolute right-1.5 top-2 z-[2] inline-flex size-6 cursor-grab touch-none items-center justify-center rounded-[6px] bg-surface text-muted opacity-100 transition-opacity duration-[120ms] hover:bg-raised hover:text-ink focus-visible:opacity-100 active:cursor-grabbing md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
          >
            <GripVertical className="size-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </motion.li>
  )
}
