'use client'

import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import {
  CalendarClock,
  CalendarDays,
  Check,
  ChevronDown,
  CornerDownLeft,
  GripVertical,
  Layers,
  ListTodo,
  Play,
  RefreshCw,
  Star,
  X,
} from 'lucide-react'
import { accentDotClass } from '@/lib/workspace/accents'
import { formatDuration, formatDueDate, formatLongDate } from '@/lib/workspace/dates'
import { MAX_FOCUS_STARS } from '@/lib/workspace/focus-rhythm'
import { parseQuickCapture } from '@/lib/workspace/quick-capture'
import { getRepository } from '@/lib/workspace/repository-instance'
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
import { QuickCaptureField } from './quick-capture-field'
import { Button, IconButton } from './ui/button'
import { ChecklistBadge, PriorityMark, TagPill } from './ui/bits'
import { TaskCheckbox } from './ui/checkbox'
import { RollNumber } from './ui/roll-number'
import { Segmented } from './ui/segmented'
import { useWorkspace } from './workspace-provider'

interface TodayRowProps {
  task: TodayTask
  day: string
  starsFull: boolean
  onQuickSchedule: (task: TodayTask) => void
}

function TodayRow({ task, day, starsFull, onQuickSchedule }: TodayRowProps) {
  const { setTaskCompletedAnywhere, toggleTodayFocus, navigate, openTask } = useWorkspace()
  const focus = useFocus()

  function launch() {
    if (task.completed) return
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
    event.dataTransfer.setData('text/plain', JSON.stringify({ boardId: task.boardId, taskId: task.id }))
    event.dataTransfer.effectAllowed = 'copyMove'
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
  const isTimerActive = focus.active && focus.state.attachment?.taskId === task.id
  const canStar = task.isTodayFocus === true || !starsFull
  const visibleTag = task.tags[0] ?? null
  const extraTags = Math.max(0, task.tags.length - 1)

  return (
    <li
      draggable={task.editable}
      onDragStart={handleDragStart}
      className={cn(
        'lab-surface-card group flex items-center gap-2.5 rounded-[10px] border px-3 py-2.5',
        isTimerActive ? 'border-accent/70 bg-accent-soft/30' : 'border-line bg-surface hover:border-line-strong',
        task.editable && 'cursor-grab active:cursor-grabbing',
      )}
    >
      {task.editable ? (
        <GripVertical
          className="hidden size-3.5 shrink-0 text-dim opacity-35 transition-opacity group-hover:opacity-90 sm:block"
          aria-hidden="true"
        />
      ) : null}

      <TaskCheckbox
        checked={false}
        onToggle={() => {
          if (task.editable) void setTaskCompletedAnywhere(task.boardId, task.id, true)
        }}
        label={`Mark “${task.title}” as completed`}
        disabled={!task.editable}
      />

      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => {
            navigate({ name: 'board', boardId: task.boardId })
            openTask(task.id)
          }}
          className="block w-full truncate rounded-[4px] text-left text-[13px] font-medium leading-5 text-ink transition-colors hover:text-accent"
          title={task.editable ? `Open ${task.title} on ${task.boardTitle}` : task.title}
        >
          {task.title}
        </button>

        {/* Compact single-line metadata row */}
        <div className="mt-1 flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap text-[11px] text-muted">
          <span className="inline-flex min-w-0 shrink items-center gap-1.5" title={task.boardTitle}>
            <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', accentDotClass(task.boardAccent))} />
            <span className="hidden max-w-[116px] truncate sm:inline">{task.boardTitle}</span>
          </span>
          <PriorityMark priority={task.priority} className="shrink-0" />
          {due ? (
            <span
              className={cn('inline-flex shrink-0 items-center gap-1 font-mono tabular-nums', due.overdue ? 'text-danger' : 'text-muted')}
              title={due.full}
            >
              <CalendarDays className="size-3" aria-hidden="true" />
              {due.label}
            </span>
          ) : null}
          <ChecklistBadge description={task.description} />
          {pomodoros > 0 || spent > 0 ? (
            <span className="shrink-0 font-mono tabular-nums text-dim">
              {[pomodoros > 0 ? `${pomodoros}×` : null, spent > 0 ? formatDuration(spent) : null]
                .filter(Boolean)
                .join('·')}
            </span>
          ) : null}
          {visibleTag ? <TagPill tag={visibleTag} className="hidden sm:inline-flex" /> : null}
          {extraTags > 0 ? <span className="hidden shrink-0 font-mono text-[10px] text-dim sm:inline">+{extraTags}</span> : null}
          {!task.editable ? (
            <span className="shrink-0 rounded-[4px] border border-line bg-recessed px-1.5 font-mono text-[10px] text-dim">
              Read-only
            </span>
          ) : null}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {scheduledLabel ? (
          <span
            className="hidden h-7 shrink-0 items-center gap-1 rounded-[6px] border border-line bg-recessed px-2 font-mono text-[11px] tabular-nums text-ink sm:inline-flex"
            title="Booked on the Day Runway"
          >
            <CalendarClock className="size-3 text-accent" aria-hidden="true" />
            {scheduledLabel}
          </span>
        ) : task.editable ? (
          <IconButton
            size="sm"
            onClick={() => onQuickSchedule(task)}
            label={`Schedule “${task.title}” on the Day Runway`}
            className="rounded-[7px] border border-line bg-surface hover:border-line-strong"
          >
            <CalendarClock className="size-3.5" aria-hidden="true" />
          </IconButton>
        ) : null}

        {task.editable ? (
          <IconButton
            size="sm"
            disabled={!canStar}
            label={
              task.isTodayFocus
                ? `Remove “${task.title}” from Today’s Focus`
                : canStar
                  ? `Pin “${task.title}” to Today’s Focus`
                  : `All ${MAX_FOCUS_STARS} focus slots are full`
            }
            aria-pressed={task.isTodayFocus === true}
            onClick={() => void toggleTodayFocus(task.boardId, task.id, !task.isTodayFocus)}
            className={task.isTodayFocus ? 'text-accent hover:bg-accent-soft hover:text-accent' : undefined}
          >
            <Star className="size-3.5" fill={task.isTodayFocus ? 'currentColor' : 'none'} aria-hidden="true" />
          </IconButton>
        ) : null}

        {!task.completed ? (
          <button
            type="button"
            onClick={launch}
            aria-label={task.editable ? `Focus on ${task.title}` : `Start a local focus timer for ${task.title}`}
            className="lab-press inline-flex h-7 items-center gap-1 rounded-[7px] border border-line bg-surface px-2 font-mono text-[11px] font-medium text-ink hover:border-accent/60 hover:bg-raised"
          >
            <Play className="size-3 text-accent" fill="currentColor" aria-hidden="true" />
            <span className="hidden sm:inline">Focus</span>
          </button>
        ) : null}
      </div>
    </li>
  )
}

