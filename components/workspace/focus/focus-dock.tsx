'use client'

import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  Check,
  Copy,
  LayoutGrid,
  ListTodo,
  Maximize2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  SkipForward,
  Timer,
  Undo2,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react'
import { accentDotClass } from '@/lib/workspace/accents'
import { formatDuration } from '@/lib/workspace/dates'
import type { BoardAccent, TodayPayload } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'
import { QuickCaptureDialog } from '../quick-capture-dialog'
import { IconButton } from '../ui/button'
import { Popover } from '../ui/floating'
import { useWorkspace, type Route } from '../workspace-provider'
import { useFocus } from './focus-provider'
import { Odometer } from './odometer'

const SPRING = { type: 'spring' as const, stiffness: 480, damping: 40, mass: 0.8 }

function formatDayHeading(day: string): string {
  const [year, month, date] = day.split('-').map(Number)
  if (!year || !month || !date) return day
  return new Date(year, month - 1, date).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}

function buildStandup(payload: TodayPayload): string {
  const lines: string[] = [`## Standup — ${formatDayHeading(payload.day)}`, '']
  lines.push(`**Done today (${payload.completedToday.length})**`)
  if (payload.completedToday.length === 0) lines.push('- Nothing completed yet')
  for (const task of payload.completedToday) lines.push(`- [x] ${task.title} — ${task.boardTitle}`)
  lines.push('')
  lines.push(
    `**Focus: ${formatDuration(payload.focus.seconds)} · ${payload.focus.pomodoros} ${payload.focus.pomodoros === 1 ? 'pomodoro' : 'pomodoros'}**`,
  )
  if (payload.focus.entries.length === 0) lines.push('- No focus sessions logged yet')
  for (const entry of payload.focus.entries) {
    lines.push(`- ${formatDuration(entry.seconds)} · ${entry.title} — ${entry.boardTitle}`)
  }
  return lines.join('\n')
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const area = document.createElement('textarea')
      area.value = text
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      const ok = document.execCommand('copy')
      area.remove()
      return ok
    } catch {
      return false
    }
  }
}

function MiniRing({ progress }: { progress: number }) {
  const radius = 9
  const circumference = 2 * Math.PI * radius
  const clamped = Math.max(0, Math.min(1, progress))
  return (
    <svg viewBox="0 0 24 24" className="size-[22px] shrink-0 text-accent" aria-hidden="true">
      <circle cx="12" cy="12" r={radius} fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth="2.5" />
      <circle
        cx="12"
        cy="12"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - clamped)}
        transform="rotate(-90 12 12)"
        style={{ transition: 'stroke-dashoffset 320ms linear' }}
      />
    </svg>
  )
}

