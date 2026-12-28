'use client'

import { useState } from 'react'
import { Check, Copy, Sunset, Timer } from 'lucide-react'
import { accentDotClass } from '@/lib/workspace/accents'
import { formatDuration } from '@/lib/workspace/dates'
import {
  buildFocusRhythm14Days,
  type FocusRhythmDay,
  type RhythmHistoryMap,
} from '@/lib/workspace/focus-rhythm'
import type { TodayPayload } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'

const INTENSITY_OPACITY = [0.08, 0.28, 0.5, 0.74, 1] as const

interface StandupPopoverProps {
  payload: TodayPayload | null
  rhythmHistory: RhythmHistoryMap
  copied: boolean
  onCopy: () => void
  onOpenShutdown: () => void
}

function formatDayHeading(day: string): string {
  const [year, month, date] = day.split('-').map(Number)
  if (!year || !month || !date) return day
  return new Date(year, month - 1, date).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}

export function StandupPopoverContent({
  payload,
  rhythmHistory,
  copied,
  onCopy,
  onOpenShutdown,
}: StandupPopoverProps) {
  const [hoveredDay, setHoveredDay] = useState<FocusRhythmDay | null>(null)

  if (!payload) {
    return <p className="w-[320px] p-1 text-ui text-muted">Loading today’s log…</p>
  }

  const rhythmDays = buildFocusRhythm14Days(rhythmHistory, {
    day: payload.day,
    focusSeconds: payload.focus.seconds,
    tasksCompleted: payload.completedToday.length,
  })

  return (
    <div className="flex w-[min(340px,80vw)] flex-col gap-0 overflow-hidden">
      {/* Header */}
      <div className="flex items-baseline justify-between gap-2 pb-2.5">
        <h3 className="text-[13px] font-semibold tracking-tight text-ink">Today’s Log</h3>
        <span className="font-mono text-[11px] tabular-nums text-muted">{formatDayHeading(payload.day)}</span>
      </div>

      {/* Hardware readout strip */}
      <div className="grid grid-cols-3 divide-x divide-line overflow-hidden rounded-[9px] border border-line bg-recessed/70 font-mono text-[12px] tabular-nums">
        <div className="px-2.5 py-2">
          <div className="text-[10px] uppercase tracking-wider text-dim">Done</div>
          <div className="mt-0.5 text-[14px] font-semibold text-ink">{payload.completedToday.length}</div>
        </div>
        <div className="px-2.5 py-2">
          <div className="text-[10px] uppercase tracking-wider text-dim">Focus</div>
          <div className="mt-0.5 text-[14px] font-semibold text-accent">{formatDuration(payload.focus.seconds)}</div>
        </div>
        <div className="px-2.5 py-2">
          <div className="text-[10px] uppercase tracking-wider text-dim">Pomos</div>
          <div className="mt-0.5 text-[14px] font-semibold text-ink">{payload.focus.pomodoros}</div>
        </div>
      </div>

      {/* 14-Day Focus Rhythm Strip (real data only; clean empty baseline bars) */}
      <div className="mt-3 rounded-[9px] border border-line bg-recessed/35 px-3 py-2.5" data-testid="focus-rhythm-strip">
        <div className="mb-2 flex items-center justify-between gap-2 font-mono text-[10px]">
          <span className="uppercase tracking-[0.14em] text-dim">14-Day Rhythm</span>
          <span className="truncate tabular-nums text-muted">
            {hoveredDay
              ? `${hoveredDay.label} · ${formatDuration(hoveredDay.focusSeconds)} · ${hoveredDay.tasksCompleted} ${hoveredDay.tasksCompleted === 1 ? 'task' : 'tasks'}`
              : 'Hover bar for detail'}
          </span>
        </div>

        <div className="flex h-[32px] items-end justify-between gap-[4px]">
          {rhythmDays.map((day, idx) => {
            const isToday = idx === rhythmDays.length - 1
            const heightPct = day.intensity === 0 ? 18 : 26 + day.intensity * 18
            return (
              <button
                key={day.dateIso}
                type="button"
                aria-label={`${day.label}: ${formatDuration(day.focusSeconds)}, ${day.tasksCompleted} tasks`}
                onMouseEnter={() => setHoveredDay(day)}
                onMouseLeave={() => setHoveredDay(null)}
                onFocus={() => setHoveredDay(day)}
                onBlur={() => setHoveredDay(null)}
                className="group relative flex h-full flex-1 flex-col items-center justify-end"
              >
                <span
                  className={cn(
                    'w-full origin-bottom rounded-[2px] transition-transform duration-150 group-hover:scale-y-110',
                    isToday && 'ring-1 ring-accent/60 ring-offset-1 ring-offset-surface',
                  )}
                  style={{
                    height: `${heightPct}%`,
                    backgroundColor: day.intensity === 0 ? 'var(--border-strong)' : 'var(--accent)',
                    opacity: day.intensity === 0 ? 0.35 : INTENSITY_OPACITY[day.intensity],
                  }}
                />
              </button>
            )
          })}
        </div>

        <div className="mt-1 flex items-center justify-between font-mono text-[9px] uppercase tracking-wider text-dim">
          <span>{rhythmDays[0]?.label ?? ''}</span>
          <span>Today</span>
        </div>
      </div>

      {/* Completed & Focus lists */}
      <div className="scroll-thin mt-3 max-h-[190px] space-y-3 overflow-y-auto pr-0.5">
        <section className="flex flex-col gap-1.5" aria-label="Completed today">
          <h4 className="font-mono text-[10px] uppercase tracking-[0.14em] text-dim">Completed today</h4>
          {payload.completedToday.length === 0 ? (
            <p className="text-[12px] text-muted">No tasks completed yet today.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {payload.completedToday.map((task) => (
                <li key={`${task.boardId}-${task.id}`} className="flex min-w-0 items-center gap-1.5 text-[12px] text-ink">
                  <Check className="size-3.5 shrink-0 text-break-accent" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{task.title}</span>
                  <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', accentDotClass(task.boardAccent))} />
                  <span className="max-w-[82px] shrink-0 truncate font-mono text-[10px] text-dim">{task.boardTitle}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="flex flex-col gap-1.5 border-t border-line pt-2.5" aria-label="Focus sessions">
          <h4 className="font-mono text-[10px] uppercase tracking-[0.14em] text-dim">Focus logged</h4>
          {payload.focus.entries.length === 0 ? (
            <p className="text-[12px] text-muted">No focus sessions logged yet.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {payload.focus.entries.map((entry) => (
                <li key={`${entry.boardId}-${entry.taskId}`} className="flex min-w-0 items-center gap-1.5 text-[12px] text-muted">
                  <Timer className="size-3 shrink-0 text-accent" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-ink">{entry.title}</span>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums">
                    {formatDuration(entry.seconds)}
                    {entry.pomodoros > 0 ? ` · ${entry.pomodoros}×` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Footer CTAs */}
      <div className="mt-3 flex items-center gap-2 border-t border-line pt-2.5">
        <button
          type="button"
          onClick={onCopy}
          className="lab-press inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-[8px] bg-accent px-3 text-[12px] font-medium text-on-accent hover:opacity-90"
        >
          {copied ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy Standup'}
        </button>
        <button
          type="button"
          onClick={onOpenShutdown}
          data-testid="wrap-day-btn"
          title="Start End-of-Day Shutdown Ritual (Shift+W)"
          className="lab-press inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-[8px] border border-line-strong bg-surface px-2.5 text-[12px] font-medium text-ink hover:border-accent/60"
        >
          <Sunset className="size-3.5 text-accent" aria-hidden="true" />
          Wrap Day
        </button>
      </div>
    </div>
  )
}