function TodaySection({
  title,
  accent,
  tasks,
  day,
  starsFull,
  onQuickSchedule,
}: {
  title: string
  accent?: 'accent' | 'danger'
  tasks: TodayTask[]
  day: string
  starsFull: boolean
  onQuickSchedule: (task: TodayTask) => void
}) {
  if (tasks.length === 0) return null
  return (
    <section className="flex flex-col gap-2" aria-label={title}>
      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className={cn(
            'size-1.5 rounded-full',
            accent === 'accent' ? 'bg-accent' : accent === 'danger' ? 'bg-danger' : 'bg-line-strong',
          )}
        />
        <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-ink">{title}</h2>
        <span className="font-mono text-[11px] tabular-nums text-dim">{tasks.length}</span>
      </div>
      <ul className="flex flex-col gap-2">
        {tasks.map((task) => (
          <TodayRow
            key={`${task.boardId}-${task.id}`}
            task={task}
            day={day}
            starsFull={starsFull}
            onQuickSchedule={onQuickSchedule}
          />
        ))}
      </ul>
    </section>
  )
}

export function TodayView() {
  const {
    today,
    todayLoading,
    refreshToday,
    navigate,
    createTask,
    scheduleTask,
    clearSchedule,
    openTriage,
    tomorrowIntent,
    setTomorrowIntent,
    pushToast,
  } = useWorkspace()
  const focus = useFocus()
  const refreshRef = useRef(refreshToday)
  refreshRef.current = refreshToday
  const [pane, setPane] = useState<'queue' | 'runway'>('queue')
  const [quickValue, setQuickValue] = useState('')
  const [adding, setAdding] = useState(false)

  useEffect(() => {
    void refreshRef.current()
  }, [])

  const editableBoards = useMemo(() => (today?.boards ?? []).filter((b) => b.editable), [today?.boards])
  const [captureBoardId, setCaptureBoardId] = useState('')

  useEffect(() => {
    if (editableBoards.length > 0 && !editableBoards.some((b) => b.id === captureBoardId)) {
      setCaptureBoardId(editableBoards[0].id)
    }
  }, [editableBoards, captureBoardId])

  const groups = useMemo(() => {
    if (!today) return null
    const starred: TodayTask[] = []
    const overdue: TodayTask[] = []
    const dueToday: TodayTask[] = []
    const scheduledOnly: TodayTask[] = []
    for (const task of today.tasks) {
      if (task.completed) continue
      const isOverdue = task.dueDate !== null && task.dueDate < today.day
      if (task.isTodayFocus) starred.push(task)
      else if (isOverdue) overdue.push(task)
      else if (task.dueDate === today.day) dueToday.push(task)
      else if (task.scheduledDate === today.day) scheduledOnly.push(task)
    }
    return { starred, overdue, dueToday, scheduledOnly }
  }, [today])

  const starredCount = groups?.starred.length ?? 0
  const starsFull = starredCount >= MAX_FOCUS_STARS

  function handleSchedule(task: TodayTask, schedule: TaskSchedule) {
    void scheduleTask(task.boardId, task.id, schedule)
  }

  function handleUnschedule(task: TodayTask) {
    void clearSchedule(task.boardId, task.id)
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
    if (task.completed) return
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

  async function handleQuickAdd() {
    if (!today || adding || !captureBoardId) return
    const parsed = parseQuickCapture(quickValue)
    if (!parsed.title) return
    setAdding(true)
    try {
      const boardData = await getRepository().getBoard(captureBoardId)
      const openCols = boardData.columns.filter((c) => !c.isDone)
      const targetCol =
        openCols.find((c) => /^(todo|to do)$/i.test(c.title.trim())) ?? openCols[0] ?? boardData.columns[0]
      if (!targetCol) return
      const created = await createTask({
        boardId: captureBoardId,
        columnId: targetCol.id,
        title: parsed.title,
        ...(parsed.priority ? { priority: parsed.priority } : null),
        ...(parsed.tags.length > 0 ? { tags: parsed.tags } : null),
        dueDate: parsed.dueDate ?? today.day,
      })
      if (created) {
        setQuickValue('')
        pushToast({ message: `Added “${created.title}” for today.` })
      }
    } finally {
      setAdding(false)
    }
  }

  const heading = today ? formatLongDate(today.day) : 'Today'
  const totalOpen = groups
    ? groups.starred.length + groups.overdue.length + groups.dueToday.length + groups.scheduledOnly.length
    : 0
  const canTriage = editableBoards.length > 0

  return (
    <div className="scroll-thin h-full overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1220px] flex-col gap-6 px-4 pb-28 pt-7 sm:px-6 sm:pt-9">
        <header className="flex flex-col gap-3 border-b border-line pb-5">
          <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-dim">
                Daily Cockpit
              </span>

              <h1 className="text-display font-semibold tracking-[-0.02em] text-ink">Today</h1>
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

            <div className="flex flex-wrap items-center gap-2">
              {/* SLOTS 3-dot Focus capacity meter */}
              <span
                className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-line bg-recessed px-2.5 font-mono text-[10px] uppercase tracking-[0.12em] text-dim"
                title={`${starredCount} of ${MAX_FOCUS_STARS} Today’s Focus slots pinned`}
              >
                <span>Slots</span>
                <span className="inline-flex items-center gap-1" aria-hidden="true">
                  {Array.from({ length: MAX_FOCUS_STARS }).map((_, idx) => (
                    <span
                      key={idx}
                      className={cn(
                        'size-1.5 rounded-full border transition-colors',
                        idx < starredCount ? 'border-accent bg-accent' : 'border-line-strong bg-transparent',
                      )}
                    />
                  ))}
                </span>
                <span className="tabular-nums text-muted">
                  <RollNumber value={starredCount} />/{MAX_FOCUS_STARS}
                </span>
              </span>

              <IconButton
                label={todayLoading ? 'Refreshing today' : 'Refresh today'}
                onClick={() => void refreshToday()}
                disabled={todayLoading}
                className="rounded-[8px] border border-line bg-surface"
              >
                <RefreshCw className={cn('size-3.5', todayLoading && 'spin-refresh')} aria-hidden="true" />
              </IconButton>
              {canTriage ? (
                <Button variant="outline" size="sm" onClick={openTriage} className="lab-press">
                  <Layers className="size-3.5 text-accent" aria-hidden="true" />
                  Triage
                </Button>
              ) : null}
            </div>
          </div>

          {/* Tomorrow's #1 Intent note (set during Shutdown Ritual) */}
          {tomorrowIntent.trim() ? (
            <div className="flex w-fit max-w-full items-center gap-2 rounded-[8px] border border-line bg-recessed/70 px-3 py-1.5">
              <span className="shrink-0 font-mono text-[10px] uppercase tracking-[0.14em] text-accent">Intent</span>
              <span className="truncate text-[13px] italic text-ink">“{tomorrowIntent.trim()}”</span>
              <button
                type="button"
                onClick={() => setTomorrowIntent('')}
                aria-label="Clear today's intent"
                className="shrink-0 text-dim transition-colors hover:text-ink"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </header>

        {today ? (
          <div className="lg:hidden">
            <Segmented
              ariaLabel="Today layout"
              value={pane}
              onChange={(next) => setPane(next as 'queue' | 'runway')}
              options={[
                { value: 'queue', label: 'Queue', icon: ListTodo },
                { value: 'runway', label: 'Runway', icon: CalendarClock },
              ]}
            />
          </div>
        ) : null}

        {!today ? (
          <p className="font-mono text-meta text-muted">
            {todayLoading ? 'Loading today…' : 'Today could not be loaded.'}
          </p>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(380px,0.85fr)] lg:items-start lg:gap-7">
            <section className={cn('flex min-w-0 flex-col gap-6', pane === 'runway' && 'hidden lg:flex')}>
              {/* Natural-language Today quick-add with flush ↵ Add control (hidden for viewers) */}
              {canTriage ? (
                <div className="flex flex-col gap-2 rounded-[10px] border border-line bg-surface p-1.5 sm:flex-row sm:items-start">
                  <QuickCaptureField
                    value={quickValue}
                    onChange={setQuickValue}
                    onKeyDown={(event) => {
                      if (event.nativeEvent.isComposing || event.keyCode === 229) return
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        void handleQuickAdd()
                      }
                    }}
                    placeholder="Add to today… !high @tomorrow #tag"
                    aria-label="Quick add task for today"
                    className="min-w-0 flex-1 gap-1.5"
                    inputClassName="no-focus-ring h-9 border-0 bg-transparent text-[13px] shadow-none"
                  />
                  <div className="flex shrink-0 items-center justify-end gap-1.5">
                    {editableBoards.length > 1 ? (
                      <div className="relative min-w-0 max-w-[180px] flex-1 sm:w-[158px] sm:flex-none">
                        <select
                          value={captureBoardId}
                          onChange={(event) => setCaptureBoardId(event.target.value)}
                          aria-label="Destination board"
                          className="field h-8 w-full truncate pl-2.5 pr-7 font-mono text-[11px]"
                        >
                          {editableBoards.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                        <ChevronDown
                          aria-hidden="true"
                          className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-muted"
                        />
                      </div>
                    ) : null}
                    <button
                      type="button"
                      disabled={adding || !parseQuickCapture(quickValue).title}
                      onClick={() => void handleQuickAdd()}
                      className="lab-press inline-flex h-8 shrink-0 items-center gap-1 rounded-[7px] bg-accent px-2.5 font-mono text-[11px] font-medium text-on-accent disabled:opacity-40"
                    >
                      <CornerDownLeft className="size-3" aria-hidden="true" />
                      Add
                    </button>
                  </div>
                </div>
              ) : null}

              {totalOpen === 0 ? (
                <div className="flex flex-col items-start gap-3 rounded-[12px] border border-line bg-surface px-5 py-6">
                  <p className="text-body text-muted">Nothing is pinned, overdue, due today, or scheduled.</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => navigate({ name: 'dashboard' })}>
                      Go to boards
                    </Button>
                    <span className="font-mono text-[11px] text-dim">
                      Star a task on a board, or press C to capture.
                    </span>
                  </div>
                </div>
              ) : groups ? (
                <>
                  <TodaySection
                    title="Today’s Focus"
                    accent="accent"
                    tasks={groups.starred}
                    day={today.day}
                    starsFull={starsFull}
                    onQuickSchedule={handleQuickSchedule}
                  />
                  <TodaySection
                    title="Overdue"
                    accent="danger"
                    tasks={groups.overdue}
                    day={today.day}
                    starsFull={starsFull}
                    onQuickSchedule={handleQuickSchedule}
                  />
                  <TodaySection
                    title="Due Today"
                    tasks={groups.dueToday}
                    day={today.day}
                    starsFull={starsFull}
                    onQuickSchedule={handleQuickSchedule}
                  />
                  <TodaySection
                    title="Scheduled Today"
                    tasks={groups.scheduledOnly}
                    day={today.day}
                    starsFull={starsFull}
                    onQuickSchedule={handleQuickSchedule}
                  />
                </>
              ) : null}

              {today.completedToday.length > 0 ? (
                <section className="flex flex-col gap-2 border-t border-line pt-4" aria-label="Done Today">
                  <div className="flex items-center gap-2">
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-break-accent" />
                    <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
                      Done Today
                    </h2>
                    <span className="font-mono text-[11px] tabular-nums text-dim">
                      {today.completedToday.length}
                    </span>
                  </div>
                  <ul className="flex flex-col gap-1.5">
                    {today.completedToday.map((task) => (
                      <li
                        key={`${task.boardId}-${task.id}`}
                        className="flex min-w-0 items-center gap-2 rounded-[8px] border border-line/60 bg-surface/60 px-3 py-1.5 text-[13px]"
                      >
                        <Check className="size-3.5 shrink-0 text-break-accent" aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate text-muted line-through decoration-dim">
                          {task.title}
                        </span>
                        <span
                          aria-hidden="true"
                          className={cn('size-1.5 shrink-0 rounded-full', accentDotClass(task.boardAccent))}
                        />
                        <span className="max-w-[120px] shrink-0 truncate font-mono text-[11px] text-dim">
                          {task.boardTitle}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </section>

            <aside
              className={cn('min-w-0 lg:sticky lg:top-4 lg:block', pane === 'runway' ? 'block' : 'hidden')}
            >
              <DayRunway
                day={today.day}
                tasks={today.tasks}
                onSchedule={handleSchedule}
                onUnschedule={handleUnschedule}
                onFocusBlock={launchBlockFocus}
                onExportIcs={(count, filename) =>
                  pushToast({ message: `Exported ${count} ${count === 1 ? 'block' : 'blocks'} · ${filename}` })
                }
                active={pane === 'runway'}
              />
            </aside>
          </div>
        )}
      </div>
    </div>
  )
}
