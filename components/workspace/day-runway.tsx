'use client'

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { CalendarArrowDown, Play, X } from 'lucide-react'
import { downloadDayRunwayIcs } from '@/lib/workspace/calendar-ics'
import {
  DEFAULT_BLOCK_MINUTES,
  MAX_BLOCK_MINUTES,
  MIN_BLOCK_MINUTES,
  RUNWAY_END_MINUTE,
  RUNWAY_START_MINUTE,
  clampBlockDuration,
  clampBlockStart,
  formatMinuteOfDay,
  layoutOverlappingBlocks,
  snapMinute,
} from '@/lib/workspace/schedule'
import { getBoardAccentCssVar } from '@/lib/workspace/visual-tokens'
import type { TaskSchedule, TodayTask } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'

export const TASK_DRAG_MIME = 'application/x-lab-todo-task'

const PX_PER_MINUTE = 1 // 60px per hour, 15px per 15m tick
const FIRST_HOUR = RUNWAY_START_MINUTE / 60
const LAST_HOUR = RUNWAY_END_MINUTE / 60
const HOURS = Array.from({ length: LAST_HOUR - FIRST_HOUR + 1 }, (_, i) => FIRST_HOUR + i)
const TOTAL_HEIGHT = (RUNWAY_END_MINUTE - RUNWAY_START_MINUTE) * PX_PER_MINUTE

interface BlockPreview {
  taskId: string
  boardId: string
  start: number
  duration: number
}

interface DayRunwayProps {
  day: string
  tasks: TodayTask[]
  onSchedule: (task: TodayTask, schedule: TaskSchedule) => void
  onUnschedule: (task: TodayTask) => void
  onFocusBlock: (task: TodayTask, minutes: number) => void
  onExportIcs?: (count: number, filename: string) => void
  active?: boolean
  className?: string
}

