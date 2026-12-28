'use client'

import { useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, Play, Plus, Star } from 'lucide-react'
import { resolveAccent } from '@/lib/workspace/accents'
import { formatDueDate } from '@/lib/workspace/dates'
import { filterTasks, sortListTasks, type SortKey, type SortState } from '@/lib/workspace/filters'
import type { BoardWithTasks, Task } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'
import { useFocus } from './focus/focus-provider'
import { FocusBadges, TaskTitle } from './task-card'
import { PriorityMark, TagPill } from './ui/bits'
import { TaskCheckbox } from './ui/checkbox'
import { Menu } from './ui/floating'
import { useWorkspace } from './workspace-provider'

const SORT_COLUMNS: Array<{ key: Exclude<SortKey, 'manual'>; label: string }> = [
  { key: 'title', label: 'Title' },
  { key: 'status', label: 'Status' },
  { key: 'priority', label: 'Priority' },
  { key: 'tags', label: 'Tags' },
  { key: 'due', label: 'Due date' },
]

const SORT_LABELS: Record<SortKey, string> = {
  manual: 'Manual',
  title: 'Title',
  status: 'Status',
  priority: 'Priority',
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
  const { filters, openTask, setTaskCompleted, toggleTodayFocus } = useWorkspace()
  const focus = useFocus()
  const [sort, setSort] = useState<SortState>({ key: 'manual', dir: 'asc' })

  const sorted = sortListTasks(filterTasks(board.tasks, filters), board, sort)
  const columnTitle = (columnId: string) => board.columns.find((column) => column.id === columnId)?.title ?? '—'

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
      // Viewer boards are read-only: run a local free-form timer without any API writes.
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
        className={cn('font-mono text-meta tabular-nums', overdue ? 'text-danger' : 'text-muted')}
        title={overdue ? `${due.full} · Overdue` : due.full}
      >
        {due.label}
      </span>
    )
  }

  const sortMenuEntries = [
    ...(['manual', 'title', 'status', 'priority', 'tags', 'due'] as SortKey[]).map((key) => ({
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
    <div className="scroll-thin flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-20 sm:px-6">
      <div className="flex items-center justify-between gap-3 pb-2 md:hidden">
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
              className="inline-flex h-7 items-center gap-1.5 rounded-card border border-line bg-surface px-2 text-meta text-ink transition-colors duration-[120ms] hover:border-line-strong"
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
          <col className="w-[40px]" />
          <col />
          <col className="w-[128px]" />
          <col className="w-[108px]" />
          <col className="w-[164px]" />
          <col className="w-[112px]" />
          <col className="w-[84px]" />
        </colgroup>
        <thead className="sticky top-0 z-10 bg-surface">
          <tr className="border-b border-line">
            <th scope="col" className="py-2.5 pl-1 text-left">
              <span className="sr-only">Completed</span>
            </th>
            {SORT_COLUMNS.map((column) => {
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
                      'group/sort inline-flex h-7 items-center gap-1 rounded-[4px] text-meta font-medium transition-colors duration-[120ms]',
                      active ? 'text-ink' : 'text-muted hover:text-ink',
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
                      <ArrowUpDown className="size-3 opacity-0 transition-opacity duration-[120ms] group-hover/sort:opacity-60" aria-hidden="true" />
                    )}
                  </button>
                </th>
              )
            })}
            <th scope="col" className="py-2.5 pr-1 text-right">
              <span className="sr-only">Today and focus</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((task) => {
            const extraTags = task.tags.length - 2
            return (
              <tr
                key={task.id}
                onClick={(event) => {
                  if ((event.target as HTMLElement).closest('button')) return
                  openTask(task.id)
                }}
                className="group cursor-pointer border-b border-line bg-surface transition-colors duration-[120ms] hover:bg-raised/70"
              >
                <td className="py-2.5 pl-1 align-middle">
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
                    <FocusBadges task={task} />
                  </div>
                </td>
                <td className="py-2 pr-3 align-middle">
                  <span className="block truncate text-ui text-muted">{columnTitle(task.columnId)}</span>
                </td>
                <td className="py-2 pr-3 align-middle">
                  <PriorityMark priority={task.priority} />
                </td>
                <td className="py-2 pr-3 align-middle">
                  {task.tags.length > 0 ? (
                    <span className="flex min-w-0 items-center gap-1.5">
                      {task.tags.slice(0, 2).map((tag) => (
                        <TagPill key={tag} tag={tag} />
                      ))}
                      {extraTags > 0 ? (
                        <span className="shrink-0 text-meta text-muted" title={task.tags.slice(2).map((tag) => `#${tag}`).join(' ')}>
                          +{extraTags}
                        </span>
                      ) : null}
                    </span>
                  ) : null}
                </td>
                <td className="py-2 pr-3 align-middle">{dueCell(task)}</td>
                <td className="py-2 pr-1 align-middle">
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
                    <button
                      type="button"
                      onClick={() => launchFocus(task)}
                      aria-label={canEdit ? `Focus on “${task.title}”` : `Start a focus timer for “${task.title}”`}
                      title="Focus"
                      className="inline-flex size-7 items-center justify-center rounded-[6px] text-muted transition-[opacity,background-color,color] duration-[120ms] hover:bg-raised hover:text-ink md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
                    >
                      <Play className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </td>
              </tr>
            )
          })}
          {canEdit ? (
            <tr className="bg-surface">
              <td colSpan={7} className="py-2 pl-1">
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
                  <span className="text-meta text-muted">{columnTitle(task.columnId)}</span>
                  <PriorityMark priority={task.priority} />
                  {dueCell(task)}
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
                <button
                  type="button"
                  onClick={() => launchFocus(task)}
                  aria-label={canEdit ? `Focus on “${task.title}”` : `Start a focus timer for “${task.title}”`}
                  className="inline-flex size-8 items-center justify-center rounded-[6px] text-muted transition-colors duration-[120ms] hover:bg-raised hover:text-ink"
                >
                  <Play className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>

      {canEdit ? (
        <button
          type="button"
          onClick={onAddTask}
          className="mt-3 inline-flex h-8 items-center gap-1.5 self-start rounded-card px-2 text-ui text-muted transition-colors duration-[120ms] hover:bg-raised hover:text-ink md:hidden"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          Add task
        </button>
      ) : null}
    </div>
  )
}
