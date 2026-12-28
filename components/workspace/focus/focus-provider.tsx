'use client'

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { playIntervalChime, playTactileClick } from '@/lib/workspace/audio'
import { formatClock, formatDuration } from '@/lib/workspace/dates'
import type { BoardAccent } from '@/lib/workspace/types'
import { useWorkspace } from '../workspace-provider'

const STORAGE_KEY = 'lab-todo:focus'
const AUDIO_KEY = 'lab-todo:focus-audio'
const LOG_AFTER_SECONDS = 60

export type FocusMode = 'pomodoro' | 'stopwatch'
export type FocusPhase = 'focus' | 'break'
export type FocusPresetId = 'classic' | 'deep' | 'sprint' | 'custom'

export interface FocusPresetOption {
  id: FocusPresetId
  label: string
  focusMinutes: number
  breakMinutes: number
}

export const FOCUS_PRESETS: FocusPresetOption[] = [
  { id: 'classic', label: '25 / 5 Classic', focusMinutes: 25, breakMinutes: 5 },
  { id: 'deep', label: '50 / 10 Deep Work', focusMinutes: 50, breakMinutes: 10 },
  { id: 'sprint', label: '15 / 3 Sprint', focusMinutes: 15, breakMinutes: 3 },
]

/** Snapshot of the task a timer is attached to, so the dock can render it after a reload. */
export interface FocusAttachment {
  boardId: string
  taskId: string
  title: string
  boardTitle: string
  accent: BoardAccent
  editable: boolean
}

export interface PersistedFocusState {
  status: 'idle' | 'running' | 'paused'
  mode: FocusMode
  phase: FocusPhase
  presetId: FocusPresetId
  focusMinutes: number
  breakMinutes: number
  /** Completed focus intervals in the current four-pomodoro cycle (0–3). */
  cycleCount: number
  autoAdvance: boolean
  attachment: FocusAttachment | null
  /** Seconds banked before the current running segment. */
  bankedSeconds: number
  /** Seconds already dispatched to the board for this interval. */
  loggedSeconds: number
  /** Epoch ms when the current running segment began; null unless running. */
  segmentStartedAt: number | null
}

const INITIAL: PersistedFocusState = {
  status: 'idle',
  mode: 'pomodoro',
  phase: 'focus',
  presetId: 'classic',
  focusMinutes: 25,
  breakMinutes: 5,
  cycleCount: 0,
  autoAdvance: true,
  attachment: null,
  bankedSeconds: 0,
  loggedSeconds: 0,
  segmentStartedAt: null,
}

function elapsedFor(state: PersistedFocusState, nowMs: number): number {
  if (state.status !== 'running' || state.segmentStartedAt === null) return state.bankedSeconds
  return state.bankedSeconds + Math.max(0, (nowMs - state.segmentStartedAt) / 1000)
}

function clampMinutes(value: unknown, min: number, max: number, fallback: number): number {
  const number = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback
  return Math.max(min, Math.min(max, number))
}

function readAttachment(value: unknown): FocusAttachment | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (
    typeof record.boardId !== 'string' ||
    typeof record.taskId !== 'string' ||
    typeof record.title !== 'string'
  ) {
    return null
  }
  const accents: BoardAccent[] = ['terracotta', 'cobalt', 'sage', 'ochre', 'plum', 'slate']
  const accent = accents.includes(record.accent as BoardAccent) ? (record.accent as BoardAccent) : 'terracotta'
  return {
    boardId: record.boardId,
    taskId: record.taskId,
    title: record.title,
    boardTitle: typeof record.boardTitle === 'string' ? record.boardTitle : 'Board',
    accent,
    editable: record.editable === true,
  }
}

