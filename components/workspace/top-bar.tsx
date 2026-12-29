'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import {
  Bell,
  ChevronsUpDown,
  Columns3,
  Download,
  Keyboard,
  KeyRound,
  LayoutGrid,
  List,
  LogOut,
  RefreshCw,
  Search,
  Share,
  Users,
} from 'lucide-react'
import { accentDotClass, resolveAccent } from '@/lib/workspace/accents'
import { cn } from '@/lib/utils'
import { ChangePasswordModal } from './change-password-modal'
import { FilterButton } from './filters'
import { useFocus } from './focus/focus-provider'
import { BrandWordmark } from './brand-mark'
import { ThemeToggle } from './theme-toggle'
import { IconButton } from './ui/button'
import { Initials, Kbd } from './ui/bits'
import { Dialog } from './ui/dialog'
import { Menu } from './ui/floating'
import { Segmented } from './ui/segmented'
import { usePwaInstall } from './use-pwa-install'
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
  const pwa = usePwaInstall()
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [iosInstallOpen, setIosInstallOpen] = useState(false)
  const [modifier, setModifier] = useState('⌘')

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
          className="lab-press inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-[6px] px-1.5 transition-colors hover:bg-raised"
        >
          <BrandWordmark size="md" />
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
                  className="lab-press inline-flex h-8 shrink-0 items-center gap-1 rounded-[8px] border border-transparent px-1.5 text-ui font-medium text-ink transition-colors hover:border-line hover:bg-raised sm:min-w-0 sm:shrink sm:max-w-[230px] sm:gap-1.5 sm:px-2"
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
          className="hidden h-8 w-[184px] items-center gap-2 rounded-[8px] border border-line bg-recessed pl-2.5 pr-1.5 text-ui text-muted transition-colors duration-[120ms] hover:border-line-strong hover:text-ink lg:inline-flex xl:w-[200px]"
        >
          <Search className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="flex-1 truncate text-left">Search…</span>
          <Kbd>{modifier}K</Kbd>
        </button>
        <IconButton label="Open command lens" onClick={onOpenPalette} className="lg:hidden">
          <Search className="size-4" aria-hidden="true" />
        </IconButton>

        {onBoard ? <FilterButton /> : null}

        {onBoard ? (
          <div className="flex items-center">
            <span
              className="hidden w-[58px] pr-1 text-right font-mono text-[11px] tabular-nums text-dim lg:inline"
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
            ...(pwa.mode !== 'hidden'
              ? [
                  {
                    id: 'install-app',
                    label: 'Install app',
                    icon: Download,
                    onSelect: () => {
                      if (pwa.mode === 'ios') setIosInstallOpen(true)
                      else void pwa.promptInstall()
                    },
                  },
                ]
              : []),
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

      <ChangePasswordModal open={passwordOpen} onClose={() => setPasswordOpen(false)} />

      <Dialog
        open={iosInstallOpen}
        onClose={() => setIosInstallOpen(false)}
        title="Install lab / todo"
        size="sm"
      >
        <p className="flex items-center gap-2 text-ui text-muted">
          <Share className="size-4 shrink-0 text-accent" aria-hidden="true" />
          <span>Share → Add to Home Screen</span>
        </p>
      </Dialog>
    </header>
  )
}
