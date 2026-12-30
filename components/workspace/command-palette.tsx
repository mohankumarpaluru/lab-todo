'use client'

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import {
  ArrowRight,
  CalendarDays,
  Check,
  Columns3,
  CornerDownLeft,
  Keyboard,
  KeyRound,
  Layers,
  LayoutGrid,
  List,
  LogOut,
  Palette,
  Play,
  Plus,
  Search,
  Star,
  Sunset,
  Timer,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { accentDotClass, resolveAccent } from '@/lib/workspace/accents'
import { parseCommandQuery, type SurfaceMaterial } from '@/lib/workspace/command-query'
import { formatDueDate, formatDuration } from '@/lib/workspace/dates'
import type { BoardAccent, Priority } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'
import { ChangePasswordModal } from './change-password-modal'
import { CreateTaskDialog } from './create-task-dialog'
import { useFocus } from './focus/focus-provider'
import { setSurface, toggleTheme } from './theme-toggle'
import { ChecklistBadge, Kbd, PriorityMark, TagPill } from './ui/bits'
import { useScrollLock } from './ui/dialog'
import { useWorkspace } from './workspace-provider'

interface PreviewTask {
  id: string
  boardId: string
  boardTitle: string
  boardAccent: BoardAccent
  columnTitle: string
  title: string
  description: string
  priority: Priority
  tags: string[]
  dueDate: string | null
  completed: boolean
  isTodayFocus: boolean
  timeSpentSeconds: number
  pomodoroCount: number
  editable: boolean
}

interface CommandItem {
  id: string
  group: 'Direct' | 'Tasks' | 'Actions' | 'Boards'
  label: string
  hint?: string
  keywords?: string
  icon: LucideIcon
  dotClass?: string
  task?: PreviewTask
  run: () => void
}

const MATERIAL_LABEL: Record<SurfaceMaterial, string> = {
  obsidian: 'Obsidian',
  paper: 'Warm Paper',
  eink: 'E-Ink Mono',
}

interface CommandPaletteProps {
  open: boolean
  onClose: () => void
  onOpenShortcuts: () => void
}

export function CommandPalette({ open, onClose, onOpenShortcuts }: CommandPaletteProps) {
  const {
    boards,
    board,
    today,
    route,
    navigate,
    viewMode,
    setViewMode,
    permissions,
    signOut,
    openTask,
    openTriage,
    openShutdown,
    toggleTodayFocus,
    setTaskCompletedAnywhere,
    echoKey,
    pushToast,
  } = useWorkspace()
  const focus = useFocus()
  const [mounted, setMounted] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [createOpen, setCreateOpen] = useState(false)
  const [passwordOpen, setPasswordOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const baseId = useId()
  const listId = `${baseId}-list`

  useScrollLock(open)

  useEffect(() => {
    setMounted(true)
  }, [])

  const parsed = useMemo(() => parseCommandQuery(query), [query])
  const hasEditableBoard = Boolean(today?.boards.some((b) => b.editable) || permissions.canEditTasks)

  // Merge active board tasks + cross-board today.attachable tasks without duplicates.
  const searchableTasks = useMemo<PreviewTask[]>(() => {
    const map = new Map<string, PreviewTask>()
    if (board) {
      const colMap = new Map(board.columns.map((c) => [c.id, c.title]))
      const accent = resolveAccent(board.accent)
      for (const task of board.tasks) {
        map.set(`${board.id}:${task.id}`, {
          id: task.id,
          boardId: board.id,
          boardTitle: board.title,
          boardAccent: accent,
          columnTitle: colMap.get(task.columnId) ?? 'Column',
          title: task.title,
          description: task.description,
          priority: task.priority,
          tags: task.tags,
          dueDate: task.dueDate,
          completed: task.completed,
          isTodayFocus: task.isTodayFocus === true,
          timeSpentSeconds: task.timeSpentSeconds ?? 0,
          pomodoroCount: task.pomodoroCount ?? 0,
          editable: permissions.canEditTasks,
        })
      }
    }
    for (const task of today?.searchable ?? today?.attachable ?? []) {
      const key = `${task.boardId}:${task.id}`
      if (map.has(key)) continue
      map.set(key, {
        id: task.id,
        boardId: task.boardId,
        boardTitle: task.boardTitle,
        boardAccent: task.boardAccent,
        columnTitle: task.columnTitle,
        title: task.title,
        description: task.description,
        priority: task.priority,
        tags: task.tags,
        dueDate: task.dueDate,
        completed: task.completed,
        isTodayFocus: task.isTodayFocus === true,
        timeSpentSeconds: task.timeSpentSeconds ?? 0,
        pomodoroCount: task.pomodoroCount ?? 0,
        editable: task.editable,
      })
    }
    return [...map.values()]
  }, [board, today?.searchable, today?.attachable, permissions.canEditTasks])

  const items = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = []

    // Direct syntax actions
    if (parsed.kind === 'timer') {
      list.push({
        id: 'direct-timer',
        group: 'Direct',
        label: `Start ${parsed.minutes}m timer — ${parsed.label}`,
        hint: 'Tunnel Vision',
        icon: Timer,
        run: () => {
          focus.startDirectTimer(parsed.minutes, parsed.label)
          echoKey('⌘K', `${parsed.minutes}m timer`)
        },
      })
    } else if (parsed.kind === 'theme') {
      list.push({
        id: 'direct-theme',
        group: 'Direct',
        label: `Switch material to ${MATERIAL_LABEL[parsed.material]}`,
        hint: parsed.material,
        icon: Palette,
        run: () => {
          setSurface(parsed.material)
          pushToast({ message: `Surface → ${MATERIAL_LABEL[parsed.material]}` })
        },
      })
    } else if (parsed.kind === 'ritual') {
      if (parsed.ritual === 'triage' && hasEditableBoard) {
        list.push({
          id: 'direct-triage',
          group: 'Direct',
          label: 'Open Rapid-Fire Triage Deck',
          icon: Layers,
          run: () => openTriage(),
        })
      } else if (parsed.ritual === 'wrap') {
        list.push({
          id: 'direct-wrap',
          group: 'Direct',
          label: 'Start Shutdown Ritual (Wrap Day)',
          hint: '⇧W',
          icon: Sunset,
          run: () => openShutdown(),
        })
      } else if (parsed.ritual === 'today') {
        list.push({
          id: 'direct-today',
          group: 'Direct',
          label: 'Go to Today Cockpit',
          icon: CalendarDays,
          run: () => navigate({ name: 'today' }),
        })
      } else if (parsed.ritual === 'boards') {
        list.push({
          id: 'direct-boards',
          group: 'Direct',
          label: 'Go to All Boards',
          icon: LayoutGrid,
          run: () => navigate({ name: 'dashboard' }),
        })
      } else if (parsed.ritual === 'focus') {
        list.push({
          id: 'direct-focus',
          group: 'Direct',
          label: 'Open Tunnel Vision Focus Stage',
          hint: 'F',
          icon: Play,
          run: () => focus.openStage(),
        })
      } else if (parsed.ritual === 'shortcuts') {
        list.push({
          id: 'direct-shortcuts',
          group: 'Direct',
          label: 'Open Keyboard Shortcuts',
          hint: '?',
          icon: Keyboard,
          run: () => onOpenShortcuts(),
        })
      }
    }

    const needle = parsed.kind === 'search' ? parsed.text.toLowerCase() : ''

    // Tasks
    const matchingTasks = searchableTasks
      .filter((task) => {
        if (!needle) return !task.completed
        return (
          task.title.toLowerCase().includes(needle) ||
          task.boardTitle.toLowerCase().includes(needle) ||
          task.tags.some((tag) => tag.toLowerCase().includes(needle))
        )
      })
      .slice(0, needle ? 12 : 6)

    for (const task of matchingTasks) {
      list.push({
        id: `task-${task.boardId}-${task.id}`,
        group: 'Tasks',
        label: task.title,
        hint: task.columnTitle,
        icon: Check,
        dotClass: accentDotClass(task.boardAccent),
        task,
        run: () => {
          navigate({ name: 'board', boardId: task.boardId })
          openTask(task.id)
        },
      })
    }

    // Actions
    const actions: CommandItem[] = [
      ...(hasEditableBoard
        ? [
            {
              id: 'action-create-task',
              group: 'Actions' as const,
              label: 'Create a task',
              keywords: 'new add todo',
              hint: 'N',
              icon: Plus,
              run: () => setCreateOpen(true),
            },
            {
              id: 'action-triage',
              group: 'Actions' as const,
              label: 'Rapid-Fire Triage Deck',
              keywords: 'triage backlog overdue deck',
              icon: Layers,
              run: () => openTriage(),
            },
          ]
        : []),
      {
        id: 'action-wrap',
        group: 'Actions',
        label: 'Shutdown Ritual (Wrap Day)',
        keywords: 'wrap shutdown eod receipt clock out',
        hint: '⇧W',
        icon: Sunset,
        run: () => openShutdown(),
      },
      {
        id: 'action-focus',
        group: 'Actions',
        label: 'Open Tunnel Vision Focus Stage',
        keywords: 'timer pomodoro stopwatch synth',
        hint: 'F',
        icon: Play,
        run: () => focus.openStage(),
      },
      ...(route.name === 'board'
        ? [
            viewMode === 'kanban'
              ? {
                  id: 'action-view-list',
                  group: 'Actions' as const,
                  label: 'Switch to List view',
                  keywords: 'view table',
                  hint: 'V',
                  icon: List,
                  run: () => setViewMode('list'),
                }
              : {
                  id: 'action-view-kanban',
                  group: 'Actions' as const,
                  label: 'Switch to Kanban view',
                  keywords: 'view columns',
                  hint: 'V',
                  icon: Columns3,
                  run: () => setViewMode('kanban'),
                },
          ]
        : []),
      {
        id: 'action-theme',
        group: 'Actions',
        label: 'Cycle surface material',
        keywords: 'obsidian paper eink dark light mono theme',
        hint: '⇧T',
        icon: Palette,
        run: () => {
          const next = toggleTheme()
          pushToast({ message: `Surface → ${MATERIAL_LABEL[next]}` })
        },
      },
      ...(route.name !== 'today'
        ? [
            {
              id: 'action-today',
              group: 'Actions' as const,
              label: 'Go to Today Cockpit',
              keywords: 'today runway overdue starred',
              icon: CalendarDays,
              run: () => navigate({ name: 'today' }),
            },
          ]
        : []),
      ...(route.name !== 'dashboard'
        ? [
            {
              id: 'action-dashboard',
              group: 'Actions' as const,
              label: 'Go to All Boards',
              keywords: 'home overview back',
              icon: LayoutGrid,
              run: () => navigate({ name: 'dashboard' }),
            },
          ]
        : []),
      ...(permissions.canManageUsers && route.name !== 'users'
        ? [
            {
              id: 'action-users',
              group: 'Actions' as const,
              label: 'Admin users',
              keywords: 'accounts people members',
              icon: Users,
              run: () => navigate({ name: 'users' }),
            },
          ]
        : []),
      {
        id: 'action-password',
        group: 'Actions',
        label: 'Change password',
        keywords: 'account security',
        icon: KeyRound,
        run: () => setPasswordOpen(true),
      },
      {
        id: 'action-shortcuts',
        group: 'Actions',
        label: 'Keyboard shortcuts',
        keywords: 'help keys',
        hint: '?',
        icon: Keyboard,
        run: () => onOpenShortcuts(),
      },
      {
        id: 'action-sign-out',
        group: 'Actions',
        label: 'Sign out',
        keywords: 'log out exit',
        icon: LogOut,
        run: () => void signOut(),
      },
    ]

    for (const action of actions) {
      if (!needle || `${action.label} ${action.keywords ?? ''}`.toLowerCase().includes(needle)) {
        list.push(action)
      }
    }

    for (const b of boards) {
      if (!needle || b.title.toLowerCase().includes(needle) || 'boards'.includes(needle)) {
        list.push({
          id: `board-${b.id}`,
          group: 'Boards',
          label: b.title,
          hint: `${b.openCount} open`,
          dotClass: accentDotClass(b.accent),
          icon: LayoutGrid,
          run: () => navigate({ name: 'board', boardId: b.id }),
        })
      }
    }

    return list.slice(0, 22)
  }, [
    parsed,
    searchableTasks,
    boards,
    route.name,
    viewMode,
    permissions,
    hasEditableBoard,
    navigate,
    openTask,
    openTriage,
    openShutdown,
    setViewMode,
    signOut,
    onOpenShortcuts,
    focus,
    echoKey,
    pushToast,
  ])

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
    if (activeIndex >= items.length) setActiveIndex(0)
  }, [activeIndex, items.length])

  useEffect(() => {
    if (!open) return
    document.getElementById(`${baseId}-opt-${activeIndex}`)?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, open, baseId])

  const selectedItem = items[activeIndex] ?? null
  const previewTask = selectedItem?.task ?? null

  function execute(item: CommandItem) {
    onClose()
    item.run()
  }

  function focusSelectedTask(task: PreviewTask) {
    if (task.completed) return
    onClose()
    if (task.editable) {
      focus.startWithTask({
        boardId: task.boardId,
        taskId: task.id,
        title: task.title,
        boardTitle: task.boardTitle,
        accent: task.boardAccent,
        editable: true,
      })
    } else if (focus.state.status !== 'running') {
      focus.start()
    }
    focus.openStage()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((idx) => (items.length ? (idx + 1) % items.length : 0))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((idx) => (items.length ? (idx - 1 + items.length) % items.length : 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (selectedItem) execute(selectedItem)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    } else if (previewTask && (event.altKey || event.metaKey || event.ctrlKey)) {
      const k = event.key.toLowerCase()
      if (k === 'f' && !previewTask.completed) {
        event.preventDefault()
        focusSelectedTask(previewTask)
      } else if (k === 't' && previewTask.editable) {
        event.preventDefault()
        void toggleTodayFocus(previewTask.boardId, previewTask.id, !previewTask.isTodayFocus)
      } else if (k === 'd' && previewTask.editable) {
        event.preventDefault()
        void setTaskCompletedAnywhere(previewTask.boardId, previewTask.id, !previewTask.completed)
        onClose()
      }
    }
  }

  const optionId = (index: number) => `${baseId}-opt-${index}`

  return (
    <>
      {mounted
        ? createPortal(
            <AnimatePresence>
              {open ? (
                <div className="fixed inset-0 z-[80] flex items-start justify-center px-3 pt-[8vh] sm:px-4 sm:pt-[12vh]">
                  <motion.div
                    className="absolute inset-0 bg-canvas/75 backdrop-blur-sm"
                    aria-hidden="true"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, transition: { duration: 0.1 } }}
                    onClick={onClose}
                  />
                  <motion.div
                    role="dialog"
                    aria-modal="true"
                    aria-label="Split Command Lens"
                    initial={{ opacity: 0, y: -10, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -6, scale: 0.985, transition: { duration: 0.11 } }}
                    transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
                    className="relative flex w-full max-w-[780px] flex-col overflow-hidden rounded-[14px] border border-line-strong bg-dock shadow-modal"
                  >
                    {/* Search input bar */}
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
                        aria-activedescendant={items[activeIndex] ? optionId(activeIndex) : undefined}
                        aria-label="Command lens search"
                        placeholder="Search tasks, or type 25m focus / > theme eink / > triage / > wrap"
                        autoComplete="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        className="no-focus-ring h-[52px] min-w-0 flex-1 bg-transparent text-[14px] text-ink placeholder:text-dim"
                      />
                      {parsed.kind !== 'search' ? (
                        <span className="hidden shrink-0 rounded-[5px] border border-accent/40 bg-accent-soft px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-accent sm:inline-flex">
                          {parsed.kind === 'timer'
                            ? `Timer · ${parsed.minutes}m`
                            : parsed.kind === 'theme'
                              ? `Theme · ${parsed.material}`
                              : `Cmd · ${parsed.ritual}`}
                        </span>
                      ) : null}
                      <Kbd>Esc</Kbd>
                    </div>

                    {/* Split dual-pane body */}
                    <div className="grid max-h-[min(420px,56dvh)] min-h-0 grid-cols-1 overflow-hidden md:grid-cols-[minmax(0,1fr)_280px]">
                      {/* Left: Results list */}
                      <div
                        id={listId}
                        role="listbox"
                        aria-label="Commands and results"
                        className="scroll-thin min-h-0 max-h-[min(420px,56dvh)] overflow-y-auto p-1.5 md:border-r md:border-line"
                      >
                        {items.length === 0 ? (
                          <p className="px-3 py-10 text-center font-mono text-[12px] text-muted">
                            No matches found.
                          </p>
                        ) : (
                          items.map((item, idx) => {
                            const active = idx === activeIndex
                            const prev = idx > 0 ? items[idx - 1] : null
                            const Icon = item.icon
                            return (
                              <div key={item.id}>
                                {!prev || prev.group !== item.group ? (
                                  <div
                                    role="presentation"
                                    className="px-2.5 pb-1 pt-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-dim"
                                  >
                                    {item.group}
                                  </div>
                                ) : null}
                                <div
                                  id={optionId(idx)}
                                  role="option"
                                  aria-selected={active}
                                  onMouseMove={() => {
                                    if (!active) setActiveIndex(idx)
                                  }}
                                  onMouseDown={(event) => event.preventDefault()}
                                  onClick={() => execute(item)}
                                  className={cn(
                                    'flex h-9 cursor-pointer items-center gap-2.5 rounded-[7px] px-2.5 text-[13px] transition-colors duration-[80ms]',
                                    active ? 'bg-raised text-ink' : 'text-ink/85 hover:bg-raised/60',
                                  )}
                                >
                                  {item.dotClass ? (
                                    <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', item.dotClass)} />
                                  ) : (
                                    <Icon className="size-3.5 shrink-0 text-muted" aria-hidden="true" />
                                  )}
                                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                                  {item.hint ? (
                                    <span className="shrink-0 font-mono text-[11px] text-dim">{item.hint}</span>
                                  ) : null}
                                  {active ? <CornerDownLeft className="size-3 shrink-0 text-accent" aria-hidden="true" /> : null}
                                </div>
                              </div>
                            )
                          })
                        )}
                      </div>

                      {/* Right: Live task preview pane */}
                      <div className="hidden flex-col justify-between bg-recessed/45 p-4 md:flex">
                        {previewTask ? (
                          <>
                            <div className="flex flex-col gap-3">
                              <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-muted">
                                <span className="inline-flex min-w-0 items-center gap-1.5">
                                  <span
                                    aria-hidden="true"
                                    className={cn('size-2 shrink-0 rounded-full', accentDotClass(previewTask.boardAccent))}
                                  />
                                  <span className="truncate">{previewTask.boardTitle}</span>
                                </span>
                                <span className="shrink-0 rounded-[4px] border border-line bg-surface px-1.5 py-px text-[10px] text-dim">
                                  {previewTask.columnTitle}
                                </span>
                              </div>

                              <h3 className="text-[15px] font-semibold leading-snug text-ink">
                                {previewTask.title}
                              </h3>

                              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                <PriorityMark priority={previewTask.priority} />
                                {previewTask.dueDate ? (
                                  <span
                                    className={cn(
                                      'inline-flex items-center gap-1 font-mono tabular-nums',
                                      formatDueDate(previewTask.dueDate).overdue && !previewTask.completed
                                        ? 'text-danger'
                                        : 'text-muted',
                                    )}
                                  >
                                    <CalendarDays className="size-3" aria-hidden="true" />
                                    {formatDueDate(previewTask.dueDate).label}
                                  </span>
                                ) : null}
                                <ChecklistBadge description={previewTask.description} />
                                {previewTask.timeSpentSeconds > 0 ? (
                                  <span className="font-mono tabular-nums text-dim">
                                    {formatDuration(previewTask.timeSpentSeconds)}
                                  </span>
                                ) : null}
                              </div>

                              {previewTask.tags.length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                  {previewTask.tags.slice(0, 4).map((tag) => (
                                    <TagPill key={tag} tag={tag} />
                                  ))}
                                </div>
                              ) : null}

                              {previewTask.description.trim() ? (
                                <p className="line-clamp-5 whitespace-pre-line border-t border-line pt-2.5 text-[12px] leading-relaxed text-muted">
                                  {previewTask.description
                                    .replace(/^\s*[-*]\s+\[[xX]\]\s*/gm, '☑ ')
                                    .replace(/^\s*[-*]\s+\[\s\]\s*/gm, '☐ ')
                                    .replace(/[#*_`]/g, '')
                                    .trim()}
                                </p>
                              ) : (
                                <p className="border-t border-line pt-2.5 font-mono text-[11px] text-dim">
                                  No notes attached.
                                </p>
                              )}
                            </div>

                            <div className="mt-4 flex flex-wrap gap-1.5 border-t border-line pt-3">
                              {!previewTask.completed ? (
                                <button
                                  type="button"
                                  onClick={() => focusSelectedTask(previewTask)}
                                  className="lab-press inline-flex h-7 items-center gap-1 rounded-[7px] bg-accent px-2.5 text-[11px] font-medium text-on-accent"
                                >
                                  <Play className="size-3" fill="currentColor" aria-hidden="true" />
                                  Focus
                                </button>
                              ) : null}
                              {previewTask.editable ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void toggleTodayFocus(previewTask.boardId, previewTask.id, !previewTask.isTodayFocus)
                                    }}
                                    className="lab-press inline-flex h-7 items-center gap-1 rounded-[7px] border border-line bg-surface px-2 text-[11px] font-medium text-ink hover:border-line-strong"
                                  >
                                    <Star
                                      className={cn('size-3', previewTask.isTodayFocus && 'text-accent')}
                                      fill={previewTask.isTodayFocus ? 'currentColor' : 'none'}
                                      aria-hidden="true"
                                    />
                                    {previewTask.isTodayFocus ? 'Unpin' : 'Pin Today'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void setTaskCompletedAnywhere(previewTask.boardId, previewTask.id, !previewTask.completed)
                                      onClose()
                                    }}
                                    className="lab-press inline-flex h-7 items-center gap-1 rounded-[7px] border border-line bg-surface px-2 text-[11px] font-medium text-ink hover:border-break-accent/60"
                                  >
                                    <Check className="size-3 text-break-accent" aria-hidden="true" />
                                    {previewTask.completed ? 'Reopen' : 'Done'}
                                  </button>
                                </>
                              ) : null}
                            </div>
                          </>
                        ) : (
                          <div className="flex h-full flex-col justify-between text-[12px] text-muted">
                            <div className="space-y-2">
                              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-dim">
                                Direct Syntax
                              </span>
                              <ul className="space-y-1.5 font-mono text-[11px]">
                                <li className="flex items-center justify-between gap-2">
                                  <span className="text-ink">25m fix pooling</span>
                                  <ArrowRight className="size-3 text-dim" aria-hidden="true" />
                                </li>
                                <li className="flex items-center justify-between gap-2">
                                  <span className="text-ink">&gt; theme eink</span>
                                  <span className="text-dim">material</span>
                                </li>
                                <li className="flex items-center justify-between gap-2">
                                  <span className="text-ink">&gt; triage</span>
                                  <span className="text-dim">deck</span>
                                </li>
                                <li className="flex items-center justify-between gap-2">
                                  <span className="text-ink">&gt; wrap</span>
                                  <span className="text-dim">ritual</span>
                                </li>
                              </ul>
                            </div>
                            <p className="font-mono text-[10px] text-dim">
                              Select a task on the left for live preview.
                            </p>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Footer hotkeys */}
                    <div className="relative z-10 flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line bg-recessed px-4 py-2 font-mono text-[11px] text-dim">
                      <span className="inline-flex items-center gap-1">
                        <Kbd>↑</Kbd>
                        <Kbd>↓</Kbd>
                        <span className="font-sans">Navigate</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Kbd>Enter</Kbd>
                        <span className="font-sans">Open</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Kbd>Alt+F</Kbd>
                        <span className="font-sans">Focus</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Kbd>Alt+T</Kbd>
                        <span className="font-sans">Pin Today</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Kbd>Alt+D</Kbd>
                        <span className="font-sans">Complete</span>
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
