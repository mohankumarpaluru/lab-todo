'use client'

import { useEffect, useState } from 'react'
import { MotionConfig } from 'motion/react'
import { resolveAccent } from '@/lib/workspace/accents'
import { AdminUsers } from './admin-users'
import { BoardView } from './board-view'
import { CommandPalette } from './command-palette'
import { Dashboard } from './dashboard'
import { FocusDock } from './focus/focus-dock'
import { FocusProvider } from './focus/focus-provider'
import { FocusStage } from './focus/focus-stage'
import { ForcedPasswordChange } from './forced-password-change'
import { LoginView } from './login-view'
import { TodayView } from './today-view'
import { SetupRequired } from './setup-required'
import { ShortcutsDialog } from './shortcuts-dialog'
import { ToastHost } from './toast-host'
import { TopBar } from './top-bar'
import { TriageDeck } from './triage-deck'
import { useWorkspace, WorkspaceProvider } from './workspace-provider'

function platformModifier(): string {
  if (typeof navigator === 'undefined') return '⌘'
  const platform = `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`
  return /Mac|iPhone|iPad|iPod/i.test(platform) ? '⌘' : 'Ctrl'
}

function WorkspaceShell() {
  const { ready, status, route, session, board, permissions, requestQuickAdd } = useWorkspace()
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [modifier, setModifier] = useState('⌘')

  useEffect(() => setModifier(platformModifier()), [])

  useEffect(() => {
    setPaletteOpen(false)
  }, [route])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null
      const typing =
        !!target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)

      if (!session || session.mustChangePassword) return

      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen((open) => !open)
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === '?' && !typing && !paletteOpen) {
        event.preventDefault()
        setShortcutsOpen(true)
        return
      }
      if (
        (event.key === 'n' || event.key === 'N') &&
        !typing &&
        route.name === 'board' &&
        permissions.canEditTasks &&
        !paletteOpen &&
        !shortcutsOpen
      ) {
        event.preventDefault()
        requestQuickAdd()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [route, permissions.canEditTasks, paletteOpen, shortcutsOpen, session, requestQuickAdd])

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
    <div className="flex h-dvh flex-col overflow-hidden bg-canvas">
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
        className="workspace-canvas relative min-h-0 flex-1 overflow-hidden outline-none"
      >
        {route.name === 'dashboard' ? (
          <Dashboard />
        ) : route.name === 'today' ? (
          <TodayView />
        ) : route.name === 'users' ? (
          <AdminUsers />
        ) : route.name === 'board' ? (
          <BoardView />
        ) : null}
      </main>
      <ToastHost />
      <FocusDock onOpenPalette={() => setPaletteOpen(true)} accent={activeAccent} />
      <FocusStage />
      <TriageDeck />
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />
      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} modifier={modifier} />
    </div>
  )
}

export function WorkspaceApp() {
  return (
    <WorkspaceProvider>
      <FocusProvider>
        <MotionConfig reducedMotion="user">
          <WorkspaceShell />
        </MotionConfig>
      </FocusProvider>
    </WorkspaceProvider>
  )
}
