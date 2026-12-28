'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import {
  Bell,
  ChevronsUpDown,
  Columns3,
  Keyboard,
  KeyRound,
  LayoutGrid,
  List,
  LogOut,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react'
import { accentDotClass, resolveAccent } from '@/lib/workspace/accents'
import { cn } from '@/lib/utils'
import { ChangePasswordModal } from './change-password-modal'
import { FilterButton } from './filters'
import { useFocus } from './focus/focus-provider'
import { ThemeToggle } from './theme-toggle'
import { IconButton } from './ui/button'
import { Initials, Kbd } from './ui/bits'
import { Menu } from './ui/floating'
import { Segmented } from './ui/segmented'
import { useWorkspace } from './workspace-provider'

export function TopBar({ onOpenPalette }: { onOpenPalette: () => void }) {
  const {
    route,
    navigate,
    session,
    boards,
    board,
    viewMode,
    setViewMode,
    syncState,
    refreshAll,
    refreshing,
    permissions,
    signOut,
    keycapHudEnabled,
    setKeycapHudEnabled,
  } = useWorkspace()
  const focus = useFocus()
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [modifier, setModifier] = useState('⌘')
  const [milestoneKey, setMilestoneKey] = useState(0)
  const prevDoneRef = useRef<{ boardId: string; percent: number } | null>(null)

  useEffect(() => {
    const platform = typeof navigator !== 'undefined' ? `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}` : ''
    if (platform && !/Mac|iPhone|iPad|iPod/i.test(platform)) setModifier('Ctrl')
  }, [])

  const onBoard = route.name === 'board'
  const activeBoardId = onBoard ? route.boardId : null
  const activeBoardSummary = onBoard ? boards.find((item) => item.id === activeBoardId) : undefined
  const activeBoardTitle = board?.title ?? activeBoardSummary?.title ?? 'Board'
  const activeAccent = resolveAccent(board?.id === activeBoardId ? board?.accent : activeBoardSummary?.accent)
  const saving = syncState === 'saving'
  const totalCount = board?.tasks.length ?? 0
  const doneCount = board ? board.tasks.filter((task) => task.completed).length : 0
  const donePercent = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0

  useEffect(() => {
    if (!onBoard || !board || totalCount === 0) {
      prevDoneRef.current = null
      return
    }
    const prev = prevDoneRef.current
    if (prev && prev.boardId === board.id && prev.percent < 100 && donePercent === 100) {
      setMilestoneKey((k) => k + 1)
    }
    prevDoneRef.current = { boardId: board.id, percent: donePercent }
  }, [onBoard, board, totalCount, donePercent])

  if (!session) return null

  return (
    <header
      data-accent={onBoard ? activeAccent : undefined}
      className="relative z-30 flex h-topbar shrink-0 items-center gap-2 border-b border-line bg-canvas/95 px-3 backdrop-blur-sm sm:px-5"
    >
      {/* Left: wordmark + contextual board switcher (no duplicate Today/Boards nav) */}
      <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
        <Link
          href="/"
          aria-label="lab / todo — all boards"
          className="lab-press inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-[6px] px-1.5 font-mono text-[14px] font-semibold tracking-[-0.02em] text-ink transition-colors hover:bg-raised"
        >
          <span>lab</span>
          <span className="font-normal text-muted">/</span>
          <span>todo</span>
        </Link>

        {onBoard ? (
          <>
            <span className="hidden h-4 w-px bg-line sm:block" aria-hidden="true" />
            <Menu
              align="start"
              label="Switch board"
              minWidth={240}
              renderTrigger={(props) => (
                <button
                  {...props}
                  aria-label={`Board: ${activeBoardTitle}. Switch board`}
                  className="lab-press inline-flex h-8 shrink-0 items-center gap-1 rounded-[8px] border border-transparent px-1.5 text-ui font-medium text-ink transition-colors hover:border-line hover:bg-raised sm:min-w-0 sm:max-w-[230px] sm:gap-1.5 sm:px-2"
                >
                  <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', accentDotClass(activeAccent))} />
                  <span className="hidden truncate sm:inline">{activeBoardTitle}</span>
                  <ChevronsUpDown className="size-3.5 shrink-0 text-muted" aria-hidden="true" />
                </button>
              )}
              entries={[
                { type: 'label', id: 'switch-label', label: 'Boards' },
                ...boards.map((item) => ({
                  id: item.id,
                  label: item.title,
                  dot: accentDotClass(item.accent),
                  checked: item.id === activeBoardId,
                  hint: String(item.openCount),
                  onSelect: () => navigate({ name: 'board', boardId: item.id }),
                })),
                { type: 'separator', id: 'switch-sep' },
                {
                  id: 'all-boards',
                  label: 'All boards',
                  icon: LayoutGrid,
                  onSelect: () => navigate({ name: 'dashboard' }),
                },
              ]}
            />
          </>
        ) : null}
      </div>

      {/* Center: Kanban / List toggle on active board */}
      {onBoard ? (
        <div className="hidden shrink-0 md:block">
          <Segmented
            ariaLabel="Board view"
            value={viewMode}
            onChange={setViewMode}
            options={[
              { value: 'kanban', label: 'Kanban', icon: Columns3 },
              { value: 'list', label: 'List', icon: List },
            ]}
          />
        </div>
      ) : null}

      {/* Right: Search, Filter, Sync, Surface Material Switch, Account Menu */}
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onOpenPalette}
          aria-label="Open command lens"
          className="hidden h-8 w-[148px] items-center gap-2 rounded-[8px] border border-line bg-recessed pl-2.5 pr-1.5 text-ui text-muted transition-colors duration-[120ms] hover:border-line-strong hover:text-ink sm:inline-flex lg:w-[200px]"
        >
          <Search className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="flex-1 truncate text-left">Search…</span>
          <Kbd>{modifier}K</Kbd>
        </button>
        <IconButton label="Open command lens" onClick={onOpenPalette} className="sm:hidden">
          <Search className="size-4" aria-hidden="true" />
        </IconButton>

        {onBoard ? <FilterButton /> : null}

        {onBoard ? (
          <div className="flex items-center">
            <span
              className="hidden w-[58px] pr-1 text-right font-mono text-[11px] tabular-nums text-dim sm:inline"
              aria-live="polite"
            >
              {saving ? 'SAVING' : 'SAVED'}
            </span>
            <IconButton
              label={refreshing ? 'Refreshing workspace' : 'Refresh workspace'}
              onClick={() => void refreshAll()}
              disabled={refreshing}
            >
              <RefreshCw className={cn('size-3.5', (refreshing || saving) && 'spin-refresh')} aria-hidden="true" />
            </IconButton>
          </div>
        ) : null}

        <ThemeToggle />

        <Menu
          align="end"
          label="Account menu"
          minWidth={228}
          renderTrigger={(props) => (
            <button
              {...props}
              aria-label="Account menu"
              className="lab-press inline-flex size-8 shrink-0 items-center justify-center rounded-full transition-colors duration-[120ms] hover:bg-raised"
            >
              <Initials name={session.displayName} />
            </button>
          )}
          entries={[
            { type: 'label', id: 'account', label: `${session.displayName} · @${session.username}` },
            { type: 'separator', id: 'account-sep' },
            {
              id: 'password',
              label: 'Change password',
              icon: KeyRound,
              onSelect: () => setPasswordOpen(true),
            },
            {
              id: 'keycap-hud',
              label: 'Keycap Echo HUD',
              icon: Keyboard,
              checked: keycapHudEnabled,
              onSelect: () => setKeycapHudEnabled(!keycapHudEnabled),
            },
            {
              id: 'browser-notify',
              label: 'Browser notifications',
              icon: Bell,
              checked: focus.notificationsEnabled,
              onSelect: () => void focus.toggleNotifications(),
            },
            ...(permissions.canManageUsers
              ? [
                  {
                    id: 'users',
                    label: 'Admin users',
                    icon: Users,
                    checked: route.name === 'users',
                    onSelect: () => navigate({ name: 'users' }),
                  },
                ]
              : []),
            { type: 'separator', id: 'account-sep-2' },
            {
              id: 'sign-out',
              label: 'Sign out',
              icon: LogOut,
              danger: true,
              onSelect: () => void signOut(),
            },
          ]}
        />
      </div>

      {/* 2px board completion hairline along bottom edge of top bar (pulses once on hitting 100%) */}
      {onBoard && board ? (
        <span
          key={milestoneKey}
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute -bottom-px left-0 h-[2px] w-full origin-left bg-accent transition-transform duration-500 ease-[cubic-bezier(0.2,0,0,1)]',
            milestoneKey > 0 && donePercent === 100 && 'animate-milestone-pulse',
          )}
          style={{ transform: `scaleX(${donePercent / 100})` }}
        />
      ) : null}

      <ChangePasswordModal open={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </header>
  )
}
