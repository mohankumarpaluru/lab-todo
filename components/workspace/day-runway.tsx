'use client'

import { useCallback, useEffect, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Play } from 'lucide-react'
import { accentDotClass } from '@/lib/workspace/accents'
import {
  DEFAULT_BLOCK_MINUTES,
  MAX_BLOCK_MINUTES,
  MIN_BLOCK_MINUTES,
  RUNWAY_END_MINUTE,
  RUNWAY_PIXELS_PER_MINUTE,
  RUNWAY_START_MINUTE,
  clampBlockDuration,
  clampBlockStart,
  formatMinuteOfDay,
  snapMinute,
} from '@/lib/workspace/schedule'
import type { TaskSchedule, TodayTask } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'

export const TASK_DRAG_MIME = 'application/x-lab-todo-task'

const FIRST_HOUR = RUNWAY_START_MINUTE / 60
const LAST_HOUR = RUNWAY_END_MINUTE / 60
const HOURS = Array.from({ length: LAST_HOUR - FIRST_HOUR + 1 }, (_, index) => FIRST_HOUR + index)
const HALF_HOURS = Array.from({ length: LAST_HOUR - FIRST_HOUR }, (_, index) => FIRST_HOUR + index + 0.5)
const RUNWAY_HEIGHT = (RUNWAY_END_MINUTE - RUNWAY_START_MINUTE) * RUNWAY_PIXELS_PER_MINUTE + 8
const GUTTER_WIDTH = 46

interface BlockPreview {
  taskId: string
  start: number
  duration: number
}

function minuteOffset(minute: number): number {
  return (minute - RUNWAY_START_MINUTE) * RUNWAY_PIXELS_PER_MINUTE
}

interface DayRunwayProps {
  day: string
  /** Every Today task; only those with a block on `day` are drawn. */
  tasks: TodayTask[]
  onSchedule: (task: TodayTask, schedule: TaskSchedule) => void
  onFocusBlock: (task: TodayTask, minutes: number) => void
  /** True when the runway is the visible mobile pane; scrolls it to the current hour. */
  active?: boolean
  className?: string
}

