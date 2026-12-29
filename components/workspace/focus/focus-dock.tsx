'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  Check,
  Layers,
  LayoutGrid,
  ListTodo,
  Maximize2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipForward,
  Square,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { accentDotClass } from '@/lib/workspace/accents'
import { formatDuration } from '@/lib/workspace/dates'
import type { BoardAccent, TodayPayload } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'
import { QuickCaptureDialog } from '../quick-capture-dialog'
import { SessionTicketToast } from '../session-ticket-toast'
import { StandupPopoverContent } from '../standup-popover'
import { IconButton } from '../ui/button'
import { Popover } from '../ui/floating'
import { useWorkspace } from '../workspace-provider'
import { useFocus } from './focus-provider'
import { Odometer } from './odometer'

const SPRING = { type: 'spring' as const, stiffness: 420, damping: 36, mass: 0.88 }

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

function MiniRing({ progress, running }: { progress: number; running: boolean }) {
  const radius = 9
  const circumference = 2 * Math.PI * radius
  const clamped = Math.max(0, Math.min(1, progress))
  return (
    <div className="relative flex size-[22px] shrink-0 items-center justify-center">
      <svg viewBox="0 0 24 24" className="size-[22px] text-accent" aria-hidden="true">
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
      <span
        aria-hidden="true"
        className={cn(
          'absolute size-1.5 rounded-full bg-accent',
          running && 'animate-led-pulse',
        )}
      />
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
      className="pointer-events-auto relative overflow-hidden rounded-full border border-line-strong bg-dock shadow-modal"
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
      <motion.span
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-[2px] origin-left bg-accent"
        initial={{ scaleX: 1 }}
        animate={{ scaleX: 0 }}
        transition={{ duration: durationMs / 1000, ease: 'linear' }}
      />
    </motion.div>
  )
}

interface FocusDockProps {
  accent: BoardAccent
}

