'use client'

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import {
  CalendarDays,
  CircleCheck,
  Columns3,
  Command,
  CornerDownLeft,
  KeyRound,
  LayoutGrid,
  List,
  LogOut,
  Plus,
  Search,
  Sun,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { ChangePasswordModal } from './change-password-modal'
import { CreateTaskDialog } from './create-task-dialog'
import { toggleTheme } from './theme-toggle'
import { Kbd } from './ui/bits'
import { useScrollLock } from './ui/dialog'
import { useWorkspace } from './workspace-provider'

interface CommandItem {
  id: string
  group: string
  label: string
  hint?: string
  keywords?: string
  icon: LucideIcon
  run: () => void
}

interface CommandPaletteProps {
  open: boolean
  onClose: () => void
  onOpenShortcuts: () => void
}

export function CommandPalette({ open, onClose, onOpenShortcuts }: CommandPaletteProps) {
  const { boards, board, route, navigate, viewMode, setViewMode, permissions, signOut, openTask } = useWorkspace()
  const [mounted, setMounted] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [createOpen, setCreateOpen] = useState(false)
  const [passwordOpen, setPasswordOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const baseId = useId()
  const listId = `${baseId}-list`

  useScrollLock(open)

  useEffect(() => setMounted(true), [])

  const items = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = []

    for (const item of boards) {
      list.push({
        id: `board-${item.id}`,
        group: 'Boards',
        label: item.title,
        hint: `${item.openCount} open`,
        keywords: 'board open jump switch',
        icon: LayoutGrid,
        run: () => navigate({ name: 'board', boardId: item.id }),
      })
    }

    const needle = query.trim().toLowerCase()
    if (board && needle) {
      const matches = board.tasks
        .filter((task) => task.title.toLowerCase().includes(needle) || task.tags.some((tag) => tag.includes(needle)))
        .slice(0, 5)
      for (const task of matches) {
        list.push({
          id: `task-${task.id}`,
          group: 'Tasks on this board',
          label: task.title,
          hint: board.columns.find((column) => column.id === task.columnId)?.title,
          keywords: task.tags.join(' '),
          icon: CircleCheck,
          run: () => openTask(task.id),
        })
      }
    }

    if (permissions.canEditTasks && boards.length > 0) {
      list.push({
        id: 'action-create-task',
        group: 'Actions',
        label: 'Create a task',
        keywords: 'new add todo',
        hint: 'N',
        icon: Plus,
        run: () => setCreateOpen(true),
      })
    }
    if (route.name === 'board') {
      list.push(
        viewMode === 'kanban'
          ? {
              id: 'action-view-list',
              group: 'Actions',
              label: 'Switch to List view',
              keywords: 'view table',
              icon: List,
              run: () => setViewMode('list'),
            }
          : {
              id: 'action-view-kanban',
              group: 'Actions',
              label: 'Switch to Kanban view',
              keywords: 'view columns',
              icon: Columns3,
              run: () => setViewMode('kanban'),
            },
      )
    }
    list.push({
      id: 'action-theme',
      group: 'Actions',
      label: 'Cycle surface material',
      keywords: 'dark light eink paper obsidian mono theme mode',
      icon: Sun,
      run: () => toggleTheme(),
    })
    if (route.name !== 'today') {
      list.push({
        id: 'action-today',
        group: 'Actions',
        label: 'Go to Today',
        keywords: 'today runway daily overdue starred due',
        icon: CalendarDays,
        run: () => navigate({ name: 'today' }),
      })
    }
    if (route.name !== 'dashboard') {
      list.push({
        id: 'action-dashboard',
        group: 'Actions',
        label: 'Go to boards',
        keywords: 'home overview back',
        icon: LayoutGrid,
        run: () => navigate({ name: 'dashboard' }),
      })
    }
    if (permissions.canManageUsers && route.name !== 'users') {
      list.push({
        id: 'action-users',
        group: 'Actions',
        label: 'Admin users',
        keywords: 'accounts people members',
        icon: Users,
        run: () => navigate({ name: 'users' }),
      })
    }
    list.push({
      id: 'action-password',
      group: 'Actions',
      label: 'Change password',
      keywords: 'account security',
      icon: KeyRound,
      run: () => setPasswordOpen(true),
    })
    list.push({
      id: 'action-shortcuts',
      group: 'Actions',
      label: 'Keyboard shortcuts',
      keywords: 'help keys',
      hint: '?',
      icon: Command,
      run: () => onOpenShortcuts(),
    })
    list.push({
      id: 'action-sign-out',
      group: 'Actions',
      label: 'Sign out',
      keywords: 'log out exit',
      icon: LogOut,
      run: () => void signOut(),
    })

    return list
  }, [boards, board, query, route.name, viewMode, permissions, navigate, setViewMode, openTask, signOut, onOpenShortcuts])

  const needle = query.trim().toLowerCase()
  const flat = (needle ? items.filter((item) => `${item.label} ${item.group} ${item.keywords ?? ''}`.toLowerCase().includes(needle)) : items).slice(
    0,
    16,
  )

  useEffect(() => {
    if (!open) return
    setQuery('')
    setActiveIndex(0)
    const frame = requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(frame)
  }, [open])

  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  useEffect(() => {
    if (activeIndex >= flat.length) setActiveIndex(0)
  }, [activeIndex, flat.length])

  useEffect(() => {
    if (!open) return
    const element = document.getElementById(`${baseId}-opt-${activeIndex}`)
    element?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, open, baseId, flat.length])

  function execute(item: CommandItem) {
    onClose()
    item.run()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((index) => (flat.length ? (index + 1) % flat.length : 0))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((index) => (flat.length ? (index - 1 + flat.length) % flat.length : 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const item = flat[activeIndex]
      if (item) execute(item)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    }
  }

  const optionId = (index: number) => `${baseId}-opt-${index}`

  return (
    <>
      {mounted
        ? createPortal(
            <AnimatePresence>
              {open ? (
                <div className="fixed inset-0 z-[80] flex items-start justify-center px-4 pt-[10vh] sm:pt-[14vh]">
                  <motion.div
                    className="absolute inset-0 bg-scrim"
                    aria-hidden="true"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, transition: { duration: 0.1 } }}
                    transition={{ duration: 0.16 }}
                    onClick={onClose}
                  />
                  <motion.div
                    role="dialog"
                    aria-modal="true"
                    aria-label="Command palette"
                    initial={{ opacity: 0, y: -8, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.985, transition: { duration: 0.11 } }}
                    transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
                    className="relative flex w-full max-w-[580px] flex-col overflow-hidden rounded-dialog border border-line bg-surface shadow-modal"
                  >
                    <div className="flex items-center gap-2.5 border-b border-line px-4">
                      <Search className="size-4 shrink-0 text-muted" aria-hidden="true" />
                      <input
                        ref={inputRef}
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        onKeyDown={handleKeyDown}
                        role="combobox"
                        aria-expanded="true"
                        aria-controls={listId}
                        aria-autocomplete="list"
                        aria-activedescendant={flat[activeIndex] ? optionId(activeIndex) : undefined}
                        aria-label="Search boards, tasks and commands"
                        placeholder="Jump to a board, find a task, or run a command…"
                        autoComplete="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        className="h-[52px] min-w-0 flex-1 bg-transparent text-body text-ink placeholder:text-muted focus:outline-none"
                      />
                      <Kbd>Esc</Kbd>
                    </div>

                    <div
                      id={listId}
                      role="listbox"
                      aria-label="Commands"
                      className="scroll-thin max-h-[min(360px,52dvh)] overflow-y-auto p-1.5"
                    >
                      {flat.length === 0 ? (
                        <p className="px-3 py-8 text-center text-ui text-muted">No matches.</p>
                      ) : (
                        flat.map((item, index) => {
                          const active = index === activeIndex
                          const previous = index > 0 ? flat[index - 1] : null
                          const Icon = item.icon
                          return (
                            <div key={item.id}>
                              {!previous || previous.group !== item.group ? (
                                <div role="presentation" className="px-2.5 pb-1 pt-2.5 text-meta text-muted">
                                  {item.group}
                                </div>
                              ) : null}
                              <div
                                id={optionId(index)}
                                role="option"
                                aria-selected={active}
                                onMouseMove={() => {
                                  if (!active) setActiveIndex(index)
                                }}
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => execute(item)}
                                className={cn(
                                  'flex h-9 cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 text-ui transition-colors duration-[80ms]',
                                  active ? 'bg-raised text-ink' : 'text-ink',
                                )}
                              >
                                <Icon className="size-4 shrink-0 text-muted" aria-hidden="true" />
                                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                                {item.hint ? (
                                  <span className="shrink-0 font-mono text-meta tabular-nums text-muted">{item.hint}</span>
                                ) : null}
                                {active ? (
                                  <CornerDownLeft className="size-3.5 shrink-0 text-muted" aria-hidden="true" />
                                ) : null}
                              </div>
                            </div>
                          )
                        })
                      )}
                    </div>

                    <div className="flex items-center gap-4 border-t border-line px-4 py-2 text-meta text-muted">
                      <span className="flex items-center gap-1.5">
                        <Kbd>↑</Kbd>
                        <Kbd>↓</Kbd>
                        <span>navigate</span>
                      </span>
                      <span className="flex items-center gap-1.5">
                        <Kbd>↵</Kbd>
                        <span>select</span>
                      </span>
                    </div>
                  </motion.div>
                </div>
              ) : null}
            </AnimatePresence>,
            document.body,
          )
        : null}

      <CreateTaskDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        defaultBoardId={board?.id ?? null}
        onCreated={(task, boardId) => {
          navigate({ name: 'board', boardId })
          openTask(task.id)
        }}
      />

      <ChangePasswordModal open={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </>
  )
}