export function DayRunway({
  day,
  tasks,
  onSchedule,
  onUnschedule,
  onFocusBlock,
  onExportIcs,
  active = false,
  className,
}: DayRunwayProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const [nowMinute, setNowMinute] = useState<number | null>(null)
  const [preview, setPreview] = useState<BlockPreview | null>(null)
  const [dropPreview, setDropPreview] = useState<number | null>(null)

  const scheduledBlocks = useMemo(
    () =>
      tasks.filter(
        (task): task is TodayTask & { scheduledStartMinute: number; scheduledDurationMinutes: number } =>
          !task.completed &&
          task.scheduledDate === day &&
          typeof task.scheduledStartMinute === 'number' &&
          typeof task.scheduledDurationMinutes === 'number',
      ),
    [tasks, day],
  )

  useEffect(() => {
    const update = () => {
      const now = new Date()
      setNowMinute(now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60)
    }
    update()
    const timer = window.setInterval(update, 30_000)
    return () => window.clearInterval(timer)
  }, [])

  const scrollRunwayToNow = useCallback(() => {
    const el = scrollRef.current
    if (!el || el.clientHeight === 0) return
    const earliest =
      scheduledBlocks.length > 0 ? Math.min(...scheduledBlocks.map((b) => b.scheduledStartMinute)) : null
    const now = new Date()
    const nowMin = now.getHours() * 60 + now.getMinutes()
    const target =
      earliest !== null
        ? Math.max(RUNWAY_START_MINUTE, earliest - 45)
        : Math.max(RUNWAY_START_MINUTE, Math.min(RUNWAY_END_MINUTE - 180, nowMin - 60))
    el.scrollTop = Math.max(0, (target - RUNWAY_START_MINUTE) * PX_PER_MINUTE)
  }, [scheduledBlocks])

  useEffect(() => {
    scrollRunwayToNow()
  }, [scrollRunwayToNow])

  useEffect(() => {
    if (active) scrollRunwayToNow()
  }, [active, scrollRunwayToNow])

  const effectiveBlocks = useMemo(
    () =>
      scheduledBlocks.map((block) =>
        preview && preview.taskId === block.id && preview.boardId === block.boardId
          ? {
              ...block,
              scheduledStartMinute: preview.start,
              scheduledDurationMinutes: preview.duration,
            }
          : block,
      ),
    [scheduledBlocks, preview],
  )

  const positioned = useMemo(() => layoutOverlappingBlocks(effectiveBlocks), [effectiveBlocks])
  const totalScheduledMinutes = effectiveBlocks.reduce((acc, b) => acc + b.scheduledDurationMinutes, 0)

  function minuteAt(clientY: number): number {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect) return RUNWAY_START_MINUTE
    return (clientY - rect.top) / PX_PER_MINUTE + RUNWAY_START_MINUTE
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (
      !event.dataTransfer.types.includes(TASK_DRAG_MIME) &&
      !event.dataTransfer.types.includes('text/plain')
    ) {
      return
    }
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setDropPreview(clampBlockStart(snapMinute(minuteAt(event.clientY), 'floor'), DEFAULT_BLOCK_MINUTES))
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
    setDropPreview(null)
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDropPreview(null)
    const raw = event.dataTransfer.getData(TASK_DRAG_MIME) || event.dataTransfer.getData('text/plain')
    if (!raw) return
    let payload: { taskId?: string; boardId?: string } | null = null
    try {
      payload = JSON.parse(raw) as { taskId?: string; boardId?: string }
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
    setPreview({ taskId: task.id, boardId: task.boardId, start: nextStart, duration: nextDuration })

    const handleMove = (moveEvent: PointerEvent) => {
      const deltaMinutes = snapMinute((moveEvent.clientY - pointerStartY) / PX_PER_MINUTE)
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
      setPreview({ taskId: task.id, boardId: task.boardId, start: nextStart, duration: nextDuration })
    }

    const finish = () => {
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      setPreview(null)
      // Commit scheduleTask ONLY on drop / resize end — zero mid-drag API writes.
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

  const showNowNeedle = nowMinute !== null && nowMinute >= RUNWAY_START_MINUTE && nowMinute <= RUNWAY_END_MINUTE
  const nowTop = nowMinute !== null ? (nowMinute - RUNWAY_START_MINUTE) * PX_PER_MINUTE : 0

  return (
    <div
      className={cn(
        'card-specular flex flex-col overflow-hidden rounded-[14px] border border-line bg-surface',
        className,
      )}
      data-testid="day-runway"
    >
      {/* Header strip */}
      <div className="flex items-center justify-between gap-2 border-b border-line bg-recessed/55 px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="size-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
          <h2 className="truncate font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-ink">
            Day Runway
          </h2>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="font-mono text-[11px] tabular-nums text-muted">
            {totalScheduledMinutes > 0
              ? `${Math.floor(totalScheduledMinutes / 60)}h ${totalScheduledMinutes % 60}m booked`
              : '08:00 – 20:00'}
          </span>
          <button
            type="button"
            disabled={scheduledBlocks.length === 0}
            onClick={() => {
              const { count, filename } = downloadDayRunwayIcs(day, scheduledBlocks)
              if (count > 0) onExportIcs?.(count, filename)
            }}
            aria-label="Export today's Day Runway blocks as .ics"
            title={
              scheduledBlocks.length === 0
                ? 'Schedule a block to export .ics'
                : `Export ${scheduledBlocks.length} scheduled ${scheduledBlocks.length === 1 ? 'block' : 'blocks'} (.ics)`
            }
            data-runway-export-ics="true"
            className="lab-press inline-flex h-6 shrink-0 items-center gap-1 rounded-[6px] border border-line bg-surface px-1.5 font-mono text-[10px] font-medium text-muted transition-colors duration-[120ms] hover:border-line-strong hover:text-ink disabled:cursor-default disabled:opacity-40 disabled:hover:border-line disabled:hover:text-muted"
          >
            <CalendarArrowDown className="size-3 shrink-0" aria-hidden="true" />
            <span>.ics</span>
          </button>
        </div>
      </div>

      {/* Two-column scrollable track: dedicated left timestamp gutter + separate grid track */}
      <div
        ref={scrollRef}
        className="scroll-thin relative min-h-[240px] max-h-[calc(100dvh-470px)] overflow-y-auto px-2 py-3 sm:px-3 lg:min-h-[340px] lg:max-h-[calc(100vh-370px)]"
      >
        <div className="relative flex" style={{ height: TOTAL_HEIGHT }}>
          {/* Dedicated left timestamp gutter — hairlines & needle NEVER slice across labels */}
          <div className="relative w-[46px] shrink-0 select-none pr-2 text-right font-mono text-[11px] tabular-nums text-dim">
            {HOURS.map((hour) => {
              const top = (hour * 60 - RUNWAY_START_MINUTE) * PX_PER_MINUTE
              return (
                <div key={hour} className="absolute right-2 -translate-y-1/2 leading-none" style={{ top }}>
                  {String(hour).padStart(2, '0')}:00
                </div>
              )
            })}
          </div>

          {/* Interactive grid/drop track */}
          <div
            ref={trackRef}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            data-testid="day-runway-track"
            className={cn(
              'relative flex-1 rounded-r-[8px] border-l border-line transition-colors',
              dropPreview !== null && 'bg-accent-soft/40',
            )}
          >
            {/* Hour & half-hour hairlines strictly inside track */}
            {HOURS.map((hour) => {
              const top = (hour * 60 - RUNWAY_START_MINUTE) * PX_PER_MINUTE
              return (
                <div key={hour}>
                  <div
                    className="pointer-events-none absolute inset-x-0 border-t border-line/80"
                    style={{ top }}
                  />
                  {hour < LAST_HOUR ? (
                    <div
                      className="pointer-events-none absolute inset-x-0 border-t border-dashed border-line/45"
                      style={{ top: top + 30 * PX_PER_MINUTE }}
                    />
                  ) : null}
                </div>
              )
            })}

            {/* Live current-time needle strictly inside track */}
            {showNowNeedle ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 z-30 flex items-center"
                style={{ top: nowTop }}
              >
                <span className="relative -ml-[4.5px] flex size-2 items-center justify-center">
                  <span className="animate-now-bead absolute inset-0 rounded-full bg-accent" />
                  <span className="relative size-2 rounded-full bg-accent ring-2 ring-surface" />
                </span>
                <span className="h-[1.5px] flex-1 bg-accent/85" />
              </div>
            ) : null}

            {/* Drop preview */}
            {dropPreview !== null ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-1 z-20 flex items-start rounded-[6px] border border-dashed border-accent bg-accent-soft px-2 py-1 font-mono text-[11px] text-accent"
                style={{
                  top: (dropPreview - RUNWAY_START_MINUTE) * PX_PER_MINUTE,
                  height: DEFAULT_BLOCK_MINUTES * PX_PER_MINUTE,
                }}
              >
                {formatMinuteOfDay(dropPreview)} · Drop
              </div>
            ) : null}

            {/* Empty drop-zone hint */}
            {effectiveBlocks.length === 0 && dropPreview === null ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-3 top-6 z-10 flex h-[120px] items-center justify-center rounded-[10px] border border-dashed border-line-strong/80 bg-recessed/35 px-4 text-center"
              >
                <span className="font-mono text-[11px] text-dim">Drag any task here or click Schedule</span>
              </div>
            ) : null}

            {/* Timeblocks with automatic side-by-side overlap lanes */}
            {positioned.map(({ item: task, lane, laneCount }) => {
              const isDraggingThis =
                preview !== null && preview.taskId === task.id && preview.boardId === task.boardId
              const top = (task.scheduledStartMinute - RUNWAY_START_MINUTE) * PX_PER_MINUTE
              const height = Math.max(22, task.scheduledDurationMinutes * PX_PER_MINUTE)
              const widthPct = 100 / laneCount
              const leftPct = lane * widthPct
              const accentVar = getBoardAccentCssVar(task.boardAccent)

              return (
                <div
                  key={`${task.boardId}-${task.id}`}
                  role="group"
                  aria-label={`${task.title}, ${formatMinuteOfDay(task.scheduledStartMinute)} to ${formatMinuteOfDay(
                    task.scheduledStartMinute + task.scheduledDurationMinutes,
                  )}`}
                  title={`${task.title} · ${formatMinuteOfDay(task.scheduledStartMinute)}–${formatMinuteOfDay(
                    task.scheduledStartMinute + task.scheduledDurationMinutes,
                  )}`}
                  onPointerDown={(event) => beginBlockDrag(event, task, 'move')}
                  style={{
                    top,
                    height,
                    left: `calc(${leftPct}% + 4px)`,
                    width: `calc(${widthPct}% - 8px)`,
                    borderLeftColor: accentVar,
                  }}
                  className={cn(
                    'group/block absolute z-10 rounded-[6px] border border-l-[3px] border-line bg-surface px-2 py-1 shadow-pop transition-colors',
                    task.editable
                      ? 'cursor-grab touch-none hover:border-line-strong active:cursor-grabbing'
                      : 'cursor-default',
                    isDraggingThis ? 'z-40 overflow-visible border-accent ring-2 ring-accent-soft' : 'overflow-hidden',
                  )}
                >
                  {isDraggingThis ? (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -top-6 left-0 z-50 whitespace-nowrap rounded-[5px] border border-accent/60 bg-dock px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-accent shadow-pop"
                    >
                      {formatMinuteOfDay(task.scheduledStartMinute)}–
                      {formatMinuteOfDay(task.scheduledStartMinute + task.scheduledDurationMinutes)} ·{' '}
                      {task.scheduledDurationMinutes}m
                    </span>
                  ) : null}
                  <div className="flex min-w-0 items-start justify-between gap-1">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11px] font-medium leading-tight text-ink">{task.title}</p>
                      {task.scheduledDurationMinutes >= 45 ? (
                        <p className="mt-0.5 truncate font-mono text-[10px] tabular-nums text-muted">
                          {formatMinuteOfDay(task.scheduledStartMinute)}–
                          {formatMinuteOfDay(task.scheduledStartMinute + task.scheduledDurationMinutes)}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation()
                          onFocusBlock(task, task.scheduledDurationMinutes)
                        }}
                        onPointerDown={(event) => event.stopPropagation()}
                        aria-label={`Focus for ${task.scheduledDurationMinutes} minutes on “${task.title}”`}
                        title={`Focus · ${task.scheduledDurationMinutes}m`}
                        className="inline-flex size-5 shrink-0 items-center justify-center rounded-[4px] border border-line bg-recessed text-accent opacity-0 transition-opacity hover:border-accent/60 focus-visible:opacity-100 group-hover/block:opacity-100 group-focus-within/block:opacity-100"
                      >
                        <Play className="size-2.5" fill="currentColor" aria-hidden="true" />
                      </button>
                      {task.editable ? (
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            onUnschedule(task)
                          }}
                          onPointerDown={(event) => event.stopPropagation()}
                          aria-label={`Unschedule “${task.title}” from Day Runway`}
                          title="Unschedule block"
                          className="inline-flex size-5 shrink-0 items-center justify-center rounded-[4px] border border-line bg-recessed text-muted opacity-0 transition-opacity hover:border-danger/60 hover:text-danger focus-visible:opacity-100 group-hover/block:opacity-100 group-focus-within/block:opacity-100"
                        >
                          <X className="size-2.5" aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {task.editable ? (
                    <div
                      role="separator"
                      aria-orientation="horizontal"
                      aria-label={`Resize “${task.title}” block`}
                      onPointerDown={(event) => beginBlockDrag(event, task, 'resize')}
                      className="absolute inset-x-0 bottom-0 flex h-2 cursor-ns-resize touch-none items-center justify-center"
                    >
                      <span className="h-0.5 w-6 rounded-full bg-line-strong opacity-0 transition-opacity group-hover/block:opacity-100" />
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      <p className="border-t border-line bg-recessed/35 px-3.5 py-2 font-mono text-[11px] text-dim">
        {effectiveBlocks.length === 0
          ? 'Drag a task onto the track or click Schedule.'
          : 'Drag to move · pull bottom edge for 15m resize.'}
      </p>
    </div>
  )
}
