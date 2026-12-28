import type { Column, Task } from './types'

/**
 * 2D Kanban keyboard cursor navigation (J/K/H/L).
 * Steps down/up within the current column and jumps horizontally across
 * non-empty columns while preserving the closest row index.
 */
export function getKanbanNeighborTaskId(
  columns: Column[],
  visibleTasks: Task[],
  currentTaskId: string | null,
  direction: 'next' | 'prev' | 'left' | 'right',
): string | null {
  const colLists = columns.map((col) =>
    visibleTasks.filter((task) => task.columnId === col.id).sort((a, b) => a.order - b.order),
  )
  const nonEmpty = colLists.filter((list) => list.length > 0)
  if (nonEmpty.length === 0) return null

  if (!currentTaskId) return nonEmpty[0][0].id

  let curColIdx = -1
  let curRowIdx = -1
  for (let c = 0; c < colLists.length; c += 1) {
    const r = colLists[c].findIndex((task) => task.id === currentTaskId)
    if (r !== -1) {
      curColIdx = c
      curRowIdx = r
      break
    }
  }

  if (curColIdx === -1) return nonEmpty[0][0].id

  if (direction === 'next') {
    const list = colLists[curColIdx]
    return list[Math.min(list.length - 1, curRowIdx + 1)].id
  }
  if (direction === 'prev') {
    const list = colLists[curColIdx]
    return list[Math.max(0, curRowIdx - 1)].id
  }

  const step = direction === 'right' ? 1 : -1
  let targetCol = curColIdx + step
  while (targetCol >= 0 && targetCol < colLists.length) {
    if (colLists[targetCol].length > 0) {
      const targetRow = Math.min(curRowIdx, colLists[targetCol].length - 1)
      return colLists[targetCol][targetRow].id
    }
    targetCol += step
  }
  return currentTaskId
}

/** 1D List keyboard cursor navigation (J/K). */
export function getListNeighborTaskId(
  orderedTasks: Task[],
  currentTaskId: string | null,
  direction: 'next' | 'prev',
): string | null {
  if (orderedTasks.length === 0) return null
  if (!currentTaskId) return orderedTasks[0].id
  const idx = orderedTasks.findIndex((task) => task.id === currentTaskId)
  if (idx === -1) return orderedTasks[0].id
  const nextIdx = direction === 'next' ? Math.min(orderedTasks.length - 1, idx + 1) : Math.max(0, idx - 1)
  return orderedTasks[nextIdx].id
}
