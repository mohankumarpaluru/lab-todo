import { columnTasks } from './board-ops'
import { formatDateTime, parseISODate, toISODate } from './dates'
import { PRIORITY_LABEL, type BoardWithTasks, type User } from './types'

function nameLookup(users: User[]) {
  const byId = new Map(users.map((user) => [user.id, user]))
  return (id: string) => {
    const user = byId.get(id)
    return user ? `${user.displayName} (@${user.username})` : 'Unknown user'
  }
}

export function boardToJson(board: BoardWithTasks, users: User[]): string {
  const nameOf = nameLookup(users)
  const payload = {
    format: 'lab-todo.board.v1',
    exportedAt: new Date().toISOString(),
    board: {
      id: board.id,
      title: board.title,
      ...(board.ownerId ? { owner: nameOf(board.ownerId) } : null),
      mode: board.mode === 'team' ? 'team' : 'individual',
      createdAt: board.createdAt,
      updatedAt: board.updatedAt,
      ...(board.updatedBy ? { updatedBy: nameOf(board.updatedBy) } : null),
      sharedWith: board.shares.map((share) => ({ user: nameOf(share.userId), role: share.role })),
    },
    columns: board.columns.map((column) => ({
      id: column.id,
      title: column.title,
      isDone: column.isDone,
      tasks: columnTasks(board.tasks, column.id).map((task) => ({
        id: task.id,
        title: task.title,
        description: task.description,
        priority: task.priority,
        tags: task.tags,
        dueDate: task.dueDate,
        completed: task.completed,
        ...(board.mode === 'team' || task.assigneeId
          ? { assignee: task.assigneeId ? nameOf(task.assigneeId) : null }
          : null),
        createdAt: task.createdAt,
        ...(task.createdBy ? { createdBy: nameOf(task.createdBy) } : null),
        updatedAt: task.updatedAt,
        ...(task.updatedBy ? { updatedBy: nameOf(task.updatedBy) } : null),
      })),
    })),
  }
  return JSON.stringify(payload, null, 2)
}

function quoteBlock(text: string, indent: string): string[] {
  return text
    .trim()
    .split('\n')
    .map((line) => `${indent}> ${line}`.trimEnd())
}

export function boardToMarkdown(board: BoardWithTasks, users: User[]): string {
  const nameOf = nameLookup(users)
  const shortName = (id: string) => users.find((user) => user.id === id)?.displayName ?? 'Unknown user'
  const lines: string[] = []

  lines.push(`# ${board.title}`, '')
  const headerMeta = [
    ...(board.ownerId ? [`Owner: ${shortName(board.ownerId)}`] : []),
    `Last updated ${formatDateTime(board.updatedAt)}`,
    `${board.tasks.length} tasks`,
  ]
  lines.push(headerMeta.join(' · '), '')

  if (board.shares.length > 0) {
    lines.push(`Shared with: ${board.shares.map((share) => `${shortName(share.userId)} (${share.role})`).join(', ')}`, '')
  }

  for (const column of board.columns) {
    const tasks = columnTasks(board.tasks, column.id)
    lines.push(`## ${column.title} (${tasks.length})`, '')
    if (tasks.length === 0) {
      lines.push('_No tasks._', '')
      continue
    }
    for (const task of tasks) {
      lines.push(`- [${task.completed ? 'x' : ' '}] ${task.title}`)
      lines.push(`  - Priority: ${PRIORITY_LABEL[task.priority]}`)
      if (task.dueDate) {
        const due = parseISODate(task.dueDate)
        const text = due.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
        const overdue = !task.completed && toISODate(due) < toISODate(new Date())
        lines.push(`  - Due: ${text}${overdue ? ' (overdue)' : ''}`)
      }
      if (task.tags.length > 0) lines.push(`  - Tags: ${task.tags.join(', ')}`)
      if (board.mode === 'team' || task.assigneeId) {
        lines.push(`  - Assignee: ${task.assigneeId ? shortName(task.assigneeId) : 'Unassigned'}`)
      }
      if (task.description.trim()) {
        lines.push('', ...quoteBlock(task.description, '  '))
      }
      lines.push('')
    }
  }

  lines.push(
    '---',
    board.updatedBy
      ? `Exported from lab / todo on ${formatDateTime(new Date().toISOString())} by ${nameOf(board.updatedBy)}`
      : `Exported from lab / todo on ${formatDateTime(new Date().toISOString())}`,
    '',
  )
  return lines.join('\n')
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'board'
  )
}

export function boardExportFilename(
  board: Pick<BoardWithTasks, 'title'>,
  format: 'json' | 'markdown',
  now: Date = new Date(),
): string {
  return `${slugify(board.title)}-${toISODate(now)}.${format === 'json' ? 'json' : 'md'}`
}

export function saveExportFile(filename: string, content: string, format: 'json' | 'markdown'): void {
  const blob = new Blob([content], { type: format === 'json' ? 'application/json' : 'text/markdown' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

export function downloadBoardExport(board: BoardWithTasks, users: User[], format: 'json' | 'markdown'): string {
  const content = format === 'json' ? boardToJson(board, users) : boardToMarkdown(board, users)
  const filename = boardExportFilename(board, format)
  saveExportFile(filename, content, format)
  return filename
}