export function FocusDock({ accent }: FocusDockProps) {
  const {
    route,
    today,
    undoBar,
    undoPendingDelete,
    pushToast,
    openTriage,
    openShutdown,
    captureOpen,
    setCaptureOpen,
    capturePrefill,
    setCapturePrefill,
    rhythmHistory,
    activeTicket,
    dismissTicket,
  } = useWorkspace()
  const focus = useFocus()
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
  const hasEditableBoard = Boolean(today?.boards.some((item) => item.editable))

  const triageCount = useMemo(() => {
    if (!today) return 0
    return today.attachable.filter((task) => {
      if (!task.editable || task.completed || task.isTodayFocus) return false
      const overdue = task.dueDate !== null && task.dueDate < today.day
      const title = task.columnTitle.trim().toLowerCase()
      return overdue || title === 'backlog' || title === 'todo' || title === 'to do' || title === 'inbox' || !task.dueDate
    }).length
  }, [today])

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

  const isBoards = route.name === 'dashboard' || route.name === 'board'
  const isToday = route.name === 'today'

  return (
    <>
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[72] flex flex-col items-center gap-2 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        {/* Thermal Session Ticket receipt toast above the dock */}
        <AnimatePresence initial={false}>
          {activeTicket ? (
            <SessionTicketToast key={activeTicket.id} ticket={activeTicket} onDismiss={dismissTicket} />
          ) : null}
        </AnimatePresence>

        {/* Soft-delete 5s Undo pill */}
        <AnimatePresence initial={false}>
          {undoBar ? (
            <UndoBarItem key={undoBar.id} message={undoBar.message} durationMs={undoBar.durationMs} onUndo={undoPendingDelete} />
          ) : null}
        </AnimatePresence>

        {/* Floating Dynamic Focus Island */}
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
                initial={{ opacity: 0, y: 10, scale: 0.96, filter: 'blur(2px)' }}
                animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
                exit={{ opacity: 0, y: 8, scale: 0.96, filter: 'blur(2px)', transition: { duration: 0.12 } }}
                transition={{ ...SPRING, opacity: { duration: 0.16 }, filter: { duration: 0.16 } }}
                aria-label="Active focus timer"
                className={cn(
                  'flex h-12 max-w-full items-center gap-1 rounded-full border border-line-strong bg-dock/95 pl-3 pr-1.5 shadow-modal backdrop-blur',
                  running && 'dock-active-glow',
                )}
              >
                <span className="inline-flex min-w-0 max-w-[76px] items-center gap-1.5 sm:max-w-[180px]">
                  <span
                    aria-hidden="true"
                    className={cn('size-2 shrink-0 rounded-full', accentDotClass(attachment?.accent ?? accent))}
                  />
                  <span className="truncate text-[13px] font-medium text-ink">
                    {attachment?.title ?? focus.state.sessionLabel ?? 'Free focus'}
                  </span>
                </span>

                <span className="ml-1 flex items-center gap-2">
                  <MiniRing progress={focus.progress} running={running} />
                  <Odometer value={focus.display} className="text-[15px] font-medium text-ink" />
                </span>

                {focus.state.mode === 'pomodoro' ? (
                  <span className="ml-0.5 hidden items-center gap-1 sm:inline-flex" aria-hidden="true">
                    {[0, 1, 2, 3].map((idx) => (
                      <span
                        key={idx}
                        className={cn(
                          'size-1.5 rounded-full',
                          idx < focus.state.cycleCount ? 'bg-accent' : 'bg-line-strong',
                        )}
                      />
                    ))}
                  </span>
                ) : (
                  <span className="ml-0.5 hidden rounded-[4px] border border-line bg-recessed px-1 font-mono text-[9px] text-dim sm:inline-flex">
                    SW
                  </span>
                )}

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
                  <IconButton
                    label="Reset timer"
                    size="sm"
                    onClick={focus.reset}
                    className="hidden rounded-full sm:inline-flex"
                  >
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
                      className="size-7 rounded-full text-accent hover:bg-accent-soft hover:text-accent sm:size-8"
                    >
                      <Check className="size-3.5" aria-hidden="true" />
                    </IconButton>
                  ) : null}
                  <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-line" />
                  <IconButton
                    label="Expand focus stage"
                    size="sm"
                    onClick={focus.openStage}
                    className="size-7 rounded-full sm:size-8"
                  >
                    <Maximize2 className="size-3.5" aria-hidden="true" />
                  </IconButton>
                  <button
                    type="button"
                    onClick={focus.endSession}
                    aria-label="Stop and exit focus timer"
                    title="Stop & exit focus"
                    data-focus-stop="dock"
                    className="lab-press inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-danger transition-colors duration-[120ms] hover:border-danger/50 hover:bg-danger-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:text-muted sm:hover:text-danger"
                  >
                    <Square className="size-3" fill="currentColor" aria-hidden="true" />
                  </button>
                </span>
              </motion.div>
            ) : (
              <motion.div
                key="idle-pill"
                layout
                initial={{ opacity: 0, y: 10, scale: 0.96, filter: 'blur(2px)' }}
                animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
                exit={{ opacity: 0, y: 8, scale: 0.96, filter: 'blur(2px)', transition: { duration: 0.12 } }}
                transition={{ ...SPRING, opacity: { duration: 0.16 }, filter: { duration: 0.16 } }}
                aria-label="Focus dock"
                className="flex h-12 max-w-full items-center gap-0.5 rounded-full border border-line-strong bg-dock/95 px-1.5 shadow-modal backdrop-blur"
              >
                <nav aria-label="Primary" className="flex shrink-0 items-center gap-0.5">
                  <Link
                    href="/today"
                    aria-current={isToday ? 'page' : undefined}
                    className={cn(
                      'inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium transition-colors duration-[120ms]',
                      isToday ? 'bg-raised text-ink' : 'text-muted hover:bg-raised/70 hover:text-ink',
                    )}
                  >
                    <ListTodo className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="hidden sm:inline">Today</span>
                  </Link>
                  <Link
                    href="/"
                    aria-current={isBoards ? 'page' : undefined}
                    className={cn(
                      'inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium transition-colors duration-[120ms]',
                      isBoards ? 'bg-raised text-ink' : 'text-muted hover:bg-raised/70 hover:text-ink',
                    )}
                  >
                    <LayoutGrid className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="hidden sm:inline">Boards</span>
                  </Link>
                </nav>

                <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-line sm:mx-1" />

                {hasEditableBoard ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setCaptureOpen(true)}
                      aria-label="Quick capture a task"
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2 text-[13px] font-medium text-ink transition-colors duration-[120ms] hover:bg-raised sm:px-2.5"
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                      <span className="hidden sm:inline">Capture</span>
                    </button>

                    <button
                      type="button"
                      onClick={openTriage}
                      aria-label="Open Rapid-Fire Triage Deck"
                      className="hidden h-8 shrink-0 items-center gap-1 rounded-full px-2 text-[13px] font-medium text-muted transition-colors duration-[120ms] hover:bg-raised hover:text-ink sm:inline-flex"
                    >
                      <Layers className="size-3.5" aria-hidden="true" />
                      <span className="hidden lg:inline">Triage</span>
                      {triageCount > 0 ? (
                        <span className="rounded-full bg-raised px-1.5 font-mono text-[10px] tabular-nums text-ink">
                          {triageCount}
                        </span>
                      ) : null}
                    </button>
                  </>
                ) : null}

                <span aria-hidden="true" className="mx-0.5 hidden h-5 w-px shrink-0 bg-line sm:mx-1 sm:block" />

                <Popover
                  label="Today’s log"
                  align="end"
                  minWidth={340}
                  className="p-3.5"
                  renderTrigger={(props) => (
                    <button
                      {...props}
                      aria-label={`Today’s log: ${summaryLabel}. Open log`}
                      className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full px-2 font-mono text-[11px] tabular-nums text-muted transition-colors duration-[120ms] hover:bg-raised hover:text-ink"
                    >
                      {summaryLabel}
                    </button>
                  )}
                >
                  <StandupPopoverContent
                    payload={today}
                    rhythmHistory={rhythmHistory}
                    copied={copied}
                    onCopy={() => void handleCopyStandup()}
                    onOpenShutdown={openShutdown}
                  />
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
                  className="lab-press ml-0.5 inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-accent px-3 text-[13px] font-medium text-on-accent hover:opacity-90"
                >
                  <Play className="size-3.5" fill="currentColor" aria-hidden="true" />
                  Focus
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </div>

      {hasEditableBoard ? (
        <QuickCaptureDialog
          open={captureOpen}
          initialText={capturePrefill}
          onClose={() => {
            setCaptureOpen(false)
            setCapturePrefill('')
          }}
          defaultBoardId={route.name === 'board' ? route.boardId : null}
        />
      ) : null}
    </>
  )
}
