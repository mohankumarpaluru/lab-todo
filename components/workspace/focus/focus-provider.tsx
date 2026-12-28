'use client'

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  buildDynamicFaviconHref,
  formatTabTitle,
  getNotificationPermission,
  requestNotificationPermission,
  sendPhaseNotification,
  type FaviconPhase,
  type NotificationPermissionState,
} from '@/lib/workspace/browser-notify'
import { formatClock, formatDuration } from '@/lib/workspace/dates'
import { createSessionTicket } from '@/lib/workspace/focus-rhythm'
import { soundEngine, ZERO_SOUND_MIXER, type SoundMixerState } from '@/lib/workspace/sound-engine'
import type { BoardAccent } from '@/lib/workspace/types'
import { useWorkspace } from '../workspace-provider'

const STORAGE_KEY = 'lab-todo:focus'
const AUDIO_KEY = 'lab-todo:focus-audio'
const NOTIFY_KEY = 'lab-todo:focus-notify'
const MIXER_KEY = 'lab-todo:sound-mixer'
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
  cycleCount: number
  autoAdvance: boolean
  sessionLabel: string | null
  attachment: FocusAttachment | null
  bankedSeconds: number
  loggedSeconds: number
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
  sessionLabel: null,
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
  if (typeof record.boardId !== 'string' || typeof record.taskId !== 'string' || typeof record.title !== 'string') {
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
    record.presetId === 'deep' || record.presetId === 'sprint' || record.presetId === 'custom'
      ? record.presetId
      : 'classic'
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
    sessionLabel: typeof record.sessionLabel === 'string' ? record.sessionLabel.slice(0, 120) : null,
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

function sanitizeMixer(value: unknown): SoundMixerState {
  if (!value || typeof value !== 'object') return ZERO_SOUND_MIXER
  const rec = value as Record<string, unknown>
  const clamp = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0)
  return {
    brownNoise: clamp(rec.brownNoise),
    softRain: clamp(rec.softRain),
    deepHum: clamp(rec.deepHum),
  }
}

export interface FocusContextValue {
  state: PersistedFocusState
  now: number
  elapsedSeconds: number
  displaySeconds: number
  display: string
  progress: number
  phaseDurationSeconds: number
  active: boolean
  stageOpen: boolean
  openStage: () => void
  closeStage: () => void
  audioEnabled: boolean
  setAudioEnabled: (enabled: boolean) => void
  notificationsEnabled: boolean
  notificationPermission: NotificationPermissionState
  toggleNotifications: () => Promise<void>
  soundMixer: SoundMixerState
  setSoundMixer: (next: SoundMixerState) => void
  resetSoundMixer: () => void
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
  startScheduled: (task: FocusAttachment, focusMinutes: number) => void
  startDirectTimer: (minutes: number, label: string) => void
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
  const [now, setNow] = useState<number>(0)
  const [hydrated, setHydrated] = useState(false)
  const [audioEnabled, setAudioEnabledState] = useState(false)
  const [notificationsEnabled, setNotificationsEnabledState] = useState(false)
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermissionState>('default')
  const [soundMixer, setSoundMixerState] = useState<SoundMixerState>(ZERO_SOUND_MIXER)
  const [stageOpen, setStageOpen] = useState(false)

  const stateRef = useRef<PersistedFocusState>(INITIAL)
  const audioRef = useRef(false)
  const notifyRef = useRef(false)
  const originalTitleRef = useRef<string | null>(null)
  const originalIconRef = useRef<string | null>(null)
  const finishingRef = useRef(false)
  const logRef = useRef(workspace.logFocusSession)
  const completeRef = useRef(workspace.setTaskCompletedAnywhere)
  const toastRef = useRef(workspace.pushToast)
  const ticketRef = useRef(workspace.showTicket)
  const rhythmRef = useRef(workspace.recordRhythm)
  logRef.current = workspace.logFocusSession
  completeRef.current = workspace.setTaskCompletedAnywhere
  toastRef.current = workspace.pushToast
  ticketRef.current = workspace.showTicket
  rhythmRef.current = workspace.recordRhythm

  const updateState = useCallback((next: PersistedFocusState) => {
    stateRef.current = next
    setState(next)
  }, [])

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

    const perm = getNotificationPermission()
    setNotificationPermission(perm)
    let notify = false
    try {
      notify = window.localStorage.getItem(NOTIFY_KEY) === 'on' && perm === 'granted'
    } catch {
      notify = false
    }
    notifyRef.current = notify
    setNotificationsEnabledState(notify)