function DockNavButton({
  active,
  icon: Icon,
  label,
  onClick,
}: {
  active: boolean
  icon: typeof ListTodo
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      aria-label={label}
      className={cn(
        'inline-flex h-8 items-center gap-1.5 rounded-full px-2 text-ui font-medium transition-colors duration-[120ms] sm:px-2.5',
        active ? 'bg-raised text-ink' : 'text-muted hover:bg-raised hover:text-ink',
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="hidden sm:inline">{label}</span>
    </button>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-card border border-line bg-canvas px-2.5 py-2">
      <p className="font-mono text-title font-semibold leading-5 tabular-nums text-ink">{value}</p>
      <p className="text-meta text-muted">{label}</p>
    </div>
  )
}

function TodayLogCard({
  payload,
  copied,
  onCopy,
}: {
  payload: TodayPayload | null
  copied: boolean
  onCopy: () => void
}) {
  if (!payload) {
    return <p className="w-[300px] p-1 text-ui text-muted">Loading today’s log…</p>
  }
  return (
    <div className="flex w-[300px] max-w-[76vw] flex-col gap-3.5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-ui font-semibold text-ink">Today’s log</h3>
        <span className="font-mono text-meta text-muted">{formatDayHeading(payload.day)}</span>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <Stat label="Done" value={String(payload.completedToday.length)} />
        <Stat label="Focus" value={formatDuration(payload.focus.seconds)} />
        <Stat label="Pomodoros" value={String(payload.focus.pomodoros)} />
      </div>

      <section className="flex flex-col gap-1.5" aria-label="Completed today">
        <h4 className="text-meta font-medium text-muted">Completed</h4>
        {payload.completedToday.length === 0 ? (
          <p className="text-ui text-muted">Nothing completed yet.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {payload.completedToday.map((task) => (
              <li key={`${task.boardId}-${task.id}`} className="flex min-w-0 items-center gap-1.5 text-ui text-ink">
                <Check className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{task.title}</span>
                <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', accentDotClass(task.boardAccent))} />
                <span className="max-w-[88px] shrink-0 truncate text-meta text-muted">{task.boardTitle}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-1.5" aria-label="Focus sessions">
        <h4 className="text-meta font-medium text-muted">Focus sessions</h4>
        {payload.focus.entries.length === 0 ? (
          <p className="text-ui text-muted">No focus logged yet.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {payload.focus.entries.map((entry) => (
              <li key={`${entry.boardId}-${entry.taskId}`} className="flex min-w-0 items-center gap-1.5 text-ui text-ink">
                <Timer className="size-3.5 shrink-0 text-muted" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{entry.title}</span>
                <span className="shrink-0 font-mono text-meta tabular-nums text-muted">
                  {formatDuration(entry.seconds)}
                  {entry.pomodoros > 0 ? ` · ${entry.pomodoros}×` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <button
        type="button"
        onClick={onCopy}
        className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-card border border-line bg-surface px-3 text-ui font-medium text-ink transition-colors duration-[120ms] hover:border-line-strong hover:bg-raised"
      >
        {copied ? <Check className="size-3.5 text-accent" aria-hidden="true" /> : <Copy className="size-3.5 text-muted" aria-hidden="true" />}
        {copied ? 'Copied standup' : 'Copy as Markdown Standup'}
      </button>
    </div>
  )
}

function UndoBarItem({ message, durationMs, onUndo }: { message: string; durationMs: number; onUndo: () => void }) {
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 6, scale: 0.97, transition: { duration: 0.12 } }}
      transition={{ ...SPRING, opacity: { duration: 0.16 } }}
      role="status"
      aria-live="polite"
      className="pointer-events-auto relative overflow-hidden rounded-full border border-line bg-surface shadow-pop"
    >
      <div className="flex h-10 items-center gap-1 pl-4 pr-1.5">
        <span className="text-ui font-medium text-ink">{message}</span>
        <button
          type="button"
          onClick={onUndo}
          className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-ui font-medium text-accent transition-colors duration-[120ms] hover:bg-accent-soft"
        >
          <Undo2 className="size-3.5" aria-hidden="true" />
          Undo
        </button>
      </div>
      {/* Hairline countdown mirrors the 5-second undo window. */}
      <motion.span
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-px origin-left bg-accent"
        initial={{ scaleX: 1 }}
        animate={{ scaleX: 0 }}
        transition={{ duration: durationMs / 1000, ease: 'linear' }}
      />
    </motion.div>
  )
}

const ROUTE_BOARD: Route['name'] = 'board'

interface FocusDockProps {
  onOpenPalette: () => void
  /** The current route's accent, used when no task is attached. */
  accent: BoardAccent
}

export function FocusDock({ onOpenPalette, accent }: FocusDockProps) {
  const workspace = useWorkspace()
  const focus = useFocus()
  const { route, navigate, today, undoBar, undoPendingDelete, pushToast, openTriage } = workspace
  const [captureOpen, setCaptureOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const copiedTimer = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current)
    },
    [],
  )

  const attachment = focus.state.attachment
  const running = focus.state.status === 'running'
  const dockAccent = attachment ? attachment.accent : accent
  const doneCount = today?.completedToday.length ?? 0
  const summaryLabel = `${doneCount} done · ${formatDuration(today?.focus.seconds ?? 0)}`
  const active = focus.active

  async function handleCopyStandup() {
    if (!today) return
    const ok = await copyText(buildStandup(today))
    if (!ok) {
      pushToast({ message: 'Couldn’t copy the standup.', tone: 'danger' })
      return
    }
    setCopied(true)
    if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current)
    copiedTimer.current = window.setTimeout(() => setCopied(false), 1800)
    pushToast({ message: 'Standup copied.' })
  }

  function launchFocus() {
    if (focus.state.status !== 'running') focus.start()
    focus.openStage()
  }

  const isBoards = route.name === 'dashboard' || route.name === ROUTE_BOARD

  return (
    <>
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[72] flex flex-col items-center gap-2 px-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <AnimatePresence initial={false}>
          {undoBar ? (
            <UndoBarItem key={undoBar.id} message={undoBar.message} durationMs={undoBar.durationMs} onUndo={undoPendingDelete} />
          ) : null}
        </AnimatePresence>

        <motion.div
          layout
          data-accent={dockAccent}
          transition={{ layout: SPRING }}
          className="pointer-events-auto max-w-[calc(100vw-24px)]"
        >
          <AnimatePresence mode="popLayout" initial={false}>
            {active ? (
              <motion.div
                key="active-pill"
                layout
                initial={{ opacity: 0, y: 10, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.97, transition: { duration: 0.12 } }}
                transition={{ ...SPRING, opacity: { duration: 0.16 } }}
                aria-label="Active focus timer"
                className="flex h-12 max-w-full items-center gap-1 rounded-full border border-line bg-surface/95 pl-3 pr-1.5 shadow-pop backdrop-blur"
              >
                <span className="inline-flex min-w-0 max-w-[92px] items-center gap-1.5 sm:max-w-[190px]">
                  <span
                    aria-hidden="true"
                    className={cn('size-2 shrink-0 rounded-full', accentDotClass(attachment?.accent ?? accent))}
                  />
                  <span className="truncate text-ui font-medium text-ink">{attachment?.title ?? 'Free focus'}</span>
                </span>

                <span className="ml-1 flex items-center gap-2">
                  <MiniRing progress={focus.progress} />
                  <Odometer value={focus.display} className="text-title text-ink" />
                </span>

                <span className="ml-0.5 flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={focus.toggle}
                    aria-label={running ? 'Pause timer' : 'Resume timer'}
                    title={running ? 'Pause timer' : 'Resume timer'}
                    className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent transition-transform duration-[120ms] active:scale-95"
                  >
                    {running ? (
                      <Pause className="size-3.5" fill="currentColor" aria-hidden="true" />
                    ) : (
                      <Play className="size-3.5" fill="currentColor" aria-hidden="true" />
                    )}
                  </button>
                  <IconButton label="Reset timer" size="sm" onClick={focus.reset} className="rounded-full">
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                  </IconButton>
                  <IconButton
                    label={focus.state.phase === 'break' ? 'Skip break' : 'Skip interval'}
                    size="sm"
                    onClick={focus.skip}
                    className="hidden rounded-full sm:inline-flex"
                  >
                    <SkipForward className="size-3.5" aria-hidden="true" />
                  </IconButton>
                  {attachment?.editable ? (
                    <IconButton
                      label={`Complete “${attachment.title}” and log focus`}
                      size="sm"
                      onClick={() => void focus.completeAttached()}
                      className="rounded-full text-accent hover:bg-accent-soft hover:text-accent"
                    >
                      <Check className="size-3.5" aria-hidden="true" />
                    </IconButton>
                  ) : null}
                  <IconButton label="Expand focus stage" size="sm" onClick={focus.openStage} className="rounded-full">
                    <Maximize2 className="size-3.5" aria-hidden="true" />
                  </IconButton>
                </span>
              </motion.div>
            ) : (
              <motion.div
                key="idle-pill"
                layout
                initial={{ opacity: 0, y: 10, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.97, transition: { duration: 0.12 } }}
                transition={{ ...SPRING, opacity: { duration: 0.16 } }}
                aria-label="Focus dock"
                className="flex h-12 max-w-full items-center gap-0.5 rounded-full border border-line bg-surface/95 pl-1.5 pr-1.5 shadow-pop backdrop-blur"
              >
                <nav aria-label="Primary" className="flex shrink-0 items-center gap-0.5">
                  <DockNavButton
                    active={route.name === 'today'}
                    icon={ListTodo}
                    label="Today"
                    onClick={() => navigate({ name: 'today' })}
                  />
                  <DockNavButton active={isBoards} icon={LayoutGrid} label="Boards" onClick={() => navigate({ name: 'dashboard' })} />
                </nav>

                <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-line sm:mx-1" />

                <IconButton label="Search boards and tasks" onClick={onOpenPalette} className="shrink-0 rounded-full">
                  <Search className="size-3.5" aria-hidden="true" />
                </IconButton>

                {today?.boards.some((item) => item.editable) ? (
                  <IconButton
                    label="Triage overdue and Backlog tasks"
                    onClick={openTriage}
                    className="hidden shrink-0 rounded-full sm:inline-flex"
                  >
                    <Zap className="size-3.5" aria-hidden="true" />
                  </IconButton>
                ) : null}

                <button
                  type="button"
                  onClick={() => setCaptureOpen(true)}
                  aria-label="Quick capture a task"
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2 text-ui font-medium text-ink transition-colors duration-[120ms] hover:bg-raised sm:px-2.5"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Capture</span>
                </button>

                <span aria-hidden="true" className="mx-0.5 hidden h-5 w-px shrink-0 bg-line sm:block sm:mx-1" />

                <Popover
                  label="Today’s log"
                  align="end"
                  minWidth={320}
                  className="p-3.5"
                  renderTrigger={(props) => (
                    <button
                      {...props}
                      aria-label={`Today’s log: ${summaryLabel}. Open log`}
                      className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full px-2 font-mono text-meta tabular-nums text-muted transition-colors duration-[120ms] hover:bg-raised hover:text-ink"
                    >
                      {summaryLabel}
                    </button>
                  )}
                >
                  <TodayLogCard payload={today} copied={copied} onCopy={() => void handleCopyStandup()} />
                </Popover>

                <IconButton
                  label={focus.audioEnabled ? 'Mute focus sounds' : 'Unmute focus sounds'}
                  onClick={() => focus.setAudioEnabled(!focus.audioEnabled)}
                  aria-pressed={focus.audioEnabled}
                  className="shrink-0 rounded-full"
                >
                  {focus.audioEnabled ? (
                    <Volume2 className="size-3.5" aria-hidden="true" />
                  ) : (
                    <VolumeX className="size-3.5" aria-hidden="true" />
                  )}
                </IconButton>

                <button
                  type="button"
                  onClick={launchFocus}
                  className="ml-0.5 inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-accent px-3 text-ui font-medium text-on-accent transition-[background-color,transform] duration-[120ms] hover:bg-accent/90 active:scale-[0.98]"
                >
                  <Play className="size-3.5" fill="currentColor" aria-hidden="true" />
                  Focus
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </div>

      <QuickCaptureDialog
        open={captureOpen}
        onClose={() => setCaptureOpen(false)}
        defaultBoardId={route.name === 'board' ? route.boardId : null}
      />
    </>
  )
}
