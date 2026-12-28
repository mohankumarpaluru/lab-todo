'use client'

import { useEffect, useState } from 'react'
import {
  ChevronsUpDown,
  Columns3,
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
  } = useWorkspace()
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [modifier, setModifier] = useState('⌘')

  useEffect(() => {
    const platform = typeof navigator !== 'undefined' ? `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}` : ''
    if (platform && !/Mac|iPhone|iPad|iPod/i.test(platform)) setModifier('Ctrl')
  }, [])

  if (!session) return null

  const onBoard = route.name === 'board'
  const activeBoardId = onBoard ? route.boardId : null
  const activeBoardSummary = onBoard ? boards.find((item) => item.id === activeBoardId) : undefined
  const activeBoardTitle = board?.title ?? activeBoardSummary?.title ?? 'Board'
  const activeAccent = resolveAccent(board?.id === activeBoardId ? board?.accent : activeBoardSummary?.accent)
  const saving = syncState === 'saving'

  const viewToggle = (
    <Segmented
      ariaLabel="Board view"
      value={viewMode}
      onChange={setViewMode}
      options={[
        { value: 'kanban', label: 'Kanban', icon: Columns3 },
        { value: 'list', label: 'List', icon: List },
      ]}
    />
  )

  return (
    <header className="relative z-30 flex h-topbar shrink-0 items-center gap-1 border-b border-line bg-canvas px-2.5 sm:px-4">
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <button
          type="button"
          onClick={() => navigate({ name: 'dashboard' })}
          aria-label="lab / todo — all boards"
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-card px-1.5 font-mono text-ui font-medium tracking-[-0.02em] text-ink transition-colors duration-[120ms] hover:bg-raised"
        >
          <span>lab</span>
          <span className="text-muted">/</span>
          <span>todo</span>
        </button>

        {onBoard ? (
          <>
            <span className="mx-0.5 hidden h-4 w-px bg-line sm:block" aria-hidden="true" />
            <Menu
              align="start"
              label="Switch board"
              minWidth={240}
              renderTrigger={(props) => (
                <button
                  {...props}
                  aria-label={`Board: ${activeBoardTitle}. Switch board`}
                  className="inline-flex h-8 min-w-0 max-w-[120px] items-center gap-1.5 rounded-card px-2 text-ui font-medium text-ink transition-colors duration-[120ms] hover:bg-raised sm:max-w-[220px]"
                >
                  <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', accentDotClass(activeAccent))} />
                  <span className="truncate">{activeBoardTitle}</span>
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

      {onBoard ? <div className="hidden shrink-0 md:block">{viewToggle}</div> : null}

      <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
        <button
          type="button"
          onClick={onOpenPalette}
          aria-label="Search boards and tasks"
          className="hidden h-8 w-[160px] items-center gap-2 rounded-card border border-line bg-surface pl-2.5 pr-1.5 text-ui text-muted transition-colors duration-[120ms] hover:border-line-strong hover:text-ink sm:inline-flex lg:w-[212px]"
        >
          <Search className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="flex-1 truncate text-left">Search</span>
          <Kbd>{modifier} K</Kbd>
        </button>
        <IconButton label="Search boards and tasks" onClick={onOpenPalette} className="sm:hidden">
          <Search className="size-4" aria-hidden="true" />
        </IconButton>

        {onBoard ? <FilterButton /> : null}

        {onBoard ? (
          <div className="flex items-center">
            <span
              className="hidden w-[54px] pr-1 text-right font-mono text-meta tabular-nums text-muted sm:inline"
              aria-live="polite"
            >
              {saving ? 'Saving…' : 'Saved'}
            </span>
            <IconButton
              label={refreshing ? 'Refreshing workspace' : 'Refresh workspace'}
              onClick={() => void refreshAll()}
              disabled={refreshing}
            >
              <RefreshCw className={cn('size-4', (refreshing || saving) && 'spin-refresh')} aria-hidden="true" />
            </IconButton>
          </div>
        ) : null}

        <ThemeToggle />

        <Menu
          align="end"
          label="Account menu"
          minWidth={216}
          renderTrigger={(props) => (
            <button
              {...props}
              aria-label="Account menu"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-full transition-colors duration-[120ms] hover:bg-raised"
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
    </header>
  )
}
