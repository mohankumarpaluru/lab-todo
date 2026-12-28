'use client'

import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { CalendarClock, CalendarDays, Check, ListTodo, Play, RefreshCw, Star, Zap } from 'lucide-react'
import { accentDotClass } from '@/lib/workspace/accents'
import { formatDuration, formatDueDate, formatLongDate } from '@/lib/workspace/dates'
import {
  DEFAULT_BLOCK_MINUTES,
  RUNWAY_START_MINUTE,
  findNextFreeSlot,
  formatMinuteOfDay,
} from '@/lib/workspace/schedule'
import type { TaskSchedule, TodayTask } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'
import { DayRunway, TASK_DRAG_MIME } from './day-runway'
import { useFocus } from './focus/focus-provider'
import { Button, IconButton } from './ui/button'
import { ChecklistBadge, PriorityMark } from './ui/bits'
import { TaskCheckbox } from './ui/checkbox'
import { Segmented } from './ui/segmented'
import { useWorkspace } from './workspace-provider'

interface TodayRowProps {
  task: TodayTask
  day: string
  onQuickSchedule: (task: TodayTask) => void
}

function TodayRow({ task, day, onQuickSchedule }: TodayRowProps) {
  const { setTaskCompletedAnywhere, toggleTodayFocus, navigate, openTask } = useWorkspace()
  const focus = useFocus()

  function launch() {
    if (task.editable) {
      focus.startWithTask({
        boardId: task.boardId,
        taskId: task.id,
        title: task.title,
        boardTitle: task.boardTitle,
        accent: task.boardAccent,
        editable: true,
      })
    } else if (focus.state.status !== 'running') {
      // Viewer boards are read-only: run a local free-form timer without any API writes.
      focus.start()
    }
    focus.openStage()
  }

  function handleDragStart(event: DragEvent<HTMLLIElement>) {
    if (!task.editable) {
      event.preventDefault()
      return
    }
    event.dataTransfer.setData(TASK_DRAG_MIME, JSON.stringify({ boardId: task.boardId, taskId: task.id }))
    event.dataTransfer.effectAllowed = 'move'
  }

  const due = task.dueDate ? formatDueDate(task.dueDate) : null
  const pomodoros = task.pomodoroCount ?? 0
  const spent = task.timeSpentSeconds ?? 0
  const scheduled =
    task.scheduledDate === day &&
    typeof task.scheduledStartMinute === 'number' &&
    typeof task.scheduledDurationMinutes === 'number'
  const scheduledLabel = scheduled
    ? `${formatMinuteOfDay(task.scheduledStartMinute as number)}–${formatMinuteOfDay(
        (task.scheduledStartMinute as number) + (task.scheduledDurationMinutes as number),
      )}`
    : null

  return (
    <li
      draggable={task.editable}
      onDragStart={handleDragStart}
      className={cn(
        'group flex items-start gap-2.5 rounded-card border border-line bg-surface px-3 py-2.5 transition-colors duration-[120ms] hover:border-line-strong',
        task.editable && 'cursor-grab active:cursor-grabbing',
      )}
    >
      <span className="mt-0.5">
        <TaskCheckbox
          checked={false}
          onToggle={() => {
            if (task.editable) void setTaskCompletedAnywhere(task.boardId, task.id, true)
          }}
          label={`Mark “${task.title}” as completed`}
          disabled={!task.editable}
        />
      </span>

      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => {
            navigate({ name: 'board', boardId: task.boardId })
            openTask(task.id)
          }}
          className="block w-full rounded-[4px] text-left"
          title={task.editable ? `Open ${task.title} on ${task.boardTitle}` : task.title}
        >
          <span className="block text-ui font-medium leading-5 text-ink">{task.title}</span>
        </button>

        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-meta text-muted">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', accentDotClass(task.boardAccent))} />
            <span className="max-w-[160px] truncate">{task.boardTitle}</span>
          </span>
          <PriorityMark priority={task.priority} />
          {due ? (
            <span
              className={cn('inline-flex items-center gap-1 font-mono tabular-nums', due.overdue ? 'text-danger' : 'text-muted')}
              title={due.full}
            >
              <CalendarDays className="size-3" aria-hidden="true" />
              {due.label}
            </span>
          ) : null}
          <ChecklistBadge description={task.description} />
          {scheduledLabel ? (
            <span className="inline-flex items-center gap-1 font-mono tabular-nums text-ink" title="Scheduled on the Day Runway">
              <CalendarClock className="size-3" aria-hidden="true" />
              {scheduledLabel}
            </span>
          ) : null}
          {task.isTodayFocus ? (
            <span className="inline-flex items-center gap-1 text-accent">
              <Star className="size-3" fill="currentColor" aria-hidden="true" />
              Today
            </span>
          ) : null}
          {pomodoros > 0 || spent > 0 ? (
            <span className="font-mono tabular-nums">
              {[pomodoros > 0 ? `${pomodoros}×` : null, spent > 0 ? formatDuration(spent) : null].filter(Boolean).join(' · ')}
            </span>
          ) : null}
          {!task.editable ? <span className="rounded-full border border-line px-1.5 text-meta text-muted">Read-only</span> : null}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        {task.editable ? (
          <IconButton
            size="sm"
            label={task.isTodayFocus ? `Remove “${task.title}” from today` : `Star “${task.title}” for today`}
            aria-pressed={task.isTodayFocus === true}
            onClick={() => void toggleTodayFocus(task.boardId, task.id, !task.isTodayFocus)}
            className={task.isTodayFocus ? 'text-accent hover:bg-accent-soft hover:text-accent' : undefined}
          >
            <Star className="size-3.5" fill={task.isTodayFocus ? 'currentColor' : 'none'} aria-hidden="true" />
          </IconButton>
        ) : null}
        {task.editable && !scheduled ? (
          <button
            type="button"
            onClick={() => onQuickSchedule(task)}
            aria-label={`+ Schedule “${task.title}” on the Day Runway`}
            title="+ Schedule on the Day Runway"
            className="inline-flex h-7 items-center gap-1 rounded-full border border-line bg-surface px-2 text-meta font-medium text-muted transition-colors duration-[120ms] hover:border-line-strong hover:bg-raised hover:text-ink"
          >
            <span aria-hidden="true">+</span>
            <span>Schedule</span>
          </button>
        ) : null}
        <button
          type="button"
          onClick={launch}
          aria-label={task.editable ? `Focus on ${task.title}` : `Start a local focus timer for ${task.title}`}
          className="inline-flex h-7 items-center gap-1 rounded-full border border-line bg-surface px-2 text-meta font-medium text-ink transition-colors duration-[120ms] hover:border-line-strong hover:bg-raised"
        >
          <Play className="size-3" fill="currentColor" aria-hidden="true" />
          Focus
        </button>
      </div>
    </li>
  )
}

