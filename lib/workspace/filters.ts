import { addDays, toISODate } from './dates'
import { UNASSIGNED_FILTER_ID } from './members'
import type { BoardWithTasks, Priority, Task } from './types'

export type DueFilter = 'any' | 'overdue' | 'week' | 'none'
export type CompletionFilter = 'all' | 'open' | 'done'

export interface FilterState {
  columnIds: string[]
  priorities: Priority[]
  tags: string[]
  assigneeIds: string[]
  due: DueFilter
  completion: CompletionFilter
}

export const EMPTY_FILTERS: FilterState = {
  columnIds: [],
  priorities: [],
  tags: [],
  assigneeIds: [],
  due: 'any',
  completion: 'all',
}

export function countActiveFilters(filters: FilterState): number {
  return (
    filters.columnIds.length +
    filters.priorities.length +
    filters.tags.length +
    filters.assigneeIds.length +
    (filters.due !== 'any' ? 1 : 0) +
    (filters.completion !== 'all' ? 1 : 0)
  )
}

export function isFilterActive(filters: FilterState): boolean {
  return countActiveFilters(filters) > 0
}

export function taskMatchesFilters(task: Task, filters: FilterState, now: Date = new Date()): boolean {
  if (filters.columnIds.length > 0 && !filters.columnIds.includes(task.columnId)) return false
  if (filters.priorities.length > 0 && !filters.priorities.includes(task.priority)) return false
  if (filters.tags.length > 0 && !filters.tags.some((tag) => task.tags.includes(tag))) return false
  if (filters.assigneeIds.length > 0) {
    const key = task.assigneeId ?? UNASSIGNED_FILTER_ID
    if (!filters.assigneeIds.includes(key)) return false
  }
  if (filters.completion === 'open' && task.completed) return false
  if (filters.completion === 'done' && !task.completed) return false

  if (filters.due !== 'any') {
    const today = toISODate(now)
    if (filters.due === 'none') {
      if (task.dueDate) return false
    } else if (!task.dueDate) {
      return false
    } else if (filters.due === 'overdue') {
      if (task.completed || task.dueDate >= today) return false
    } else if (filters.due === 'week') {
      const horizon = toISODate(addDays(now, 7))
      if (task.dueDate < today || task.dueDate > horizon) return false
    }
  }
  return true
}

export function filterTasks(tasks: Task[], filters: FilterState, now: Date = new Date()): Task[] {
  if (!isFilterActive(filters)) return tasks
  return tasks.filter((task) => taskMatchesFilters(task, filters, now))
}

export function boardTags(tasks: Task[]): string[] {
  const tags = new Set<string>()
  for (const task of tasks) for (const tag of task.tags) tags.add(tag)
  return [...tags].sort((a, b) => a.localeCompare(b))
}

export function dueFilterLabel(value: DueFilter): string {
  switch (value) {
    case 'overdue':
      return 'Overdue'
    case 'week':
      return 'Next 7 days'
    case 'none':
      return 'No due date'
    default:
      return 'Any'
  }
}

export function completionFilterLabel(value: CompletionFilter): string {
  if (value === 'open') return 'Incomplete'
  if (value === 'done') return 'Completed'
  return 'All'
}

export type SortKey = 'manual' | 'title' | 'status' | 'priority' | 'assignee' | 'tags' | 'due'
export type SortDir = 'asc' | 'desc'

export interface SortState {
  key: SortKey
  dir: SortDir
}

const PRIORITY_RANK: Record<Priority, number> = { low: 0, medium: 1, high: 2 }

export function sortListTasks(
  tasks: Task[],
  board: BoardWithTasks,
  sort: SortState,
  assigneeNameOf?: (assigneeId: string | null | undefined) => string,
): Task[] {
  const columnIndex = new Map(board.columns.map((column, index) => [column.id, index]))
  const sign = sort.dir === 'asc' ? 1 : -1
  const list = [...tasks]

  if (sort.key === 'manual') {
    return list.sort(
      (a, b) => (columnIndex.get(a.columnId) ?? 0) - (columnIndex.get(b.columnId) ?? 0) || a.order - b.order,
    )
  }

  return list.sort((a, b) => {
    switch (sort.key) {
      case 'title':
        return sign * a.title.localeCompare(b.title)
      case 'status': {
        const diff = (columnIndex.get(a.columnId) ?? 0) - (columnIndex.get(b.columnId) ?? 0)
        return sign * diff || a.order - b.order
      }
      case 'priority':
        return sign * (PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]) || a.title.localeCompare(b.title)
      case 'assignee': {
        const left = a.assigneeId ? (assigneeNameOf?.(a.assigneeId) ?? a.assigneeId) : '\uffff'
        const right = b.assigneeId ? (assigneeNameOf?.(b.assigneeId) ?? b.assigneeId) : '\uffff'
        return sign * left.localeCompare(right) || a.title.localeCompare(b.title)
      }
      case 'tags': {
        const left = a.tags[0] ?? '\uffff'
        const right = b.tags[0] ?? '\uffff'
        return sign * left.localeCompare(right) || a.title.localeCompare(b.title)
      }
      case 'due': {
        if (!a.dueDate && !b.dueDate) return a.title.localeCompare(b.title)
        if (!a.dueDate) return 1
        if (!b.dueDate) return -1
        return sign * a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title)
      }
      default:
        return 0
    }
  })
}
