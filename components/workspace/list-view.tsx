'use client'

import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, Play, Plus, Star } from 'lucide-react'
import { resolveAccent } from '@/lib/workspace/accents'
import { formatDueDate } from '@/lib/workspace/dates'
import { filterTasks, sortListTasks, type SortKey, type SortState } from '@/lib/workspace/filters'
import { getListNeighborTaskId } from '@/lib/workspace/kanban-nav'
import { formatAssigneeOptionLabel, isTeamMode, resolveAssigneeDisplay } from '@/lib/workspace/members'
import type { BoardWithTasks, Task } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'
import { useFocus } from './focus/focus-provider'
import { FocusBadges, TaskTitle } from './task-card'
import { ChecklistBadge, Initials, PriorityMark, TagPill } from './ui/bits'
import { TaskCheckbox } from './ui/checkbox'
import { Menu } from './ui/floating'
import { useWorkspace } from './workspace-provider'

const BASE_SORT_COLUMNS: Array<{ key: Exclude<SortKey, 'manual'>; label: string }> = [
  { key: 'title', label: 'Title' },
  { key: 'status', label: 'Status' },
  { key: 'priority', label: 'Priority' },
  { key: 'tags', label: 'Tags' },
  { key: 'due', label: 'Due date' },
]

const TEAM_SORT_COLUMNS: Array<{ key: Exclude<SortKey, 'manual'>; label: string }> = [
  { key: 'title', label: 'Title' },
  { key: 'status', label: 'Status' },
  { key: 'priority', label: 'Priority' },
  { key: 'assignee', label: 'Assignee' },
  { key: 'tags', label: 'Tags' },
  { key: 'due', label: 'Due date' },
]

const SORT_LABELS: Record<SortKey, string> = {
  manual: 'Manual',
  title: 'Title',
  status: 'Status',
  priority: 'Priority',
  assignee: 'Assignee',
  tags: 'Tags',
  due: 'Due date',
}

function defaultDirection(key: SortKey): SortState['dir'] {
  return key === 'priority' ? 'desc' : 'asc'
}

interface ListViewProps {
  board: BoardWithTasks
  canEdit: boolean
  onAddTask: () => void
}

