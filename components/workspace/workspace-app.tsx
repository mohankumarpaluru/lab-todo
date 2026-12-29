'use client'

import dynamic from 'next/dynamic'
import { useEffect, useState, type ReactNode } from 'react'
import { motion, MotionConfig } from 'motion/react'
import { resolveAccent } from '@/lib/workspace/accents'
import { FocusDock } from './focus/focus-dock'
import { FocusProvider, useFocus } from './focus/focus-provider'
import { ForcedPasswordChange } from './forced-password-change'
import { KeycapEchoHud } from './keycap-echo-hud'
import { LoginView } from './login-view'
import { SetupRequired } from './setup-required'
import { ShortcutsDialog } from './shortcuts-dialog'
import { toggleTheme } from './theme-toggle'
import { ToastHost } from './toast-host'
import { TopBar } from './top-bar'
import { useWorkspace, WorkspaceProvider } from './workspace-provider'

const FocusStage = dynamic(() => import('./focus/focus-stage').then((m) => m.FocusStage), { ssr: false })
const CommandPalette = dynamic(() => import('./command-palette').then((m) => m.CommandPalette), { ssr: false })
const TriageDeck = dynamic(() => import('./triage-deck').then((m) => m.TriageDeck), { ssr: false })
const ShutdownRitualModal = dynamic(() => import('./shutdown-ritual-modal').then((m) => m.ShutdownRitualModal), {
  ssr: false,
})
const OffClockOverlay = dynamic(() => import('./off-clock-overlay').then((m) => m.OffClockOverlay), { ssr: false })

function platformModifier(): string {
  if (typeof navigator === 'undefined') return '⌘'
  const platform = `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`
  return /Mac|iPhone|iPad|iPod/i.test(platform) ? '⌘' : 'Ctrl'
}

const MATERIAL_NAME = {
  obsidian: 'Obsidian',
  paper: 'Warm Paper',
  eink: 'E-Ink Mono',
} as const