function sanitizeState(value: unknown): PersistedFocusState | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const status = record.status === 'running' || record.status === 'paused' ? record.status : 'idle'
  const mode: FocusMode = record.mode === 'stopwatch' ? 'stopwatch' : 'pomodoro'
  const phase: FocusPhase = record.phase === 'break' ? 'break' : 'focus'
  const presetId: FocusPresetId =
    record.presetId === 'deep' || record.presetId === 'sprint' || record.presetId === 'custom' ? record.presetId : 'classic'
  const segmentStartedAt =
    typeof record.segmentStartedAt === 'number' && Number.isFinite(record.segmentStartedAt)
      ? record.segmentStartedAt
      : null
  return {
    status: status === 'running' && segmentStartedAt === null ? 'paused' : status,
    mode,
    phase,
    presetId,
    focusMinutes: clampMinutes(record.focusMinutes, 1, 180, 25),
    breakMinutes: clampMinutes(record.breakMinutes, 1, 90, 5),
    cycleCount: clampMinutes(record.cycleCount, 0, 3, 0),
    autoAdvance: record.autoAdvance !== false,
    attachment: readAttachment(record.attachment),
    bankedSeconds:
      typeof record.bankedSeconds === 'number' && Number.isFinite(record.bankedSeconds)
        ? Math.max(0, record.bankedSeconds)
        : 0,
    loggedSeconds:
      typeof record.loggedSeconds === 'number' && Number.isFinite(record.loggedSeconds)
        ? Math.max(0, record.loggedSeconds)
        : 0,
    segmentStartedAt,
  }
}

export interface FocusContextValue {
  state: PersistedFocusState
  /** Wall clock used for the live derived readouts. */
  now: number
  elapsedSeconds: number
  /** Pomodoro: seconds remaining. Stopwatch: seconds elapsed. */
  displaySeconds: number
  display: string
  /** 0–1 progress for the ring and dial arc. */
  progress: number
  phaseDurationSeconds: number
  /** True while a timer is running/paused or a task is attached. */
  active: boolean
  stageOpen: boolean
  openStage: () => void
  closeStage: () => void
  audioEnabled: boolean
  setAudioEnabled: (enabled: boolean) => void
  start: () => void
  pause: () => void
  toggle: () => void
  reset: () => void
  skip: () => void
  endSession: () => void
  selectMode: (mode: FocusMode) => void
  selectPreset: (id: FocusPresetId) => void
  setCustomMinutes: (focusMinutes: number, breakMinutes: number) => void
  setAutoAdvance: (value: boolean) => void
  attachTask: (task: FocusAttachment) => void
  startWithTask: (task: FocusAttachment) => void
  /** Starts a Pomodoro focused on `task` whose interval matches a scheduled block's length. */
  startScheduled: (task: FocusAttachment, focusMinutes: number) => void
  detachTask: () => void
  completeAttached: () => Promise<void>
}

const FocusContext = createContext<FocusContextValue | null>(null)

export function useFocus(): FocusContextValue {
  const value = useContext(FocusContext)
  if (!value) throw new Error('useFocus must be used inside FocusProvider')
  return value
}

