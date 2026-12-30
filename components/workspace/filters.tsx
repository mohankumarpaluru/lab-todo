'use client'

import { Check, ListFilter, X } from 'lucide-react'
import {
  boardTags,
  completionFilterLabel,
  countActiveFilters,
  dueFilterLabel,
  type FilterState,
} from '@/lib/workspace/filters'
import { isTeamMode, resolveRosterMembers, UNASSIGNED_FILTER_ID } from '@/lib/workspace/members'
import { PRIORITIES, PRIORITY_LABEL, type Priority } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'
import { Popover } from './ui/floating'
import { useWorkspace } from './workspace-provider'

function toggleValue<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value]
}

function TogglePill({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-meta font-medium transition-colors duration-[120ms]',
        active
          ? 'border-accent bg-accent-soft text-ink'
          : 'border-line bg-surface text-muted hover:border-line-strong hover:text-ink',
      )}
    >
      {active ? <Check className="size-3" aria-hidden="true" /> : null}
      {children}
    </button>
  )
}

function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={title} className="flex flex-col gap-1.5">
      <h3 className="text-meta font-medium text-muted">{title}</h3>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  )
}

function FilterPanel() {
  const { board, users, session, filters, setFilters, clearFilters } = useWorkspace()
  if (!board) return null
  const tags = boardTags(board.tasks)
  const team = isTeamMode(board)
  const roster = team ? resolveRosterMembers(board, users) : []
  const active = countActiveFilters(filters)

  const dueOptions: Array<{ value: FilterState['due']; label: string }> = [
    { value: 'overdue', label: 'Overdue' },
    { value: 'week', label: 'Next 7 days' },
    { value: 'none', label: 'No due date' },
  ]
  const completionOptions: Array<{ value: FilterState['completion']; label: string }> = [
    { value: 'open', label: 'Incomplete' },
    { value: 'done', label: 'Completed' },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <span className="text-ui font-medium text-ink">Filters</span>
        <button
          type="button"
          onClick={clearFilters}
          disabled={active === 0}
          className="rounded-[4px] text-meta text-muted transition-colors duration-[120ms] hover:text-ink disabled:pointer-events-none disabled:opacity-40"
        >
          Clear all
        </button>
      </div>

      <FilterGroup title="Status">
        {board.columns.map((column) => (
          <TogglePill
            key={column.id}
            active={filters.columnIds.includes(column.id)}
            onClick={() => setFilters((previous) => ({ ...previous, columnIds: toggleValue(previous.columnIds, column.id) }))}
          >
            {column.title}
          </TogglePill>
        ))}
      </FilterGroup>

      <FilterGroup title="Priority">
        {PRIORITIES.map((priority) => (
          <TogglePill
            key={priority}
            active={filters.priorities.includes(priority)}
            onClick={() =>
              setFilters((previous) => ({ ...previous, priorities: toggleValue(previous.priorities, priority as Priority) }))
            }
          >
            {PRIORITY_LABEL[priority]}
          </TogglePill>
        ))}
      </FilterGroup>

      <FilterGroup title="Due date">
        {dueOptions.map((option) => (
          <TogglePill
            key={option.value}
            active={filters.due === option.value}
            onClick={() =>
              setFilters((previous) => ({ ...previous, due: previous.due === option.value ? 'any' : option.value }))
            }
          >
            {option.label}
          </TogglePill>
        ))}
      </FilterGroup>

      <FilterGroup title="Completion">
        {completionOptions.map((option) => (
          <TogglePill
            key={option.value}
            active={filters.completion === option.value}
            onClick={() =>
              setFilters((previous) => ({
                ...previous,
                completion: previous.completion === option.value ? 'all' : option.value,
              }))
            }
          >
            {option.label}
          </TogglePill>
        ))}
      </FilterGroup>

      {team ? (
        <FilterGroup title="Assignee">
          {session && !roster.some((member) => member.id === session.id && member.hidden) ? (
            <TogglePill
              active={filters.assigneeIds.includes(session.id)}
              onClick={() =>
                setFilters((previous) => ({
                  ...previous,
                  assigneeIds: toggleValue(previous.assigneeIds, session.id),
                }))
              }
            >
              Assigned to me
            </TogglePill>
          ) : null}
          <TogglePill
            active={filters.assigneeIds.includes(UNASSIGNED_FILTER_ID)}
            onClick={() =>
              setFilters((previous) => ({
                ...previous,
                assigneeIds: toggleValue(previous.assigneeIds, UNASSIGNED_FILTER_ID),
              }))
            }
          >
            Unassigned
          </TogglePill>
          {roster
            .filter((member) => member.id !== session?.id && member.assignable && !member.hidden)
            .map((member) => (
              <TogglePill
                key={member.id}
                active={filters.assigneeIds.includes(member.id)}
                onClick={() =>
                  setFilters((previous) => ({
                    ...previous,
                    assigneeIds: toggleValue(previous.assigneeIds, member.id),
                  }))
                }
              >
                {member.displayName}
              </TogglePill>
            ))}
        </FilterGroup>
      ) : null}

      {tags.length > 0 ? (
        <FilterGroup title="Tags">
          {tags.map((tag) => (
            <TogglePill
              key={tag}
              active={filters.tags.includes(tag)}
              onClick={() => setFilters((previous) => ({ ...previous, tags: toggleValue(previous.tags, tag) }))}
            >
              #{tag}
            </TogglePill>
          ))}
        </FilterGroup>
      ) : null}
    </div>
  )
}