function WorkspaceShell({ children }: { children: ReactNode }) {
  const {
    ready,
    status,
    route,
    session,
    board,
    today,
    permissions,
    requestQuickAdd,
    setCaptureOpen,
    setViewMode,
    viewMode,
    cursorTaskId,
    toggleTodayFocus,
    triageOpen,
    shutdownOpen,
    openShutdown,
    closeShutdown,
    tomorrowIntent,
    offClock,
    offClockReceipt,
    dismissOffClock,
    keycapEcho,
    echoKey,
    activeTaskId,
  } = useWorkspace()
  const focus = useFocus()
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [modifier, setModifier] = useState('⌘')

  useEffect(() => {
    setModifier(platformModifier())
  }, [])

  const routeBoardId = route.name === 'board' ? route.boardId : ''

  useEffect(() => {
    setPaletteOpen(false)
  }, [route.name, routeBoardId])

  // Strict auth gate: suppress chrome, dock, overlays, and global shortcuts whenever
  // the workspace is unconfigured, unauthenticated, on /login, or in mustChangePassword.
  const isAuthenticatedWorkspace =
    ready &&
    (!status || status.configured) &&
    Boolean(session) &&
    !session!.mustChangePassword &&
    route.name !== 'login'

  useEffect(() => {
    if (!isAuthenticatedWorkspace) return
    const hasEditableBoard = Boolean(today?.boards.some((b) => b.editable) || permissions.canEditTasks)

    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null
      const typing =
        !!target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)

      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen((open) => !open)
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (typing) return

      const overlayBlocking =
        paletteOpen || shortcutsOpen || triageOpen || shutdownOpen || focus.stageOpen || offClock

      if (event.shiftKey && event.key.toLowerCase() === 'w' && !overlayBlocking) {
        event.preventDefault()
        openShutdown()
        echoKey('⇧W', 'Shutdown Ritual')
        return
      }
      if (event.shiftKey && event.key.toLowerCase() === 't' && !overlayBlocking) {
        event.preventDefault()
        const next = toggleTheme()
        echoKey('⇧T', `Material → ${MATERIAL_NAME[next]}`)
        return
      }
      if (event.shiftKey) return
      if (overlayBlocking) return

      const key = event.key.toLowerCase()

      if (event.key === '?') {
        event.preventDefault()
        setShortcutsOpen(true)
        echoKey('?', 'Shortcuts')
        return
      }
      if (key === 't') {
        // When a board cursor task is focused, T pins/unpins Today; otherwise cycles material.
        if (route.name === 'board' && cursorTaskId && board && permissions.canEditTasks && !activeTaskId) {
          event.preventDefault()
          const targetTask = board.tasks.find((item) => item.id === cursorTaskId)
          if (targetTask) {
            void toggleTodayFocus(board.id, targetTask.id, !targetTask.isTodayFocus)
            echoKey('T', targetTask.isTodayFocus ? 'Unpinned Today' : 'Pinned Today')
          }
          return
        }
        event.preventDefault()
        const next = toggleTheme()
        echoKey('T', `Material → ${MATERIAL_NAME[next]}`)
        return
      }
      if (key === 'c' && hasEditableBoard && !activeTaskId) {
        event.preventDefault()
        setCaptureOpen(true)
        echoKey('C', 'Quick Capture')
        return
      }
      if (key === 'n' && !activeTaskId) {
        if (route.name === 'board' && permissions.canEditTasks) {
          event.preventDefault()
          requestQuickAdd()
          echoKey('N', 'New task')
        } else if (hasEditableBoard) {
          event.preventDefault()
          setCaptureOpen(true)
          echoKey('N', 'Quick Capture')
        }
        return
      }
      if (key === 'v' && route.name === 'board' && !activeTaskId) {
        event.preventDefault()
        const nextMode = viewMode === 'kanban' ? 'list' : 'kanban'
        setViewMode(nextMode)
        echoKey('V', `View → ${nextMode === 'kanban' ? 'Kanban' : 'List'}`)
        return
      }
      if (key === 'f' && !activeTaskId) {
        if (route.name === 'board' && cursorTaskId && board) {
          event.preventDefault()
          const targetTask = board.tasks.find((item) => item.id === cursorTaskId)
          if (targetTask && !targetTask.completed) {
            if (permissions.canEditTasks) {
              focus.startWithTask({
                boardId: board.id,
                taskId: targetTask.id,
                title: targetTask.title,
                boardTitle: board.title,
                accent: resolveAccent(board.accent),
                editable: true,
              })
            } else if (focus.state.status !== 'running') {
              focus.start()
            }
            focus.openStage()
            echoKey('F', 'Focus task')
          }
          return
        }
        event.preventDefault()
        focus.openStage()
        echoKey('F', 'Tunnel Vision')
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    isAuthenticatedWorkspace,
    route.name,
    board,
    today,
    permissions.canEditTasks,
    paletteOpen,
    shortcutsOpen,
    triageOpen,
    shutdownOpen,
    focus,
    offClock,
    cursorTaskId,
    activeTaskId,
    viewMode,
    setViewMode,
    requestQuickAdd,
    setCaptureOpen,
    toggleTodayFocus,
    openShutdown,
    echoKey,
  ])

  if (!ready) {
    return <div className="min-h-dvh bg-canvas" aria-busy="true" />
  }

  if (status && !status.configured) {
    return (
      <>
        <SetupRequired status={status} />
        <ToastHost />
      </>
    )
  }

  if (session && session.mustChangePassword) {
    return (
      <>
        <ForcedPasswordChange />
        <ToastHost />
      </>
    )
  }

  if (!session || route.name === 'login') {
    return (
      <>
        <LoginView />
        <ToastHost />
      </>
    )
  }

  const activeAccent = route.name === 'board' ? resolveAccent(board?.accent) : 'terracotta'

  return (
    <div className="flex h-dvh flex-col overflow-hidden overscroll-y-contain bg-canvas">
      <a
        href="#workspace-main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[95] focus:rounded-card focus:border focus:border-line focus:bg-surface focus:px-3 focus:py-2 focus:text-ui focus:text-ink"
      >
        Skip to content
      </a>
      <TopBar onOpenPalette={() => setPaletteOpen(true)} />
      <main
        id="workspace-main"
        tabIndex={-1}
        data-accent={activeAccent}
        className="workspace-canvas lab-canvas-bg relative min-h-0 flex-1 overflow-hidden outline-none"
      >
        <motion.div
          key={`${route.name}${routeBoardId ? `:${routeBoardId}` : ''}`}
          initial={{ opacity: 0.45, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.13, ease: [0.22, 1, 0.36, 1] }}
          className="flex h-full min-h-0 flex-col"
        >
          {children}
        </motion.div>
      </main>
      <ToastHost />
      <KeycapEchoHud event={keycapEcho} />
      <FocusDock accent={activeAccent} />
      <FocusStage />
      <TriageDeck />
      <ShutdownRitualModal open={shutdownOpen} onClose={closeShutdown} />
      <OffClockOverlay
        open={offClock}
        receipt={offClockReceipt}
        tomorrowIntent={tomorrowIntent}
        onDismiss={dismissOffClock}
      />
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />
      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} modifier={modifier} />
    </div>
  )
}

export function WorkspaceApp({ children }: { children: ReactNode }) {
  return (
    <WorkspaceProvider>
      <FocusProvider>
        <MotionConfig reducedMotion="user">
          <WorkspaceShell>{children}</WorkspaceShell>
        </MotionConfig>
      </FocusProvider>
    </WorkspaceProvider>
  )
}
