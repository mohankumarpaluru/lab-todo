'use client'

import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  ArrowRight,
  AudioLines,
  Bell,
  BellOff,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { accentDotClass } from '@/lib/workspace/accents'
import { toggleChecklistItem } from '@/lib/workspace/checklist'
import { formatDueDate } from '@/lib/workspace/dates'
import { findInProgressMoveTarget, isFocusAllowedForTask } from '@/lib/workspace/focus-helpers'
import { getRepository } from '@/lib/workspace/repository-instance'
import type { Column } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'
import { MarkdownContent } from '../markdown-content'
import { Button, IconButton } from '../ui/button'
import { Kbd } from '../ui/bits'
import { useScrollLock } from '../ui/dialog'
import { DotSpotlight } from '../ui/dot-spotlight'
import { Segmented } from '../ui/segmented'
import { useWorkspace } from '../workspace-provider'
import { FOCUS_PRESETS, useFocus, type FocusMode } from './focus-provider'
import { Odometer } from './odometer'
import { Scratchpad } from './scratchpad'
import { SoundMixerPanel } from './sound-mixer-panel'

const DIAL_TICKS = Array.from({ length: 60 }, (_, index) => index)

function FocusDial({ progress, running }: { progress: number; running: boolean }) {
  const radius = 88
  const circumference = 2 * Math.PI * radius
  const clamped = Math.max(0, Math.min(1, progress))
  const activeTickCount = Math.round(clamped * 60)
  const beadAngle = (clamped * 360 - 90) * (Math.PI / 180)
  const beadX = 120 + Math.cos(beadAngle) * radius
  const beadY = 120 + Math.sin(beadAngle) * radius
  return (
    <svg viewBox="0 0 240 240" className="relative z-10 size-full" aria-hidden="true">
      <defs>
        <radialGradient id="focus-dial-face" cx="50%" cy="36%" r="72%">
          <stop offset="0%" stopColor="var(--bg-surface)" />
          <stop offset="72%" stopColor="var(--bg-recessed)" />
          <stop offset="100%" stopColor="var(--bg-raised)" />
        </radialGradient>
      </defs>
      <circle cx="120" cy="120" r="92" fill="url(#focus-dial-face)" stroke="var(--border-strong)" strokeWidth="1" />
      <circle cx="120" cy="120" r="90.5" fill="none" stroke="var(--bg-raised)" strokeWidth="1" />
      {DIAL_TICKS.map((tick) => {
        const major = tick % 5 === 0
        const lit = tick < activeTickCount
        const angle = (tick * 6 * Math.PI) / 180
        const inner = major ? 97 : 104
        const outer = 112
        const sin = Math.sin(angle)
        const cos = Math.cos(angle)
        return (
          <line
            key={tick}
            x1={120 + sin * inner}
            y1={120 - cos * inner}
            x2={120 + sin * outer}
            y2={120 - cos * outer}
            stroke="currentColor"
            strokeWidth={major ? (lit ? 2.1 : 1.8) : lit ? 1.3 : 1}
            strokeLinecap="round"
            style={{ transition: 'color 180ms ease, opacity 180ms ease' }}
            className={lit ? 'text-accent opacity-95' : major ? 'text-line-strong' : 'text-line'}
          />
        )
      })}
      <circle cx="120" cy="120" r={radius} fill="none" stroke="currentColor" strokeOpacity="0.16" strokeWidth="2.5" className="text-accent" />
      <circle
        cx="120"
        cy="120"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - clamped)}
        transform="rotate(-90 120 120)"
        className="text-accent"
        style={{ transition: 'stroke-dashoffset 340ms linear' }}
      />
      {clamped > 0.002 ? (
        <circle
          cx={beadX}
          cy={beadY}
          r={running ? 4.2 : 3.2}
          fill="var(--accent)"
          stroke="var(--bg-surface)"
          strokeWidth="1.5"
          style={{ transition: 'cx 340ms linear, cy 340ms linear' }}
        />
      ) : null}
    </svg>
  )
}