export function FilterButton() {
  const { filters } = useWorkspace()
  const active = countActiveFilters(filters)

  return (
    <Popover
      label="Filters"
      align="end"
      minWidth={300}
      className="p-3.5"
      renderTrigger={(props) => (
        <button
          {...props}
          aria-label={active > 0 ? `Filters, ${active} active` : 'Filters'}
          title="Filters"
          className={cn(
            'relative inline-flex size-8 shrink-0 items-center justify-center rounded-card transition-colors duration-[120ms] hover:bg-raised hover:text-ink',
            active > 0 ? 'text-ink' : 'text-muted',
          )}
        >
          <ListFilter className="size-4" aria-hidden="true" />
          {active > 0 ? (
            <span className="absolute right-0 top-0 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 font-mono text-meta tabular-nums leading-none text-on-accent">
              {active}
            </span>
          ) : null}
        </button>
      )}
    >
      <FilterPanel />
    </Popover>
  )
}

export function FilterChips({ className }: { className?: string }) {
  const { board, users, session, filters, setFilters, clearFilters } = useWorkspace()
  if (!board) return null

  const chips: Array<{ key: string; group: string; value: string; remove: () => void }> = []
  const roster = isTeamMode(board) ? resolveRosterMembers(board, users) : []

  for (const columnId of filters.columnIds) {
    const column = board.columns.find((candidate) => candidate.id === columnId)
    chips.push({
      key: `status-${columnId}`,
      group: 'Status',
      value: column?.title ?? 'Unknown column',
      remove: () => setFilters((previous) => ({ ...previous, columnIds: previous.columnIds.filter((id) => id !== columnId) })),
    })
  }
  for (const priority of filters.priorities) {
    chips.push({
      key: `priority-${priority}`,
      group: 'Priority',
      value: PRIORITY_LABEL[priority],
      remove: () => setFilters((previous) => ({ ...previous, priorities: previous.priorities.filter((item) => item !== priority) })),
    })
  }
  for (const tag of filters.tags) {
    chips.push({
      key: `tag-${tag}`,
      group: 'Tag',
      value: `#${tag}`,
      remove: () => setFilters((previous) => ({ ...previous, tags: previous.tags.filter((item) => item !== tag) })),
    })
  }
  for (const assigneeId of filters.assigneeIds) {
    const label =
      assigneeId === UNASSIGNED_FILTER_ID
        ? 'Unassigned'
        : assigneeId === session?.id
          ? 'Me'
          : roster.find((member) => member.id === assigneeId)?.displayName ?? 'Member'
    chips.push({
      key: `assignee-${assigneeId}`,
      group: 'Assignee',
      value: label,
      remove: () =>
        setFilters((previous) => ({
          ...previous,
          assigneeIds: previous.assigneeIds.filter((item) => item !== assigneeId),
        })),
    })
  }
  if (filters.due !== 'any') {
    chips.push({
      key: 'due',
      group: 'Due',
      value: dueFilterLabel(filters.due),
      remove: () => setFilters((previous) => ({ ...previous, due: 'any' })),
    })
  }
  if (filters.completion !== 'all') {
    chips.push({
      key: 'completion',
      group: 'Completion',
      value: completionFilterLabel(filters.completion),
      remove: () => setFilters((previous) => ({ ...previous, completion: 'all' })),
    })
  }

  if (chips.length === 0) return null

  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {chips.map((chip) => (
        <span
          key={chip.key}
          className="inline-flex h-6 items-center gap-1 rounded-full border border-line bg-surface pl-2 pr-1 text-meta"
        >
          <span className="text-muted">{chip.group}</span>
          <span className="font-medium text-ink">{chip.value}</span>
          <button
            type="button"
            aria-label={`Remove filter ${chip.group}: ${chip.value}`}
            onClick={chip.remove}
            className="inline-flex size-4 items-center justify-center rounded-full text-muted transition-colors duration-[120ms] hover:bg-raised hover:text-ink"
          >
            <X className="size-3" aria-hidden="true" />
          </button>
        </span>
      ))}
      <button
        type="button"
        onClick={clearFilters}
        className="h-6 rounded-full px-1.5 text-meta text-muted transition-colors duration-[120ms] hover:text-ink"
      >
        Clear all
      </button>
    </div>
  )
}