export function ListView({ board, canEdit, onAddTask }: ListViewProps) {
  const {
    users,
    filters,
    openTask,
    activeTaskId,
    setTaskCompleted,
    toggleTodayFocus,
    cursorTaskId,
    setCursorTaskId,
    echoKey,
    triageOpen,
    shutdownOpen,
    offClock,
  } = useWorkspace()
  const focus = useFocus()
  const [sort, setSort] = useState<SortState>({ key: 'manual', dir: 'asc' })

  const team = isTeamMode(board)
  const sortColumns = team ? TEAM_SORT_COLUMNS : BASE_SORT_COLUMNS
  const assigneeOf = (task: Task) => (team ? resolveAssigneeDisplay(task, board, users) : null)
  const sorted = sortListTasks(
    filterTasks(board.tasks, filters),
    board,
    sort,
    team ? (id) => (id ? resolveAssigneeDisplay({ assigneeId: id }, board, users)?.displayName ?? id : '') : undefined,
  )
  const columnTitle = (columnId: string) => board.columns.find((column) => column.id === columnId)?.title ?? '—'

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
      const target = event.target as HTMLElement | null
      const typing =
        !!target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      if (typing) return
      if (activeTaskId || focus.stageOpen || triageOpen || shutdownOpen || offClock) return
      if (document.querySelector('[role="dialog"]')) return

      const key = event.key.toLowerCase()
      if (key === 'j' || key === 'k') {
        event.preventDefault()
        const nextId = getListNeighborTaskId(sorted, cursorTaskId, key === 'j' ? 'next' : 'prev')
        if (nextId) {
          setCursorTaskId(nextId)
          echoKey(key.toUpperCase(), key === 'j' ? 'Next row' : 'Prev row')
          document.querySelector<HTMLElement>(`[data-list-task-id="${nextId}"]`)?.scrollIntoView({ block: 'nearest' })
        }
        return
      }
      if (!cursorTaskId) return
      if (event.key === 'Enter') {
        event.preventDefault()
        openTask(cursorTaskId)
        echoKey('↵', 'Open task')
      } else if (key === 'x' && canEdit) {
        event.preventDefault()
        const task = board.tasks.find((item) => item.id === cursorTaskId)
        if (task) {
          void setTaskCompleted(board.id, task.id, !task.completed)
          echoKey('X', task.completed ? 'Reopened' : 'Completed')
        }
      } else if (event.key === 'Escape') {
        setCursorTaskId(null)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [
    sorted,
    cursorTaskId,
    setCursorTaskId,
    openTask,
    setTaskCompleted,
    board.id,
    board.tasks,
    canEdit,
    activeTaskId,
    focus.stageOpen,
    triageOpen,
    shutdownOpen,
    offClock,
    echoKey,
  ])

  function toggleSort(key: SortKey) {
    setSort((previous) => {
      if (previous.key === key) {
        if (key === 'manual') return previous
        return { key, dir: previous.dir === 'asc' ? 'desc' : 'asc' }
      }
      return { key, dir: defaultDirection(key) }
    })
  }

  function toggleComplete(task: Task) {
    if (!canEdit) return
    void setTaskCompleted(board.id, task.id, !task.completed)
  }

  function toggleStar(task: Task) {
    if (!canEdit) return
    void toggleTodayFocus(board.id, task.id, !task.isTodayFocus)
  }

  function launchFocus(task: Task) {
    if (task.completed) return
    if (canEdit) {
      focus.startWithTask({
        boardId: board.id,
        taskId: task.id,
        title: task.title,
        boardTitle: board.title,
        accent: resolveAccent(board.accent),
        editable: true,
      })
    } else if (focus.state.status !== 'running') {
      focus.start()
    }
    focus.openStage()
  }

  const dueCell = (task: Task) => {
    if (!task.dueDate) return null
    const due = formatDueDate(task.dueDate)
    const overdue = due.overdue && !task.completed
    return (
      <span
        className={cn('font-mono text-[11px] tabular-nums', overdue ? 'text-danger' : 'text-muted')}
        title={overdue ? `${due.full} · Overdue` : due.full}
      >
        {due.label}
      </span>
    )
  }

  const sortMenuEntries = [
    ...(['manual', 'title', 'status', 'priority', ...(team ? ['assignee'] : []), 'tags', 'due'] as SortKey[]).map((key) => ({
      id: key,
      label: SORT_LABELS[key],
      checked: sort.key === key,
      hint: sort.key === key && key !== 'manual' ? (sort.dir === 'asc' ? '↑' : '↓') : undefined,
      onSelect: () => setSort({ key, dir: key === 'manual' ? 'asc' : defaultDirection(key) }),
    })),
    { type: 'separator' as const, id: 'sort-sep' },
    {
      id: 'reverse',
      label: 'Reverse direction',
      disabled: sort.key === 'manual',
      onSelect: () => setSort((previous) => ({ ...previous, dir: previous.dir === 'asc' ? 'desc' : 'asc' })),
    },
  ]

  return (
    <div className="scroll-thin flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-28 sm:px-6">
      <div className="flex items-center justify-between gap-3 py-2 md:hidden">
        <span className="font-mono text-meta tabular-nums text-muted">
          {sorted.length} {sorted.length === 1 ? 'task' : 'tasks'}
        </span>
        <Menu
          align="end"
          label="Sort tasks"
          minWidth={192}
          renderTrigger={(props) => (
            <button
              {...props}
              className="inline-flex h-7 items-center gap-1.5 rounded-[8px] border border-line bg-surface px-2 text-meta text-ink transition-colors duration-[120ms] hover:border-line-strong"
            >
              <ArrowUpDown className="size-3.5 text-muted" aria-hidden="true" />
              Sort: {SORT_LABELS[sort.key]}
              <ChevronDown className="size-3.5 text-muted" aria-hidden="true" />
            </button>
          )}
          entries={sortMenuEntries}
        />
      </div>

      <table className="hidden w-full min-w-[720px] table-fixed border-collapse md:table">
        <colgroup>
          <col className="w-[44px]" />
          <col />
          <col className="w-[120px]" />
          <col className="w-[98px]" />
          {team ? <col className="w-[152px]" /> : null}
          <col className="w-[156px]" />
          <col className="w-[104px]" />
          <col className="w-[82px]" />
        </colgroup>
        <thead className="sticky top-0 z-10 bg-canvas/95 backdrop-blur-sm">
          <tr className="border-b border-line">
            <th scope="col" className="py-2.5 pl-2 text-left">
              <span className="sr-only">Completed</span>
            </th>
            {sortColumns.map((column) => {
              const active = sort.key === column.key
              return (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                  className="py-2 pl-0 pr-3 text-left font-normal"
                >
                  <button
                    type="button"
                    onClick={() => toggleSort(column.key)}
                    className={cn(
                      'group/sort inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-[4px] font-mono text-[10px] uppercase tracking-[0.14em] transition-colors duration-[120ms]',
                      active ? 'text-ink' : 'text-dim hover:text-ink',
                    )}
                  >
                    {column.label}
                    {active ? (
                      sort.dir === 'asc' ? (
                        <ArrowUp className="size-3" aria-hidden="true" />
                      ) : (
                        <ArrowDown className="size-3" aria-hidden="true" />
                      )
                    ) : (
                      <ArrowUpDown
                        className="size-3 opacity-0 transition-opacity duration-[120ms] group-hover/sort:opacity-60"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                </th>
              )
            })}
            <th scope="col" className="py-2.5 pr-2 text-right">
              <span className="sr-only">Today and focus</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((task) => {
            const extraTags = task.tags.length - 2
            const focused = cursorTaskId === task.id
            return (
              <tr
                key={task.id}
                data-list-task-id={task.id}
                data-cursor-focused={focused ? 'true' : 'false'}
                onClick={(event) => {
                  if ((event.target as HTMLElement).closest('button')) return
                  openTask(task.id)
                }}
                className={cn(
                  'group cursor-pointer border-b border-line transition-colors duration-[120ms]',
                  focused ? 'bg-accent-soft/45' : 'bg-surface hover:bg-raised/60',
                )}
              >
                <td className="relative py-2.5 pl-2 align-middle">
                  {focused ? (
                    <motion.span
                      layoutId="list-cursor-frame"
                      transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 left-0 w-[2.5px] bg-accent"
                    />
                  ) : null}
                  <TaskCheckbox
                    checked={task.completed}
                    onToggle={() => toggleComplete(task)}
                    label={task.completed ? `Mark “${task.title}” as not completed` : `Mark “${task.title}” as completed`}
                    disabled={!canEdit}
                  />
                </td>
                <td className="py-2 pr-3 align-middle">
                  <div className="flex min-w-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openTask(task.id)}
                      className="min-w-0 flex-1 rounded-[4px] text-left"
                      title={task.title}
                    >
                      <TaskTitle title={task.title} completed={task.completed} />
                    </button>
                    <ChecklistBadge description={task.description} />
                    <FocusBadges task={task} />
                  </div>
                </td>
                <td className="py-2 pr-3 align-middle">
                  <span className="block truncate font-mono text-[11px] text-muted">{columnTitle(task.columnId)}</span>
                </td>
                <td className="py-2 pr-3 align-middle">
                  <PriorityMark priority={task.priority} />
                </td>
                {team ? (
                  <td className="py-2 pr-3 align-middle">
                    {(() => {
                      const assignee = assigneeOf(task)
                      if (!assignee) {
                        return <span className="font-mono text-[11px] text-dim">—</span>
                      }
                      return (
                        <span
                          className="inline-flex max-w-[140px] items-center gap-1.5 text-meta text-muted"
                          title={formatAssigneeOptionLabel(assignee)}
                        >
                          <Initials name={assignee.displayName} className="size-5 text-[9px]" />
                          <span className="truncate">{formatAssigneeOptionLabel(assignee)}</span>
                        </span>
                      )
                    })()}
                  </td>
                ) : null}
                <td className="py-2 pr-3 align-middle">
                  {task.tags.length > 0 ? (
                    <span className="flex min-w-0 items-center gap-1.5">
                      {task.tags.slice(0, 2).map((tag) => (
                        <TagPill key={tag} tag={tag} />
                      ))}
                      {extraTags > 0 ? (
                        <span
                          className="shrink-0 font-mono text-[11px] text-dim"
                          title={task.tags.slice(2).map((tag) => `#${tag}`).join(' ')}
                        >
                          +{extraTags}
                        </span>
                      ) : null}
                    </span>
                  ) : null}
                </td>
                <td className="py-2 pr-3 align-middle">{dueCell(task)}</td>
                <td className="py-2 pr-2 align-middle">
                  <div className="flex items-center justify-end gap-0.5">
                    {canEdit ? (
                      <button
                        type="button"
                        onClick={() => toggleStar(task)}
                        aria-pressed={task.isTodayFocus === true}
                        aria-label={task.isTodayFocus ? `Remove “${task.title}” from today` : `Star “${task.title}” for today`}
                        title={task.isTodayFocus ? 'In today’s focus' : 'Star for today'}
                        className={cn(
                          'inline-flex size-7 items-center justify-center rounded-[6px] transition-[opacity,background-color,color] duration-[120ms] hover:bg-raised',
                          task.isTodayFocus
                            ? 'text-accent'
                            : 'text-muted hover:text-ink md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100',
                        )}
                      >
                        <Star className="size-3.5" fill={task.isTodayFocus ? 'currentColor' : 'none'} aria-hidden="true" />
                      </button>
                    ) : null}
                    {!task.completed ? (
                      <button
                        type="button"
                        onClick={() => launchFocus(task)}
                        aria-label={canEdit ? `Focus on “${task.title}”` : `Start a focus timer for “${task.title}”`}
                        title="Focus"
                        className="inline-flex size-7 items-center justify-center rounded-[6px] text-muted transition-[opacity,background-color,color] duration-[120ms] hover:bg-raised hover:text-accent md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
                      >
                        <Play className="size-3.5" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                </td>
              </tr>
            )
          })}
          {canEdit ? (
            <tr className="bg-surface">
              <td colSpan={team ? 8 : 7} className="py-2 pl-2">
                <button
                  type="button"
                  onClick={onAddTask}
                  className="inline-flex h-7 items-center gap-1.5 rounded-[6px] px-1.5 text-ui text-muted transition-colors duration-[120ms] hover:text-ink"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  Add task
                </button>
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>

      <ul className="flex flex-col border-t border-line md:hidden">
        {sorted.map((task) => (
          <li key={task.id} className="border-b border-line bg-surface px-2 py-3">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5">
                <TaskCheckbox
                  checked={task.completed}
                  onToggle={() => toggleComplete(task)}
                  label={task.completed ? `Mark “${task.title}” as not completed` : `Mark “${task.title}” as completed`}
                  disabled={!canEdit}
                />
              </span>
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => openTask(task.id)}
                  className="block w-full rounded-[4px] text-left"
                >
                  <span
                    className={cn(
                      'text-body font-medium leading-6',
                      task.completed ? 'text-muted line-through decoration-muted' : 'text-ink',
                    )}
                  >
                    {task.title}
                  </span>
                </button>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <span className="font-mono text-[11px] text-muted">{columnTitle(task.columnId)}</span>
                  <PriorityMark priority={task.priority} />
                  {(() => {
                    const assignee = assigneeOf(task)
                    if (!assignee) return null
                    return (
                      <span
                        className="inline-flex items-center gap-1 text-meta text-muted"
                        title={formatAssigneeOptionLabel(assignee)}
                      >
                        <Initials name={assignee.displayName} className="size-4 text-[8px]" />
                        <span className="max-w-[110px] truncate">{assignee.displayName}</span>
                      </span>
                    )
                  })()}
                  {dueCell(task)}
                  <ChecklistBadge description={task.description} />
                  <FocusBadges task={task} />
                </div>
                {task.tags.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {task.tags.map((tag) => (
                      <TagPill key={tag} tag={tag} />
                    ))}
                  </div>
                ) : null}
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                {canEdit ? (
                  <button
                    type="button"
                    onClick={() => toggleStar(task)}
                    aria-pressed={task.isTodayFocus === true}
                    aria-label={task.isTodayFocus ? `Remove “${task.title}” from today` : `Star “${task.title}” for today`}
                    className={cn(
                      'inline-flex size-8 items-center justify-center rounded-[6px] transition-colors duration-[120ms] hover:bg-raised',
                      task.isTodayFocus ? 'text-accent' : 'text-muted hover:text-ink',
                    )}
                  >
                    <Star className="size-3.5" fill={task.isTodayFocus ? 'currentColor' : 'none'} aria-hidden="true" />
                  </button>
                ) : null}
                {!task.completed ? (
                  <button
                    type="button"
                    onClick={() => launchFocus(task)}
                    aria-label={canEdit ? `Focus on “${task.title}”` : `Start a focus timer for “${task.title}”`}
                    className="inline-flex size-8 items-center justify-center rounded-[6px] text-muted transition-colors duration-[120ms] hover:bg-raised hover:text-ink"
                  >
                    <Play className="size-3.5" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </div>
          </li>
        ))}
      </ul>

      {canEdit ? (
        <button
          type="button"
          onClick={onAddTask}
          className="mt-3 inline-flex h-8 items-center gap-1.5 self-start rounded-[8px] px-2 text-ui text-muted transition-colors duration-[120ms] hover:bg-raised hover:text-ink md:hidden"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          Add task
        </button>
      ) : null}
    </div>
  )
}