function PresetButton({
  active,
  children,
  onClick,
}: {
  active: boolean
  children: React.ReactNode
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'lab-press inline-flex h-8 items-center rounded-full border px-3 text-ui font-medium transition-colors duration-[120ms]',
        active
          ? 'border-accent bg-accent-soft text-ink'
          : 'border-line bg-surface text-muted hover:border-line-strong hover:text-ink',
      )}
    >
      {children}
    </button>
  )
}

export function FocusStage() {
  const focus = useFocus()
  const { today, board, updateTask, createTask, moveTask, permissions, pushToast } = useWorkspace()
  const { state, stageOpen: open } = focus
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [panel, setPanel] = useState<'tasks' | 'scratchpad'>('tasks')
  const [mixerOpen, setMixerOpen] = useState(false)
  const mixerRef = useRef<HTMLDivElement>(null)
  const [descriptionOverride, setDescriptionOverride] = useState<string | null>(null)
  const descriptionOverrideRef = useRef<string | null>(null)
  const [loadedBoardContext, setLoadedBoardContext] = useState<{
    key: string
    columns: Column[]
    columnId: string | null
  } | null>(null)
  const [movingToProgress, setMovingToProgress] = useState(false)
  const draftRef = useRef('')
  const focusRef = useRef(focus)
  focusRef.current = focus

  useScrollLock(open)

  const attachment = state.attachment
  const attachmentKey = attachment ? `${attachment.boardId}:${attachment.taskId}` : null

  const attachedTask = attachment
    ? (board?.id === attachment.boardId ? board.tasks.find((task) => task.id === attachment.taskId) : undefined) ??
      today?.attachable.find((task) => task.boardId === attachment.boardId && task.id === attachment.taskId) ??
      today?.tasks.find((task) => task.boardId === attachment.boardId && task.id === attachment.taskId) ??
      today?.completedToday.find((task) => task.boardId === attachment.boardId && task.id === attachment.taskId) ??
      null
    : null

  useEffect(() => {
    setEditing(false)
    draftRef.current = ''
    setDraft('')
    descriptionOverrideRef.current = null
    setDescriptionOverride(null)
    setMovingToProgress(false)
  }, [attachmentKey])

  const attachmentOnActiveBoard = Boolean(attachment && board?.id === attachment.boardId)
  const attachmentEditable = Boolean(attachment?.editable)
  const attachmentBoardId = attachment?.boardId ?? null
  const attachmentTaskId = attachment?.taskId ?? null

  useEffect(() => {
    if (!open || !attachmentKey || !attachmentEditable || !attachmentBoardId || !attachmentTaskId) return
    if (attachmentOnActiveBoard) return
    let cancelled = false
    getRepository()
      .getBoard(attachmentBoardId)
      .then((loaded) => {
        if (cancelled) return
        const found = loaded.tasks.find((task) => task.id === attachmentTaskId)
        setLoadedBoardContext({
          key: attachmentKey,
          columns: loaded.columns,
          columnId: found?.columnId ?? null,
        })
      })
      .catch(() => {
        if (!cancelled) setLoadedBoardContext(null)
      })
    return () => {
      cancelled = true
    }
  }, [open, attachmentKey, attachmentEditable, attachmentBoardId, attachmentTaskId, attachmentOnActiveBoard])

  const description = attachedTask ? (descriptionOverride ?? attachedTask.description) : ''

  useEffect(() => {
    if (descriptionOverride !== null && attachedTask && attachedTask.description === descriptionOverride) {
      descriptionOverrideRef.current = null
      setDescriptionOverride(null)
    }
  }, [attachedTask, descriptionOverride])

  useEffect(() => {
    if (!mixerOpen) return
    function onOutside(event: MouseEvent) {
      if (mixerRef.current && !mixerRef.current.contains(event.target as Node)) {
        setMixerOpen(false)
      }
    }
    document.addEventListener('mousedown', onOutside)
    return () => document.removeEventListener('mousedown', onOutside)
  }, [mixerOpen])

  useEffect(() => {
    if (!open) {
      setMixerOpen(false)
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing =
        !!target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      const current = focusRef.current
      if (event.key === 'Escape') {
        if (mixerOpen) {
          event.preventDefault()
          setMixerOpen(false)
          return
        }
        if (document.querySelector('[data-floating-menu]') || document.querySelector('[data-floating-popover]')) return
        event.preventDefault()
        current.closeStage()
        return
      }
      if (typing) return
      if (event.code === 'Space') {
        event.preventDefault()
        current.toggle()
      } else if (event.key === 'r' || event.key === 'R') {
        event.preventDefault()
        current.reset()
      } else if (event.key === 'j' || event.key === 'J') {
        event.preventDefault()
        setPanel((previous) => (previous === 'tasks' ? 'scratchpad' : 'tasks'))
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, mixerOpen])

  function startEditing() {
    setDraft(description)
    draftRef.current = description
    setEditing(true)
  }

  function saveDescription() {
    if (!attachment || !attachedTask) {
      setEditing(false)
      return
    }
    const next = draftRef.current
    if (next !== attachedTask.description) {
      void updateTask(attachment.boardId, attachment.taskId, { description: next })
    }
    const override = next === attachedTask.description ? null : next
    descriptionOverrideRef.current = override
    setDescriptionOverride(override)
    setEditing(false)
  }

  function toggleDescriptionItem(index: number) {
    if (!attachment || !attachedTask || !editable) return
    const current = descriptionOverrideRef.current ?? attachedTask.description
    const next = toggleChecklistItem(current, index)
    if (next === current) return
    descriptionOverrideRef.current = next
    setDescriptionOverride(next)
    void updateTask(attachment.boardId, attachment.taskId, { description: next })
  }

  async function resolvePromotionTarget(): Promise<{ boardId: string; columnId: string; columnTitle: string } | null> {
    const pick = async (boardId: string) => {
      const loaded = board?.id === boardId ? board : await getRepository().getBoard(boardId).catch(() => null)
      if (!loaded) return null
      const openColumns = loaded.columns.filter((column) => !column.isDone)
      const preferred =
        openColumns.find((column) => /^backlog$/i.test(column.title.trim())) ??
        openColumns.find((column) => /^(todo|to do)$/i.test(column.title.trim())) ??
        openColumns[0]
      return preferred ? { boardId: loaded.id, columnId: preferred.id, columnTitle: preferred.title } : null
    }
    if (attachment?.editable) {
      const target = await pick(attachment.boardId)
      if (target) return target
    }
    if (board && permissions.canEditTasks) {
      const target = await pick(board.id)
      if (target) return target
    }
    for (const candidate of today?.boards ?? []) {
      if (!candidate.editable) continue
      const target = await pick(candidate.id)
      if (target) return target
    }
    return null
  }

  async function promoteScratchLine(title: string): Promise<string | null> {
    const target = await resolvePromotionTarget()
    if (!target) return null
    const created = await createTask({ boardId: target.boardId, columnId: target.columnId, title })
    return created ? target.columnTitle : null
  }

  const running = state.status === 'running'
  const isPomodoro = state.mode === 'pomodoro'
  const phaseLabel = isPomodoro ? (state.phase === 'focus' ? 'Focus' : 'Break') : 'Stopwatch'
  const accent = attachment?.accent ?? 'terracotta'
  const attachable = (today?.attachable ?? []).filter((task) => isFocusAllowedForTask(task))
  const editable = Boolean(attachment?.editable)
  const activeBoardColumns =
    attachment && board?.id === attachment.boardId
      ? board.columns
      : loadedBoardContext && loadedBoardContext.key === attachmentKey
        ? loadedBoardContext.columns
        : null
  const activeTaskColumnId =
    attachment && board?.id === attachment.boardId
      ? board.tasks.find((task) => task.id === attachment.taskId)?.columnId ?? null
      : loadedBoardContext && loadedBoardContext.key === attachmentKey
        ? loadedBoardContext.columnId
        : null
  const inProgressTarget =
    editable && !attachedTask?.completed && activeBoardColumns && activeTaskColumnId
      ? findInProgressMoveTarget(activeBoardColumns, activeTaskColumnId)
      : null

  async function handleMoveToInProgress(targetColumn: Column) {
    if (!attachment || !editable || movingToProgress) return
    setMovingToProgress(true)
    const ok = await moveTask(attachment.boardId, attachment.taskId, { columnId: targetColumn.id, index: 0 })
    setMovingToProgress(false)
    if (ok) {
      if (attachmentKey && loadedBoardContext?.key === attachmentKey) {
        setLoadedBoardContext({ ...loadedBoardContext, columnId: targetColumn.id })
      }
      pushToast({ message: `Moved to ${targetColumn.title}` })
    }
  }
  const canPromote = Boolean(
    editable || permissions.canEditTasks || today?.boards.some((candidate) => candidate.editable),
  )
  const synthActive =
    focus.audioEnabled &&
    (focus.soundMixer.brownNoise > 0.01 || focus.soundMixer.softRain > 0.01 || focus.soundMixer.deepHum > 0.01)

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          key="focus-stage"
          role="dialog"
          aria-modal="true"
          aria-label="Tunnel Vision Focus Stage"
          data-accent={accent}
          initial={{ opacity: 0, scale: 0.985 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.99, transition: { duration: 0.14 } }}
          transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
          className="scroll-thin fixed inset-0 z-[85] flex flex-col overflow-y-auto text-ink outline-none backdrop-blur-md"
          style={{
            backgroundColor: 'var(--focus-stage-bg)',
            backgroundImage:
              'radial-gradient(52% 360px at 34% 0%, var(--ambient-wash, var(--wash-terracotta)), transparent 72%)',
            backgroundRepeat: 'no-repeat',
          }}
        >
          <DotSpotlight />
          <header className="relative z-20 flex h-[58px] shrink-0 items-center justify-between gap-2 border-b border-line px-3 sm:gap-3 sm:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <Segmented
                size="sm"
                ariaLabel="Focus timer mode"
                value={state.mode}
                onChange={(mode) => focus.selectMode(mode as FocusMode)}
                className="[&>button]:px-2 sm:[&>button]:px-2.5"
                options={[
                  { value: 'pomodoro', label: 'Pomodoro' },
                  { value: 'stopwatch', label: 'Stopwatch' },
                ]}
              />
              <span className="hidden font-mono text-[10px] uppercase tracking-[0.18em] text-dim sm:inline">
                Tunnel Vision
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
              {/* TE-SYNTH / 03 Soundscapes mixer toggle */}
              <div className="relative" ref={mixerRef}>
                <button
                  type="button"
                  onClick={() => setMixerOpen((prev) => !prev)}
                  aria-expanded={mixerOpen}
                  aria-label="Toggle TE-SYNTH soundscapes mixer"
                  className={cn(
                    'lab-press inline-flex size-7 items-center justify-center gap-1.5 rounded-[8px] border font-mono text-[11px] font-medium transition-colors sm:h-8 sm:w-auto sm:px-2.5',
                    synthActive || mixerOpen
                      ? 'border-accent/60 bg-accent-soft text-ink'
                      : 'border-line bg-surface text-muted hover:border-line-strong hover:text-ink',
                  )}
                >
                  <AudioLines className={cn('size-3.5', synthActive && 'text-accent')} aria-hidden="true" />
                  <span className="hidden sm:inline">TE-SYNTH</span>
                </button>
                <AnimatePresence>
                  {mixerOpen ? (
                    <div className="absolute right-0 top-full z-40 mt-2">
                      <SoundMixerPanel
                        mixer={focus.soundMixer}
                        soundEnabled={focus.audioEnabled}
                        onChangeMixer={focus.setSoundMixer}
                        onResetMute={focus.resetSoundMixer}
                      />
                    </div>
                  ) : null}
                </AnimatePresence>
              </div>

              <button
                type="button"
                onClick={() => void focus.toggleNotifications()}
                aria-pressed={focus.notificationsEnabled}
                aria-label={
                  focus.notificationPermission === 'denied'
                    ? 'Browser notifications blocked in settings'
                    : focus.notificationsEnabled
                      ? 'Browser notifications on. Mute hidden-tab alerts'
                      : 'Enable hidden-tab browser notifications'
                }
                title={
                  focus.notificationPermission === 'denied'
                    ? 'Notifications blocked in browser'
                    : focus.notificationsEnabled
                      ? 'Hidden-tab notifications on'
                      : 'Notify when tab is hidden'
                }
                data-notify-toggle="true"
                className={cn(
                  'lab-press inline-flex size-7 items-center justify-center rounded-[8px] border border-line bg-surface transition-colors duration-[120ms] hover:border-line-strong sm:size-8',
                  focus.notificationsEnabled ? 'border-accent/50 bg-accent-soft text-accent' : 'text-muted hover:text-ink',
                )}
              >
                {focus.notificationsEnabled ? (
                  <Bell className="size-3.5" aria-hidden="true" />
                ) : (
                  <BellOff className="size-3.5" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={() => focus.setAudioEnabled(!focus.audioEnabled)}
                aria-pressed={focus.audioEnabled}
                aria-label={focus.audioEnabled ? 'Audio on. Mute sounds' : 'Audio off. Unmute sounds'}
                className={cn(
                  'lab-press inline-flex size-7 items-center justify-center rounded-[8px] border border-line bg-surface transition-colors duration-[120ms] hover:border-line-strong sm:size-8',
                  focus.audioEnabled ? 'text-ink' : 'text-muted',
                )}
              >
                {focus.audioEnabled ? (
                  <Volume2 className="size-3.5" aria-hidden="true" />
                ) : (
                  <VolumeX className="size-3.5" aria-hidden="true" />
                )}
              </button>

              <span aria-hidden="true" className="mx-0.5 hidden h-4 w-px bg-line sm:block" />
              <button
                type="button"
                onClick={focus.closeStage}
                aria-label="Minimize to dock (Esc)"
                title="Minimize to dock — timer keeps running (Esc)"
                data-focus-minimize="stage"
                className="lab-press inline-flex size-8 items-center justify-center gap-1.5 rounded-[8px] border border-line bg-surface font-mono text-[11px] font-medium text-muted transition-colors duration-[120ms] hover:border-line-strong hover:text-ink sm:h-8 sm:w-auto sm:px-2.5"
              >
                <Minimize2 className="size-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Dock</span>
              </button>
              <button
                type="button"
                onClick={focus.endSession}
                aria-label="Stop and exit focus timer"
                title="Stop timer and exit focus"
                data-focus-stop="stage"
                className="lab-press inline-flex size-8 items-center justify-center gap-1.5 rounded-[8px] border border-line-strong bg-surface text-[12px] font-medium text-danger transition-colors duration-[120ms] hover:border-danger/50 hover:bg-danger-soft hover:text-danger sm:h-8 sm:w-auto sm:px-2.5 sm:text-ink"
              >
                <Square className="size-3 text-danger" fill="currentColor" aria-hidden="true" />
                <span className="hidden whitespace-nowrap sm:inline">End focus</span>
              </button>
            </div>
          </header>

          <div className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col gap-7 px-5 pb-12 pt-6 sm:px-8 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)] lg:items-start lg:gap-10">
            <section className="relative z-10 flex flex-col items-center gap-5" aria-label="Timer">
              <div className="relative flex aspect-square w-full max-w-[320px] items-center justify-center sm:max-w-[364px]">
                {running ? (
                  <span
                    aria-hidden="true"
                    className="dial-halo pointer-events-none absolute -inset-6 rounded-full"
                  />
                ) : null}
                <FocusDial progress={focus.progress} running={running} />
                <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-1.5">
                  <span className="font-mono text-[11px] font-medium uppercase tracking-[0.2em] text-muted">
                    {phaseLabel}
                  </span>
                  <Odometer value={focus.display} className="text-[54px] font-medium text-ink sm:text-[66px]" />
                  <span className="max-w-[200px] truncate text-center text-ui text-muted">
                    {attachment?.title ?? state.sessionLabel ?? 'Free focus'}
                  </span>
                  {isPomodoro ? (
                    <div
                      className="mt-1.5 flex items-center gap-1.5"
                      role="img"
                      aria-label={`Pomodoro cycle: ${state.cycleCount} of 4 complete`}
                    >
                      {[0, 1, 2, 3].map((index) => (
                        <span
                          key={index}
                          aria-hidden="true"
                          className={cn(
                            'size-2 rounded-full border transition-colors duration-200',
                            index < state.cycleCount ? 'border-accent bg-accent' : 'border-line-strong bg-transparent',
                          )}
                        />
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>

              {isPomodoro ? (
                <>
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {FOCUS_PRESETS.map((preset) => (
                      <PresetButton
                        key={preset.id}
                        active={state.presetId === preset.id}
                        onClick={() => focus.selectPreset(preset.id)}
                      >
                        {preset.label}
                      </PresetButton>
                    ))}
                    <PresetButton active={state.presetId === 'custom'} onClick={() => focus.selectPreset('custom')}>
                      Custom
                    </PresetButton>
                  </div>

                  {state.presetId === 'custom' ? (
                    <div className="flex flex-wrap items-center justify-center gap-4 text-ui text-muted">
                      <label className="flex items-center gap-2">
                        Focus
                        <input
                          type="number"
                          min={1}
                          max={180}
                          value={state.focusMinutes}
                          aria-label="Custom focus minutes"
                          onChange={(event) => {
                            const next = Number(event.target.value)
                            if (Number.isFinite(next) && next >= 1) focus.setCustomMinutes(next, state.breakMinutes)
                          }}
                          className="field h-8 w-[68px] px-2 font-mono text-meta tabular-nums"
                        />
                        min
                      </label>
                      <label className="flex items-center gap-2">
                        Break
                        <input
                          type="number"
                          min={1}
                          max={90}
                          value={state.breakMinutes}
                          aria-label="Custom break minutes"
                          onChange={(event) => {
                            const next = Number(event.target.value)
                            if (Number.isFinite(next) && next >= 1) focus.setCustomMinutes(state.focusMinutes, next)
                          }}
                          className="field h-8 w-[68px] px-2 font-mono text-meta tabular-nums"
                        />
                        min
                      </label>
                    </div>
                  ) : null}

                  <label className="inline-flex cursor-pointer select-none items-center gap-2 text-ui text-muted">
                    <input
                      type="checkbox"
                      checked={state.autoAdvance}
                      onChange={(event) => focus.setAutoAdvance(event.target.checked)}
                      className="size-3.5 accent-[var(--accent)]"
                    />
                    Auto-advance Focus & Break
                  </label>
                </>
              ) : (
                <p className="max-w-[320px] text-center text-ui text-muted">
                  Counts up until you stop. Time is logged when you pause, skip, or complete the task.
                </p>
              )}

              <div className="flex items-center gap-2.5">
                <IconButton
                  label="Reset timer (R)"
                  onClick={focus.reset}
                  className="size-10 rounded-full border border-line bg-surface hover:bg-raised"
                >
                  <RotateCcw className="size-4" aria-hidden="true" />
                </IconButton>
                <button
                  type="button"
                  onClick={focus.toggle}
                  aria-label={running ? 'Pause timer' : 'Start timer'}
                  title={running ? 'Pause (Space)' : 'Play (Space)'}
                  className="lab-press inline-flex h-11 items-center justify-center gap-2 rounded-full bg-accent px-7 text-[14px] font-medium text-on-accent shadow-modal"
                >
                  {running ? (
                    <>
                      <Pause className="size-4" fill="currentColor" aria-hidden="true" />
                      Pause
                    </>
                  ) : (
                    <>
                      <Play className="size-4" fill="currentColor" aria-hidden="true" />
                      Start
                    </>
                  )}
                </button>
                <IconButton
                  label="Skip interval"
                  onClick={focus.skip}
                  className="size-10 rounded-full border border-line bg-surface hover:bg-raised"
                >
                  <SkipForward className="size-4" aria-hidden="true" />
                </IconButton>
              </div>

              <p className="hidden flex-wrap items-center justify-center gap-x-3 gap-y-1 font-mono text-meta text-muted sm:flex">
                <span className="inline-flex items-center gap-1.5">
                  <Kbd>Space</Kbd> play / pause
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Kbd>R</Kbd> reset
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Kbd>J</Kbd> scratchpad
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Kbd>Esc</Kbd> dock
                </span>
              </p>
            </section>

            <aside className="flex min-h-0 flex-col gap-4 lg:border-l lg:border-line lg:pl-8" aria-label="Focus side panel">
              <div className="flex items-center justify-between gap-2">
                <Segmented
                  size="sm"
                  ariaLabel="Focus side panel"
                  value={panel}
                  onChange={(next) => setPanel(next as 'tasks' | 'scratchpad')}
                  options={[
                    { value: 'tasks', label: 'Tasks' },
                    { value: 'scratchpad', label: 'Scratchpad' },
                  ]}
                />
                <span className="hidden items-center gap-1.5 font-mono text-meta text-muted sm:inline-flex">
                  <Kbd>J</Kbd> switch
                </span>
              </div>

              {panel === 'scratchpad' ? (
                <div className="card-specular flex min-h-0 flex-1 flex-col gap-3 rounded-[14px] border border-line bg-surface p-4">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-dim">Parking Lot</span>
                    <h2 className="text-ui font-semibold text-ink">Scratchpad</h2>
                    <p className="text-meta text-muted">Raw lines stay on this device until promoted.</p>
                  </div>
                  <Scratchpad onPromote={promoteScratchLine} canPromote={canPromote} />
                </div>
              ) : attachment ? (
                <div className="card-specular flex min-h-0 flex-col gap-4 rounded-[14px] border border-line bg-surface p-4">
                  <div className="flex flex-col gap-2">
                    <div className="flex min-w-0 items-start justify-between gap-2">
                      <h2 className="min-w-0 text-balance text-title font-semibold leading-6 text-ink">
                        {attachedTask?.title ?? attachment.title}
                      </h2>
                      <button
                        type="button"
                        onClick={focus.detachTask}
                        className="shrink-0 rounded-[6px] px-1.5 py-0.5 text-meta text-muted transition-colors hover:text-ink"
                      >
                        Detach
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex h-6 w-fit items-center gap-1.5 rounded-full border border-line bg-recessed px-2 text-meta text-muted">
                        <span aria-hidden="true" className={cn('size-1.5 rounded-full', accentDotClass(attachment.accent))} />
                        {attachment.boardTitle}
                      </span>
                      {inProgressTarget ? (
                        <button
                          type="button"
                          data-focus-move-in-progress="true"
                          disabled={movingToProgress}
                          onClick={() => void handleMoveToInProgress(inProgressTarget)}
                          aria-label={`Move task to ${inProgressTarget.title}`}
                          className="lab-press inline-flex h-6 w-fit items-center gap-1 rounded-full border border-line bg-surface px-2.5 font-mono text-[11px] font-medium text-muted transition-colors hover:border-accent/60 hover:bg-accent-soft hover:text-ink disabled:opacity-50"
                        >
                          <ArrowRight className="size-3 text-accent" aria-hidden="true" />
                          <span>{inProgressTarget.title}</span>
                        </button>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-dim">Checklist / Notes</span>
                    {editable && attachedTask ? (
                      editing ? (
                        <button
                          type="button"
                          onClick={saveDescription}
                          className="rounded-[6px] px-1.5 py-0.5 text-meta font-medium text-accent transition-colors hover:bg-accent-soft"
                        >
                          Done
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={startEditing}
                          className="rounded-[6px] px-1.5 py-0.5 text-meta font-medium text-muted transition-colors hover:text-ink"
                        >
                          Edit
                        </button>
                      )
                    ) : null}
                  </div>

                  {editing && attachedTask ? (
                    <textarea
                      value={draft}
                      onChange={(event) => {
                        setDraft(event.target.value)
                        draftRef.current = event.target.value
                      }}
                      onBlur={saveDescription}
                      rows={10}
                      aria-label="Task description"
                      placeholder="Add a description… Markdown checklists supported."
                      className="field min-h-[220px] text-body leading-relaxed"
                    />
                  ) : (
                    <div className="scroll-thin min-h-[140px] flex-1 overflow-y-auto rounded-[10px] border border-line bg-recessed/50 p-3">
                      {attachedTask ? (
                        description.trim() ? (
                          <div className="md">
                            <MarkdownContent onToggleChecklistItem={editable ? toggleDescriptionItem : undefined}>
                              {description}
                            </MarkdownContent>
                          </div>
                        ) : (
                          <p className="text-ui text-muted">No description.</p>
                        )
                      ) : (
                        <p className="text-ui text-muted">Task details aren’t loaded right now.</p>
                      )}
                    </div>
                  )}

                  {editable ? (
                    <Button variant="primary" onClick={() => void focus.completeAttached()} className="w-full">
                      Complete & Log
                    </Button>
                  ) : (
                    <p className="font-mono text-[11px] text-dim">Read-only board · local timer only.</p>
                  )}
                </div>
              ) : (
                <div className="flex min-h-0 flex-1 flex-col gap-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="text-ui font-semibold text-ink">Attach a task</h2>
                    <span className="font-mono text-meta tabular-nums text-muted">{attachable.length} open</span>
                  </div>
                  <div className="card-specular scroll-thin max-h-[52dvh] min-h-[160px] overflow-y-auto rounded-[14px] border border-line bg-surface lg:max-h-[calc(100dvh-260px)]">
                    {!today ? (
                      <p className="p-4 text-ui text-muted">Loading tasks…</p>
                    ) : attachable.length === 0 ? (
                      <p className="p-4 text-ui text-muted">No open tasks across your boards.</p>
                    ) : (
                      <ul className="divide-y divide-line">
                        {attachable.map((task) => (
                          <li key={`${task.boardId}-${task.id}`} className="flex items-center gap-2.5 px-3 py-2.5">
                            <span
                              aria-hidden="true"
                              className={cn('size-1.5 shrink-0 rounded-full', accentDotClass(task.boardAccent))}
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-ui font-medium text-ink">{task.title}</p>
                              <p className="truncate text-meta text-muted">
                                {task.boardTitle}
                                {task.dueDate ? ` · ${formatDueDate(task.dueDate).full}` : ''}
                              </p>
                            </div>
                            {task.editable ? (
                              <button
                                type="button"
                                onClick={() =>
                                  focus.attachTask({
                                    boardId: task.boardId,
                                    taskId: task.id,
                                    title: task.title,
                                    boardTitle: task.boardTitle,
                                    accent: task.boardAccent,
                                    editable: true,
                                  })
                                }
                                className="lab-press inline-flex h-7 shrink-0 items-center rounded-full border border-line bg-surface px-2.5 text-meta font-medium text-ink hover:border-accent/60 hover:bg-raised"
                              >
                                Attach
                              </button>
                            ) : (
                              <span
                                className="inline-flex h-6 shrink-0 items-center rounded-full border border-line px-2 font-mono text-[10px] text-dim"
                                title="Viewer access — attach is disabled"
                              >
                                Read-only
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </aside>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}