export function FocusProvider({ children }: { children: ReactNode }) {
  const workspace = useWorkspace()
  const [state, setState] = useState<PersistedFocusState>(INITIAL)
  const [now, setNow] = useState<number>(() => Date.now())
  const [hydrated, setHydrated] = useState(false)
  const [audioEnabled, setAudioEnabledState] = useState(false)
  const [stageOpen, setStageOpen] = useState(false)

  const stateRef = useRef<PersistedFocusState>(INITIAL)
  const audioRef = useRef(false)
  const finishingRef = useRef(false)
  const logRef = useRef(workspace.logFocusSession)
  const completeRef = useRef(workspace.setTaskCompletedAnywhere)
  const toastRef = useRef(workspace.pushToast)
  logRef.current = workspace.logFocusSession
  completeRef.current = workspace.setTaskCompletedAnywhere
  toastRef.current = workspace.pushToast

  const updateState = useCallback((next: PersistedFocusState) => {
    stateRef.current = next
    setState(next)
  }, [])

  // ------------------------------------------------------------------ hydration

  useEffect(() => {
    let restored: PersistedFocusState | null = null
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY)
      if (raw) restored = sanitizeState(JSON.parse(raw) as unknown)
    } catch {
      restored = null
    }
    if (restored) updateState(restored)
    let audio = false
    try {
      audio = window.localStorage.getItem(AUDIO_KEY) === 'on'
    } catch {
      audio = false
    }
    audioRef.current = audio
    setAudioEnabledState(audio)
    setNow(Date.now())
    setHydrated(true)
  }, [updateState])

  useEffect(() => {
    if (!hydrated) return
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch {
      // Storage can be unavailable (private mode); the timer still runs in memory.
    }
  }, [state, hydrated])

  // --------------------------------------------------------------------- ticking

  useEffect(() => {
    if (state.status !== 'running') return
    setNow(Date.now())
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [state.status])

  // ------------------------------------------------------------------- dispatch

  const dispatchFocus = useCallback(
    (attachment: FocusAttachment | null, addedSeconds: number, completedPomodoros: number) => {
      if (!attachment || !attachment.editable) return
      if (addedSeconds <= 0 && completedPomodoros <= 0) return
      void logRef.current(attachment.boardId, attachment.taskId, {
        addedSeconds: Math.max(1, Math.round(addedSeconds)),
        completedPomodoros,
      })
    },
    [],
  )

  /** Logs focus time accrued since the last dispatch when a focus interval is paused, skipped or reset. */
  const logOnStop = useCallback(
    (current: PersistedFocusState, elapsedNow: number): number => {
      if (current.mode === 'pomodoro' && current.phase === 'break') return current.loggedSeconds
      if (!current.attachment || !current.attachment.editable) return current.loggedSeconds
      const delta = Math.floor(elapsedNow) - current.loggedSeconds
      if (delta >= 1 && elapsedNow >= LOG_AFTER_SECONDS) {
        dispatchFocus(current.attachment, delta, 0)
        return current.loggedSeconds + delta
      }
      return current.loggedSeconds
    },
    [dispatchFocus],
  )

  const finishPomodoroInterval = useCallback(() => {
    const current = stateRef.current
    if (finishingRef.current || current.status !== 'running') return
    const duration = (current.phase === 'focus' ? current.focusMinutes : current.breakMinutes) * 60
    if (elapsedFor(current, Date.now()) < duration) return
    finishingRef.current = true

    if (current.phase === 'focus') {
      const delta = Math.max(0, Math.floor(duration) - current.loggedSeconds)
      // A finished pomodoro always counts once, even if pauses already logged every second.
      dispatchFocus(current.attachment, Math.max(1, delta), 1)
      const auto = current.autoAdvance
      updateState({
        ...current,
        phase: 'break',
        cycleCount: (current.cycleCount + 1) % 4,
        bankedSeconds: 0,
        loggedSeconds: 0,
        status: auto ? 'running' : 'paused',
        segmentStartedAt: auto ? Date.now() : null,
      })
    } else {
      const auto = current.autoAdvance
      updateState({
        ...current,
        phase: 'focus',
        bankedSeconds: 0,
        loggedSeconds: 0,
        status: auto ? 'running' : 'paused',
        segmentStartedAt: auto ? Date.now() : null,
      })
    }
    if (audioRef.current) playIntervalChime()
    finishingRef.current = false
  }, [dispatchFocus, updateState])

  useEffect(() => {
    if (state.status !== 'running' || state.mode !== 'pomodoro') return
    const duration = (state.phase === 'focus' ? state.focusMinutes : state.breakMinutes) * 60
    if (elapsedFor(state, now) >= duration) finishPomodoroInterval()
  }, [state, now, finishPomodoroInterval])

  // -------------------------------------------------------------------- actions

  const idleFrom = (current: PersistedFocusState): PersistedFocusState => ({
    ...current,
    status: 'idle',
    phase: 'focus',
    bankedSeconds: 0,
    loggedSeconds: 0,
    segmentStartedAt: null,
    attachment: null,
    cycleCount: 0,
  })

  const start = useCallback(() => {
    const current = stateRef.current
    if (current.status === 'running') return
    updateState({ ...current, status: 'running', segmentStartedAt: Date.now() })
    if (audioRef.current) playTactileClick()
  }, [updateState])

  const pause = useCallback(() => {
    const current = stateRef.current
    if (current.status !== 'running') return
    const elapsedNow = elapsedFor(current, Date.now())
    const loggedSeconds = logOnStop(current, elapsedNow)
    updateState({ ...current, status: 'paused', bankedSeconds: elapsedNow, loggedSeconds, segmentStartedAt: null })
    if (audioRef.current) playTactileClick()
  }, [logOnStop, updateState])

  const toggle = useCallback(() => {
    if (stateRef.current.status === 'running') pause()
    else start()
  }, [pause, start])

  const reset = useCallback(() => {
    const current = stateRef.current
    const elapsedNow = elapsedFor(current, Date.now())
    if (elapsedNow < 1 && current.status !== 'running') {
      // Reset at zero exits the session so the dock can return to idle.
      updateState(idleFrom(current))
      setStageOpen(false)
      return
    }
    logOnStop(current, elapsedNow)
    updateState({ ...current, status: 'paused', bankedSeconds: 0, loggedSeconds: 0, segmentStartedAt: null })
    if (audioRef.current) playTactileClick()
  }, [logOnStop, updateState])

  const skip = useCallback(() => {
    const current = stateRef.current
    const elapsedNow = elapsedFor(current, Date.now())
    if (current.mode === 'stopwatch') {
      logOnStop(current, elapsedNow)
      updateState(idleFrom(current))
      setStageOpen(false)
    } else if (current.phase === 'focus') {
      logOnStop(current, elapsedNow)
      updateState({ ...current, phase: 'break', status: 'paused', bankedSeconds: 0, loggedSeconds: 0, segmentStartedAt: null })
    } else {
      updateState({ ...current, phase: 'focus', status: 'paused', bankedSeconds: 0, loggedSeconds: 0, segmentStartedAt: null })
    }
    if (audioRef.current) playTactileClick()
  }, [logOnStop, updateState])

  const endSession = useCallback(() => {
    const current = stateRef.current
    logOnStop(current, elapsedFor(current, Date.now()))
    updateState(idleFrom(current))
    setStageOpen(false)
    if (audioRef.current) playTactileClick()
  }, [logOnStop, updateState])

  /** Stops any running interval (logging qualifying focus time) and returns interval fields to zero. */
  const settledInterval = (current: PersistedFocusState) => {
    if (current.status !== 'idle') logOnStop(current, elapsedFor(current, Date.now()))
    return {
      phase: 'focus' as FocusPhase,
      bankedSeconds: 0,
      loggedSeconds: 0,
      segmentStartedAt: null,
      status: (current.status === 'idle' ? 'idle' : 'paused') as PersistedFocusState['status'],
    }
  }

  const selectMode = useCallback(
    (mode: FocusMode) => {
      const current = stateRef.current
      if (current.mode === mode) return
      const settled = settledInterval(current)
      updateState({ ...current, ...settled, mode })
      if (audioRef.current) playTactileClick()
    },
    // settledInterval only reads refs through its arguments.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [logOnStop, updateState],
  )

  const selectPreset = useCallback(
    (id: FocusPresetId) => {
      const current = stateRef.current
      if (id === 'custom') {
        if (current.presetId === 'custom') return
        updateState({ ...current, ...settledInterval(current), presetId: 'custom' })
        return
      }
      const preset = FOCUS_PRESETS.find((candidate) => candidate.id === id)
      if (!preset) return
      updateState({
        ...current,
        ...settledInterval(current),
        presetId: id,
        focusMinutes: preset.focusMinutes,
        breakMinutes: preset.breakMinutes,
      })
      if (audioRef.current) playTactileClick()
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [logOnStop, updateState],
  )

  const setCustomMinutes = useCallback(
    (focusMinutes: number, breakMinutes: number) => {
      const current = stateRef.current
      const nextFocus = clampMinutes(focusMinutes, 1, 180, current.focusMinutes)
      const nextBreak = clampMinutes(breakMinutes, 1, 90, current.breakMinutes)
      updateState({
        ...current,
        ...settledInterval(current),
        presetId: 'custom',
        focusMinutes: nextFocus,
        breakMinutes: nextBreak,
      })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [logOnStop, updateState],
  )

  const setAutoAdvance = useCallback(
    (value: boolean) => {
      updateState({ ...stateRef.current, autoAdvance: value })
    },
    [updateState],
  )

  const attachTask = useCallback(
    (task: FocusAttachment) => {
      const current = stateRef.current
      if (current.status === 'idle') {
        updateState({ ...current, attachment: task, status: 'running', segmentStartedAt: Date.now() })
      } else {
        updateState({ ...current, attachment: task })
      }
    },
    [updateState],
  )

  const startWithTask = useCallback(
    (task: FocusAttachment) => {
      const current = stateRef.current
      if (current.attachment?.taskId !== task.taskId || current.status !== 'idle') {
        logOnStop(current, elapsedFor(current, Date.now()))
      }
      updateState({
        ...current,
        attachment: task,
        mode: current.mode,
        phase: 'focus',
        bankedSeconds: 0,
        loggedSeconds: 0,
        status: 'running',
        segmentStartedAt: Date.now(),
      })
      if (audioRef.current) playTactileClick()
    },
    [logOnStop, updateState],
  )

  const startScheduled = useCallback(
    (task: FocusAttachment, focusMinutes: number) => {
      const current = stateRef.current
      if (current.attachment?.taskId !== task.taskId || current.status !== 'idle') {
        logOnStop(current, elapsedFor(current, Date.now()))
      }
      updateState({
        ...current,
        attachment: task,
        mode: 'pomodoro',
        phase: 'focus',
        presetId: 'custom',
        focusMinutes: clampMinutes(focusMinutes, 1, 180, current.focusMinutes),
        bankedSeconds: 0,
        loggedSeconds: 0,
        status: 'running',
        segmentStartedAt: Date.now(),
      })
      if (audioRef.current) playTactileClick()
    },
    [logOnStop, updateState],
  )

  const detachTask = useCallback(() => {
    updateState({ ...stateRef.current, attachment: null })
  }, [updateState])

  const completeAttached = useCallback(async () => {
    const current = stateRef.current
    const attachment = current.attachment
    if (!attachment || !attachment.editable) return
    const elapsedNow = elapsedFor(current, Date.now())
    const countable = current.mode === 'stopwatch' || current.phase === 'focus'
    const delta = countable ? Math.max(0, Math.floor(elapsedNow) - current.loggedSeconds) : 0
    updateState(idleFrom(current))
    setStageOpen(false)
    if (delta >= 1) dispatchFocus(attachment, delta, 0)
    await completeRef.current(attachment.boardId, attachment.taskId, true)
    toastRef.current({
      message: `Completed “${attachment.title}”`,
      ...(delta >= 1 ? { detail: `${formatDuration(delta)} logged` } : null),
    })
    if (audioRef.current) playTactileClick()
  }, [dispatchFocus, updateState])

  const setAudioEnabled = useCallback((enabled: boolean) => {
    audioRef.current = enabled
    setAudioEnabledState(enabled)
    try {
      window.localStorage.setItem(AUDIO_KEY, enabled ? 'on' : 'off')
    } catch {
      // Ignore storage failures; the preference still applies for this visit.
    }
    if (enabled) playTactileClick()
  }, [])

  const openStage = useCallback(() => setStageOpen(true), [])
  const closeStage = useCallback(() => setStageOpen(false), [])

  const elapsedSeconds = elapsedFor(state, now)
  const phaseDurationSeconds = (state.phase === 'focus' ? state.focusMinutes : state.breakMinutes) * 60
  const isPomodoro = state.mode === 'pomodoro'
  const displaySeconds = isPomodoro
    ? Math.max(0, phaseDurationSeconds - elapsedSeconds)
    : elapsedSeconds
  const progress = isPomodoro
    ? Math.max(0, Math.min(1, phaseDurationSeconds > 0 ? elapsedSeconds / phaseDurationSeconds : 0))
    : (elapsedSeconds % 60) / 60
  const active = state.status !== 'idle' || state.attachment !== null

  const value: FocusContextValue = {
    state,
    now,
    elapsedSeconds,
    displaySeconds,
    display: formatClock(displaySeconds),
    progress,
    phaseDurationSeconds,
    active,
    stageOpen,
    openStage,
    closeStage,
    audioEnabled,
    setAudioEnabled,
    start,
    pause,
    toggle,
    reset,
    skip,
    endSession,
    selectMode,
    selectPreset,
    setCustomMinutes,
    setAutoAdvance,
    attachTask,
    startWithTask,
    startScheduled,
    detachTask,
    completeAttached,
  }

  return <FocusContext.Provider value={value}>{children}</FocusContext.Provider>
}