    try {
      const rawMixer = window.localStorage.getItem(MIXER_KEY)
      if (rawMixer) setSoundMixerState(sanitizeMixer(JSON.parse(rawMixer)))
    } catch {
      // Ignore storage failures.
    }

    setNow(Date.now())
    setHydrated(true)
  }, [updateState])

  useEffect(() => {
    if (!hydrated) return
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch {
      // Ignore storage failures.
    }
  }, [state, hydrated])

  useEffect(() => {
    if (!hydrated) return
    try {
      window.localStorage.setItem(MIXER_KEY, JSON.stringify(soundMixer))
    } catch {
      // Ignore storage failures.
    }
    soundEngine.applyMixer(soundMixer, audioEnabled)
  }, [soundMixer, audioEnabled, hydrated])

  useEffect(() => {
    if (state.status !== 'running') return
    setNow(Date.now())
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [state.status])

  // Silence live synth on sign-out so audio never leaks into login screen.
  useEffect(() => {
    if (!workspace.session) {
      soundEngine.applyMixer(ZERO_SOUND_MIXER, false)
      setStageOpen(false)
    }
  }, [workspace.session])

  const dispatchFocus = useCallback(
    (attachment: FocusAttachment | null, addedSeconds: number, completedPomodoros: number) => {
      if (addedSeconds <= 0 && completedPomodoros <= 0) return
      const rounded = Math.max(1, Math.round(addedSeconds))
      if (attachment && attachment.editable) {
        void logRef.current(attachment.boardId, attachment.taskId, {
          addedSeconds: rounded,
          completedPomodoros,
        })
      } else {
        // Free-form or viewer focus stays strictly local (zero API writes!).
        rhythmRef.current({ focusSeconds: rounded, pomodoros: completedPomodoros })
      }
    },
    [],
  )

  const logOnStop = useCallback(
    (current: PersistedFocusState, elapsedNow: number): number => {
      if (current.mode === 'pomodoro' && current.phase === 'break') return current.loggedSeconds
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
      dispatchFocus(current.attachment, Math.max(1, delta), 1)
      ticketRef.current(
        createSessionTicket({
          taskTitle: current.attachment?.title ?? current.sessionLabel ?? 'Focus session',
          boardTitle: current.attachment?.boardTitle ?? 'Free focus',
          durationSeconds: duration,
          mode: 'pomodoro',
          kind: 'focus_block',
        }),
      )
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
    soundEngine.playChime(audioRef.current)
    if (current.phase === 'focus') {
      sendPhaseNotification({
        enabled: notifyRef.current,
        title: 'Focus block complete',
        body: current.autoAdvance
          ? `${current.breakMinutes}m break started — ${current.attachment?.title ?? current.sessionLabel ?? 'Free focus'}`
          : `Ready for your ${current.breakMinutes}m break.`,
        tag: 'lab-todo-focus-phase',
        silent: audioRef.current,
      })
    } else {
      sendPhaseNotification({
        enabled: notifyRef.current,
        title: 'Break complete',
        body: current.autoAdvance
          ? `${current.focusMinutes}m focus started.`
          : `Ready to start your next ${current.focusMinutes}m block.`,
        tag: 'lab-todo-focus-phase',
        silent: audioRef.current,
      })
    }
    finishingRef.current = false
  }, [dispatchFocus, updateState])

  useEffect(() => {
    if (state.status !== 'running' || state.mode !== 'pomodoro') return
    const duration = (state.phase === 'focus' ? state.focusMinutes : state.breakMinutes) * 60
    if (elapsedFor(state, now) >= duration) finishPomodoroInterval()
  }, [state, now, finishPomodoroInterval])

  const idleFrom = (current: PersistedFocusState): PersistedFocusState => ({
    ...current,
    status: 'idle',
    phase: 'focus',
    bankedSeconds: 0,
    loggedSeconds: 0,
    segmentStartedAt: null,
    sessionLabel: null,
    attachment: null,
    cycleCount: 0,
  })

  const start = useCallback(() => {
    const current = stateRef.current
    if (current.status === 'running') return
    updateState({ ...current, status: 'running', segmentStartedAt: Date.now() })
    soundEngine.playDetent(audioRef.current)
  }, [updateState])

  const pause = useCallback(() => {
    const current = stateRef.current
    if (current.status !== 'running') return
    const elapsedNow = elapsedFor(current, Date.now())
    const loggedSeconds = logOnStop(current, elapsedNow)
    updateState({ ...current, status: 'paused', bankedSeconds: elapsedNow, loggedSeconds, segmentStartedAt: null })
    soundEngine.playDetent(audioRef.current)
  }, [logOnStop, updateState])

  const toggle = useCallback(() => {
    if (stateRef.current.status === 'running') pause()
    else start()
  }, [pause, start])

  const reset = useCallback(() => {
    const current = stateRef.current
    const elapsedNow = elapsedFor(current, Date.now())
    if (elapsedNow < 1 && current.status !== 'running') {
      updateState(idleFrom(current))
      setStageOpen(false)
      return
    }
    logOnStop(current, elapsedNow)
    updateState({ ...current, status: 'paused', bankedSeconds: 0, loggedSeconds: 0, segmentStartedAt: null })
    soundEngine.playDetent(audioRef.current)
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
    soundEngine.playDetent(audioRef.current)
  }, [logOnStop, updateState])

  const endSession = useCallback(() => {
    const current = stateRef.current
    logOnStop(current, elapsedFor(current, Date.now()))
    updateState(idleFrom(current))
    setStageOpen(false)
    soundEngine.playDetent(audioRef.current)
  }, [logOnStop, updateState])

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
      soundEngine.playDetent(audioRef.current)
    },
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
      soundEngine.playDetent(audioRef.current)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [logOnStop, updateState],
  )

  const setCustomMinutes = useCallback(
    (focusMinutes: number, breakMinutes: number) => {
      const current = stateRef.current
      updateState({
        ...current,
        ...settledInterval(current),
        presetId: 'custom',
        focusMinutes: clampMinutes(focusMinutes, 1, 180, current.focusMinutes),
        breakMinutes: clampMinutes(breakMinutes, 1, 90, current.breakMinutes),
      })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [logOnStop, updateState],
  )

  const setAutoAdvance = useCallback(
    (value: boolean) => updateState({ ...stateRef.current, autoAdvance: value }),
    [updateState],
  )

  const attachTask = useCallback(
    (task: FocusAttachment) => {
      const current = stateRef.current
      if (current.status === 'idle') {
        updateState({ ...current, attachment: task, sessionLabel: null, status: 'running', segmentStartedAt: Date.now() })
      } else {
        updateState({ ...current, attachment: task, sessionLabel: null })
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
        sessionLabel: null,
        phase: 'focus',
        bankedSeconds: 0,
        loggedSeconds: 0,
        status: 'running',
        segmentStartedAt: Date.now(),
      })
      soundEngine.playDetent(audioRef.current)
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
        sessionLabel: null,
        mode: 'pomodoro',
        phase: 'focus',
        presetId: 'custom',
        focusMinutes: clampMinutes(focusMinutes, 1, 180, current.focusMinutes),
        bankedSeconds: 0,
        loggedSeconds: 0,
        status: 'running',
        segmentStartedAt: Date.now(),
      })
      soundEngine.playDetent(audioRef.current)
    },
    [logOnStop, updateState],
  )

  const startDirectTimer = useCallback(
    (minutes: number, label: string) => {
      const current = stateRef.current
      logOnStop(current, elapsedFor(current, Date.now()))
      updateState({
        ...current,
        attachment: null,
        sessionLabel: label.trim() || 'Focused session',
        mode: 'pomodoro',
        phase: 'focus',
        presetId: 'custom',
        focusMinutes: clampMinutes(minutes, 1, 180, 25),
        bankedSeconds: 0,
        loggedSeconds: 0,
        status: 'running',
        segmentStartedAt: Date.now(),
      })
      setStageOpen(true)
      soundEngine.playDetent(audioRef.current)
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
    soundEngine.playCompleteTick(audioRef.current)
  }, [dispatchFocus, updateState])

  const setAudioEnabled = useCallback((enabled: boolean) => {
    audioRef.current = enabled
    setAudioEnabledState(enabled)
    try {
      window.localStorage.setItem(AUDIO_KEY, enabled ? 'on' : 'off')
    } catch {
      // Ignore storage failures.
    }
    if (enabled) soundEngine.playDetent(true)
  }, [])

  const toggleNotifications = useCallback(async () => {
    const currentPerm = getNotificationPermission()
    setNotificationPermission(currentPerm)
    if (currentPerm === 'unsupported') {
      toastRef.current({ message: 'Browser notifications aren’t supported here.', tone: 'danger', duration: 3000 })
      return
    }
    if (notifyRef.current) {
      notifyRef.current = false
      setNotificationsEnabledState(false)
      try {
        window.localStorage.setItem(NOTIFY_KEY, 'off')
      } catch {
        // Ignore storage failures.
      }
      toastRef.current({ message: 'Phase notifications paused.', duration: 2200 })
      return
    }
    const perm = currentPerm === 'granted' ? 'granted' : await requestNotificationPermission()
    setNotificationPermission(perm)
    if (perm !== 'granted') {
      notifyRef.current = false
      setNotificationsEnabledState(false)
      toastRef.current({
        message: 'Notifications blocked in browser settings.',
        tone: 'danger',
        duration: 3600,
      })
      return
    }
    notifyRef.current = true
    setNotificationsEnabledState(true)
    try {
      window.localStorage.setItem(NOTIFY_KEY, 'on')
    } catch {
      // Ignore storage failures.
    }
    toastRef.current({ message: 'Hidden-tab notifications enabled.', duration: 2400 })
  }, [])

  const setSoundMixer = useCallback((next: SoundMixerState) => {
    setSoundMixerState(next)
    const anyOn = next.brownNoise > 0.01 || next.softRain > 0.01 || next.deepHum > 0.01
    if (anyOn && !audioRef.current) {
      audioRef.current = true
      setAudioEnabledState(true)
      try {
        window.localStorage.setItem(AUDIO_KEY, 'on')
      } catch {
        // Ignore storage failures.
      }
    }
  }, [])

  const resetSoundMixer = useCallback(() => {
    setSoundMixerState(ZERO_SOUND_MIXER)
    soundEngine.applyMixer(ZERO_SOUND_MIXER, false)
  }, [])

  const openStage = useCallback(() => setStageOpen(true), [])
  const closeStage = useCallback(() => setStageOpen(false), [])

  const elapsedSeconds = elapsedFor(state, now)
  const phaseDurationSeconds = (state.phase === 'focus' ? state.focusMinutes : state.breakMinutes) * 60
  const isPomodoro = state.mode === 'pomodoro'
  const displaySeconds = isPomodoro ? Math.max(0, phaseDurationSeconds - elapsedSeconds) : elapsedSeconds
  const progress = isPomodoro
    ? Math.max(0, Math.min(1, phaseDurationSeconds > 0 ? elapsedSeconds / phaseDurationSeconds : 0))
    : (elapsedSeconds % 60) / 60
  const active = state.status !== 'idle' || state.attachment !== null || state.sessionLabel !== null
  const displayClock = formatClock(displaySeconds)
  const onLoginRoute = workspace.route.name === 'login'
  const canShowTabIndicator = Boolean(workspace.session) && !workspace.session?.mustChangePassword && !onLoginRoute && active

  // Live document.title countdown + dynamic SVG favicon (never overrides /login; restores cleanly on stop/sign-out/unmount).
  useEffect(() => {
    if (typeof document === 'undefined') return
    if (originalTitleRef.current === null) originalTitleRef.current = document.title
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
    if (link && originalIconRef.current === null) originalIconRef.current = link.href

    const restore = () => {
      if (originalTitleRef.current !== null) document.title = originalTitleRef.current
      const currentLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
      if (currentLink && originalIconRef.current !== null && currentLink.href !== originalIconRef.current) {
        currentLink.href = originalIconRef.current
      }
    }

    if (!canShowTabIndicator) {
      restore()
      return
    }

    document.title = formatTabTitle({
      active: true,
      running: state.status === 'running',
      display: displayClock,
      label: state.attachment?.title ?? state.sessionLabel,
      phase: state.phase,
    })

    const phase: FaviconPhase =
      state.status === 'running' ? (state.phase === 'break' ? 'break' : 'focus') : 'paused'
    const iconHref = buildDynamicFaviconHref(phase)
    let iconLink = link
    if (!iconLink) {
      iconLink = document.createElement('link')
      iconLink.rel = 'icon'
      iconLink.type = 'image/svg+xml'
      document.head.appendChild(iconLink)
      if (originalIconRef.current === null) originalIconRef.current = '/todo/icon.svg'
    }
    iconLink.href = iconHref
  }, [canShowTabIndicator, state.status, state.phase, state.attachment?.title, state.sessionLabel, displayClock])

  useEffect(() => {
    return () => {
      if (typeof document === 'undefined') return
      if (originalTitleRef.current !== null) document.title = originalTitleRef.current
      const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
      if (link && originalIconRef.current !== null) link.href = originalIconRef.current
    }
  }, [])

  const value: FocusContextValue = {
    state,
    now,
    elapsedSeconds,
    displaySeconds,
    display: displayClock,
    progress,
    phaseDurationSeconds,
    active,
    stageOpen,
    openStage,
    closeStage,
    audioEnabled,
    setAudioEnabled,
    notificationsEnabled,
    notificationPermission,
    toggleNotifications,
    soundMixer,
    setSoundMixer,
    resetSoundMixer,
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
    startDirectTimer,
    detachTask,
    completeAttached,
  }

  return <FocusContext.Provider value={value}>{children}</FocusContext.Provider>
}