export function DayRunway({ day, tasks, onSchedule, onFocusBlock, active = false, className }: DayRunwayProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const [nowMinute, setNowMinute] = useState<number | null>(null)
  const [preview, setPreview] = useState<BlockPreview | null>(null)
  const [dropPreview, setDropPreview] = useState<number | null>(null)

  const blocks = tasks.filter(
    (task): task is TodayTask & { scheduledStartMinute: number; scheduledDurationMinutes: number } =>
      !task.completed &&
      task.scheduledDate === day &&
      typeof task.scheduledStartMinute === 'number' &&
      typeof task.scheduledDurationMinutes === 'number',
  )

  // Live current-time needle.
  useEffect(() => {
    const update = () => {
      const now = new Date()
      setNowMinute(now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60)
    }
    update()
    const timer = window.setInterval(update, 30_000)
    return () => window.clearInterval(timer)
  }, [])

  // Start scrolled near the current time so the runway opens on "now".
  const scrollRunwayToNow = useCallback(() => {
    const element = scrollRef.current
    if (!element || element.clientHeight === 0) return
    const now = new Date()
    const minute = now.getHours() * 60 + now.getMinutes()
    const focusMinute = Math.max(RUNWAY_START_MINUTE, Math.min(RUNWAY_END_MINUTE, minute))
    element.scrollTop = Math.max(0, minuteOffset(focusMinute) - 140)
  }, [])

  useEffect(() => {
    scrollRunwayToNow()
  }, [scrollRunwayToNow])

  useEffect(() => {
    if (active) scrollRunwayToNow()
  }, [active, scrollRunwayToNow])

  function minuteAt(clientY: number): number {
    const rect = gridRef.current?.getBoundingClientRect()
    if (!rect) return RUNWAY_START_MINUTE
    return (clientY - rect.top) / RUNWAY_PIXELS_PER_MINUTE + RUNWAY_START_MINUTE
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes(TASK_DRAG_MIME)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    const start = clampBlockStart(snapMinute(minuteAt(event.clientY), 'floor'), DEFAULT_BLOCK_MINUTES)
    setDropPreview((previous) => (previous === start ? previous : start))
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
    setDropPreview(null)
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes(TASK_DRAG_MIME)) return
    event.preventDefault()
    setDropPreview(null)
    let payload: { taskId?: string; boardId?: string } | null = null
    try {
      payload = JSON.parse(event.dataTransfer.getData(TASK_DRAG_MIME)) as { taskId?: string; boardId?: string }
    } catch {
      payload = null
    }
    const task = payload
      ? tasks.find((candidate) => candidate.id === payload.taskId && candidate.boardId === payload.boardId)
      : undefined
    if (!task || !task.editable) return
    const duration =
      task.scheduledDate === day && typeof task.scheduledDurationMinutes === 'number'
        ? clampBlockDuration(task.scheduledDurationMinutes, RUNWAY_START_MINUTE)
        : DEFAULT_BLOCK_MINUTES
    const start = clampBlockStart(snapMinute(minuteAt(event.clientY), 'floor'), duration)
    onSchedule(task, { scheduledDate: day, scheduledStartMinute: start, scheduledDurationMinutes: duration })
  }

  function beginBlockDrag(event: ReactPointerEvent<HTMLElement>, task: TodayTask, mode: 'move' | 'resize') {
    if (!task.editable) return
    const originStart = task.scheduledStartMinute
    const originDuration = task.scheduledDurationMinutes
    if (typeof originStart !== 'number' || typeof originDuration !== 'number') return
    event.preventDefault()
    event.stopPropagation()

    const pointerStartY = event.clientY
    let nextStart = originStart
    let nextDuration = originDuration
    setPreview({ taskId: task.id, start: nextStart, duration: nextDuration })

    const handleMove = (moveEvent: PointerEvent) => {
      const deltaMinutes = snapMinute((moveEvent.clientY - pointerStartY) / RUNWAY_PIXELS_PER_MINUTE)
      if (mode === 'move') {
        nextStart = clampBlockStart(originStart + deltaMinutes, originDuration)
        nextDuration = originDuration
      } else {
        const snapped = snapMinute(originDuration + deltaMinutes)
        nextStart = originStart
        nextDuration = clampBlockDuration(
          Math.max(MIN_BLOCK_MINUTES, Math.min(MAX_BLOCK_MINUTES, snapped)),
          originStart,
        )
      }
      setPreview({ taskId: task.id, start: nextStart, duration: nextDuration })
    }

    const finish = () => {
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      setPreview(null)
      // Only commit on drop / resize end, never mid-drag.
      if (nextStart !== originStart || nextDuration !== originDuration) {
        onSchedule(task, {
          scheduledDate: day,
          scheduledStartMinute: nextStart,
          scheduledDurationMinutes: nextDuration,
        })
      }
    }

    window.addEventListener('pointermove', handleMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  const nowInRange = nowMinute !== null && nowMinute >= RUNWAY_START_MINUTE && nowMinute <= RUNWAY_END_MINUTE

  return (
    <section
      aria-label={`Day Runway for ${day}`}
      className={cn('flex min-h-0 flex-col gap-2', className)}
    >
      <div className="flex items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <h2 className="text-ui font-semibold text-ink">Day Runway</h2>
          <span className="font-mono text-meta tabular-nums text-muted">{blocks.length}</span>
        </div>
        <span className="font-mono text-meta text-muted">08:00–20:00</span>
      </div>

      <div
        ref={scrollRef}
        className="scroll-thin max-h-[min(760px,calc(100dvh-360px))] min-h-[320px] overflow-y-auto rounded-dialog border border-line bg-surface lg:max-h-[min(760px,calc(100dvh-300px))]"
      >
        <div
          ref={gridRef}
          className="relative select-none"
          style={{ height: RUNWAY_HEIGHT }}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          {HOURS.map((hour) => {
            const minute = hour * 60
            return (
              <div key={hour} className="pointer-events-none absolute inset-x-0" style={{ top: minuteOffset(minute) }}>
                <span className="absolute left-0 top-0 w-[40px] -translate-y-1/2 pr-1 text-right font-mono text-meta tabular-nums text-muted">
                  {formatMinuteOfDay(minute)}
                </span>
                <span className="absolute top-0 h-px bg-line" style={{ left: GUTTER_WIDTH, right: 0 }} />
              </div>
            )
          })}
          {HALF_HOURS.map((hour) => {
            const minute = Math.round(hour * 60)
            return (
              <div
                key={hour}
                className="pointer-events-none absolute inset-x-0"
                style={{ top: minuteOffset(minute) }}
                aria-hidden="true"
              >
                <span
                  className="absolute top-0 h-px"
                  style={{
                    left: GUTTER_WIDTH,
                    right: 0,
                    backgroundImage: 'linear-gradient(to right, var(--border) 0 4px, transparent 4px 8px)',
                    backgroundSize: '8px 1px',
                    opacity: 0.7,
                  }}
                />
              </div>
            )
          })}

          {nowInRange && nowMinute !== null ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 z-30"
              style={{ top: minuteOffset(nowMinute) }}
            >
              <span className="absolute left-0 top-0 h-px w-full bg-accent" />
              <span className="absolute left-[38px] top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent ring-2 ring-surface" />
            </div>
          ) : null}

          {dropPreview !== null ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute z-20 flex items-start rounded-[6px] border border-dashed border-accent bg-accent-soft px-1.5 py-1 font-mono text-meta text-accent"
              style={{
                top: minuteOffset(dropPreview),
                left: GUTTER_WIDTH + 4,
                right: 8,
                height: DEFAULT_BLOCK_MINUTES * RUNWAY_PIXELS_PER_MINUTE,
              }}
            >
              Drop to schedule
            </div>
          ) : null}

          {blocks.map((task) => {
            const active = preview?.taskId === task.id ? preview : null
            const start = active?.start ?? task.scheduledStartMinute
            const duration = active?.duration ?? task.scheduledDurationMinutes
            const height = duration * RUNWAY_PIXELS_PER_MINUTE
            return (
              <div
                key={`${task.boardId}-${task.id}`}
                role="group"
                aria-label={`${task.title}, ${formatMinuteOfDay(start)} to ${formatMinuteOfDay(start + duration)}`}
                title={`${task.title} · ${formatMinuteOfDay(start)}–${formatMinuteOfDay(start + duration)}`}
                onPointerDown={(event) => beginBlockDrag(event, task, 'move')}
                className={cn(
                  'card-specular group/block absolute z-10 overflow-hidden rounded-[6px] border border-line bg-surface px-1.5 py-0.5 shadow-pop',
                  task.editable ? 'cursor-grab touch-none hover:border-line-strong active:cursor-grabbing' : 'cursor-default',
                  active && 'z-40 cursor-grabbing border-accent ring-2 ring-accent-soft',
                )}
                style={{ top: minuteOffset(start), left: GUTTER_WIDTH + 4, right: 8, height }}
              >
                <div className="flex min-w-0 items-start gap-1">
                  <span
                    aria-hidden="true"
                    className={cn('mt-1 size-1.5 shrink-0 rounded-full', accentDotClass(task.boardAccent))}
                  />
                  <div className="min-w-0 flex-1 pr-5">
                    <p className="truncate text-meta font-medium leading-4 text-ink">{task.title}</p>
                    {duration >= 45 ? (
                      <p className="truncate font-mono text-meta leading-4 tabular-nums text-muted">
                        {formatMinuteOfDay(start)}–{formatMinuteOfDay(start + duration)}
                      </p>
                    ) : null}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation()
                    onFocusBlock(task, duration)
                  }}
                  onPointerDown={(event) => event.stopPropagation()}
                  aria-label={`Focus for ${duration} minutes on “${task.title}”`}
                  title={`Focus · ${duration}m`}
                  className="absolute right-0.5 top-0.5 inline-flex h-4 shrink-0 items-center gap-0.5 rounded-[4px] border border-line bg-surface px-1 text-meta font-medium leading-none text-ink opacity-0 transition-opacity duration-150 hover:border-line-strong hover:bg-raised focus-visible:opacity-100 group-hover/block:opacity-100 group-focus-within/block:opacity-100"
                >
                  <Play className="size-2.5" fill="currentColor" aria-hidden="true" />
                  Focus
                </button>

                {task.editable ? (
                  <div
                    role="separator"
                    aria-orientation="horizontal"
                    aria-label={`Resize “${task.title}” block`}
                    onPointerDown={(event) => beginBlockDrag(event, task, 'resize')}
                    className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize touch-none"
                  >
                    <span className="mx-auto block h-0.5 w-5 rounded-full bg-line-strong opacity-0 transition-opacity group-hover/block:opacity-100" />
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      </div>

      <p className="hidden font-mono text-meta text-muted lg:block">
        {blocks.length === 0
          ? 'Drag a task here or use + Schedule.'
          : 'Drag blocks to move · pull the bottom edge to resize in 15m steps'}
      </p>
    </section>
  )
}