function TodaySection({
  title,
  tasks,
  day,
  onQuickSchedule,
}: {
  title: string
  tasks: TodayTask[]
  day: string
  onQuickSchedule: (task: TodayTask) => void
}) {
  if (tasks.length === 0) return null
  return (
    <section className="flex flex-col gap-2" aria-label={title}>
      <div className="flex items-baseline gap-2">
        <h2 className="text-ui font-semibold text-ink">{title}</h2>
        <span className="font-mono text-meta tabular-nums text-muted">{tasks.length}</span>
      </div>
      <ul className="flex flex-col gap-2">
        {tasks.map((task) => (
          <TodayRow key={`${task.boardId}-${task.id}`} task={task} day={day} onQuickSchedule={onQuickSchedule} />
        ))}
      </ul>
    </section>
  )
}

export function TodayView() {
  const { today, todayLoading, refreshToday, navigate, scheduleTask, openTriage } = useWorkspace()
  const focus = useFocus()
  const refreshRef = useRef(refreshToday)
  refreshRef.current = refreshToday
  const [pane, setPane] = useState<'tasks' | 'runway'>('tasks')

  useEffect(() => {
    void refreshRef.current()
  }, [])

  const groups = useMemo(() => {
    if (!today) return null
    const overdue: TodayTask[] = []
    const starred: TodayTask[] = []
    const dueToday: TodayTask[] = []
    const scheduledOnly: TodayTask[] = []
    for (const task of today.tasks) {
      if (task.completed) continue
      const isOverdue = task.dueDate !== null && task.dueDate < today.day
      if (isOverdue) overdue.push(task)
      else if (task.isTodayFocus) starred.push(task)
      else if (task.dueDate === today.day) dueToday.push(task)
      else if (task.scheduledDate === today.day) scheduledOnly.push(task)
    }
    return { overdue, starred, dueToday, scheduledOnly }
  }, [today])

  function launchFreeFocus() {
    if (focus.state.status !== 'running') focus.start()
    focus.openStage()
  }

  function handleSchedule(task: TodayTask, schedule: TaskSchedule) {
    void scheduleTask(task.boardId, task.id, schedule)
  }

  function handleQuickSchedule(task: TodayTask) {
    if (!today) return
    const now = new Date()
    const nowMinute = now.getHours() * 60 + now.getMinutes()
    const blocks = today.tasks
      .filter(
        (candidate) =>
          !candidate.completed &&
          !(candidate.id === task.id && candidate.boardId === task.boardId) &&
          candidate.scheduledDate === today.day &&
          typeof candidate.scheduledStartMinute === 'number' &&
          typeof candidate.scheduledDurationMinutes === 'number',
      )
      .map((candidate) => ({
        scheduledStartMinute: candidate.scheduledStartMinute as number,
        scheduledDurationMinutes: candidate.scheduledDurationMinutes as number,
      }))
    const start = findNextFreeSlot(blocks, Math.max(RUNWAY_START_MINUTE, nowMinute), DEFAULT_BLOCK_MINUTES)
    void scheduleTask(task.boardId, task.id, {
      scheduledDate: today.day,
      scheduledStartMinute: start,
      scheduledDurationMinutes: DEFAULT_BLOCK_MINUTES,
    })
  }

  function launchBlockFocus(task: TodayTask, minutes: number) {
    focus.startScheduled(
      {
        boardId: task.boardId,
        taskId: task.id,
        title: task.title,
        boardTitle: task.boardTitle,
        accent: task.boardAccent,
        editable: task.editable,
      },
      minutes,
    )
    focus.openStage()
  }

  const heading = today ? formatLongDate(today.day) : 'Today'
  const totalOpen = groups ? groups.overdue.length + groups.starred.length + groups.dueToday.length + groups.scheduledOnly.length : 0
  const canTriage = Boolean(today?.boards.some((board) => board.editable))

  return (
    <main className="scroll-thin h-full overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-6 px-4 pb-36 pt-7 sm:px-6 sm:pt-10">
        <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="text-display font-semibold tracking-[-0.015em] text-ink">Today</h1>
            <p className="font-mono text-meta tabular-nums text-muted">
              {heading}
              {today ? (
                <>
                  <span aria-hidden="true"> · </span>
                  {today.completedToday.length} done
                  <span aria-hidden="true"> · </span>
                  {formatDuration(today.focus.seconds)} focus
                </>
              ) : null}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <IconButton
              label={todayLoading ? 'Refreshing today' : 'Refresh today'}
              onClick={() => void refreshToday()}
              disabled={todayLoading}
              className="rounded-card border border-line bg-surface"
            >
              <RefreshCw className={cn('size-3.5', todayLoading && 'spin-refresh')} aria-hidden="true" />
            </IconButton>
            {canTriage ? (
              <Button variant="outline" size="sm" onClick={openTriage}>
                <Zap className="size-3.5" aria-hidden="true" />
                Triage
              </Button>
            ) : null}
            <Button variant="primary" size="sm" onClick={launchFreeFocus}>
              <Play className="size-3.5" fill="currentColor" aria-hidden="true" />
              Focus
            </Button>
          </div>
        </header>

        {today ? (
          <div className="lg:hidden">
            <Segmented
              ariaLabel="Today layout"
              value={pane}
              onChange={(next) => setPane(next as 'tasks' | 'runway')}
              options={[
                { value: 'tasks', label: 'Tasks', icon: ListTodo },
                { value: 'runway', label: 'Runway', icon: CalendarClock },
              ]}
            />
          </div>
        ) : null}

        {!today ? (
          <p className="font-mono text-meta text-muted">{todayLoading ? 'Loading today…' : 'Today could not be loaded.'}</p>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-8">
            <section className={cn('flex min-w-0 flex-col gap-7', pane === 'runway' && 'hidden lg:flex')}>
              {totalOpen === 0 ? (
                <div className="flex flex-col items-start gap-3 rounded-dialog border border-line bg-surface px-5 py-6">
                  <p className="text-body text-muted">
                    Nothing is overdue, due today, or starred for today.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => navigate({ name: 'dashboard' })}>
                      Go to boards
                    </Button>
                    <span className="font-mono text-meta text-muted">
                      Star a task on a board, or use Capture in the dock.
                    </span>
                  </div>
                </div>
              ) : groups ? (
                <>
                  <TodaySection
                    title="Overdue"
                    tasks={groups.overdue}
                    day={today.day}
                    onQuickSchedule={handleQuickSchedule}
                  />
                  <TodaySection
                    title="Starred Focus"
                    tasks={groups.starred}
                    day={today.day}
                    onQuickSchedule={handleQuickSchedule}
                  />
                  <TodaySection
                    title="Due Today"
                    tasks={groups.dueToday}
                    day={today.day}
                    onQuickSchedule={handleQuickSchedule}
                  />
                  <TodaySection
                    title="Scheduled today"
                    tasks={groups.scheduledOnly}
                    day={today.day}
                    onQuickSchedule={handleQuickSchedule}
                  />
                </>
              ) : null}

              {today.completedToday.length > 0 ? (
                <section className="flex flex-col gap-2" aria-label="Completed today">
                  <div className="flex items-baseline gap-2">
                    <h2 className="text-ui font-semibold text-ink">Completed today</h2>
                    <span className="font-mono text-meta tabular-nums text-muted">{today.completedToday.length}</span>
                  </div>
                  <ul className="flex flex-col gap-1.5">
                    {today.completedToday.map((task) => (
                      <li key={`${task.boardId}-${task.id}`} className="flex min-w-0 items-center gap-2 text-ui">
                        <Check className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate text-muted">{task.title}</span>
                        <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', accentDotClass(task.boardAccent))} />
                        <span className="max-w-[140px] shrink-0 truncate text-meta text-muted">{task.boardTitle}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </section>

            <aside
              className={cn(
                'min-w-0 lg:sticky lg:top-0 lg:block',
                pane === 'runway' ? 'block' : 'hidden',
              )}
            >
              <DayRunway
                day={today.day}
                tasks={today.tasks}
                onSchedule={handleSchedule}
                onFocusBlock={launchBlockFocus}
                active={pane === 'runway'}
              />
            </aside>
          </div>
        )}
      </div>
    </main>
  )
}
