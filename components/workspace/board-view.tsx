'use client'

import { useEffect, useRef, useState } from 'react'
import { Columns3, Download, FileJson, FileText, List, MoreHorizontal, Pencil, Plus, Trash2, UserPlus, Users } from 'lucide-react'
import { WorkspaceError } from '@/lib/workspace/errors'
import { saveExportFile } from '@/lib/workspace/export'
import { filterTasks, isFilterActive } from '@/lib/workspace/filters'
import { isTeamMode, resolveRosterMembers } from '@/lib/workspace/members'
import { getRepository } from '@/lib/workspace/repository-instance'
import { BoardTitleDialog } from './board-dialogs'
import { CreateTaskDialog } from './create-task-dialog'
import { FilterChips } from './filters'
import { KanbanBoard } from './kanban-board'
import { ListView } from './list-view'
import { ShareModal } from './share-modal'
import { TaskPanel } from './task-panel'
import { Button, IconButton } from './ui/button'
import { EmptyState } from './ui/bits'
import { ConfirmDialog } from './ui/dialog'
import { Menu } from './ui/floating'
import { Segmented } from './ui/segmented'
import { useWorkspace } from './workspace-provider'

export function BoardView() {
  const {
    board,
    boardLoading,
    status,
    session,
    users,
    permissions,
    viewMode,
    setViewMode,
    filters,
    clearFilters,
    renameBoard,
    deleteBoard,
    pushToast,
    quickAdd,
  } = useWorkspace()

  const [shareOpen, setShareOpen] = useState(false)
  const [renameOpen, setRenameOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [milestoneKey, setMilestoneKey] = useState(0)
  const prevDoneRef = useRef<{ boardId: string; percent: number } | null>(null)
  const lastQuickAddTick = useRef(quickAdd.tick)
  const boardId = board?.id ?? null

  const totalCount = board?.tasks.length ?? 0
  const doneCount = board ? board.tasks.filter((task) => task.completed).length : 0
  const donePercent = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0

  useEffect(() => {
    if (!board || totalCount === 0) {
      prevDoneRef.current = null
      return
    }
    const prev = prevDoneRef.current
    if (prev && prev.boardId === board.id && prev.percent < 100 && donePercent === 100) {
      setMilestoneKey((k) => k + 1)
    }
    prevDoneRef.current = { boardId: board.id, percent: donePercent }
  }, [board, totalCount, donePercent])

  useEffect(() => {
    setShareOpen(false)
    setRenameOpen(false)
    setDeleteOpen(false)
    setCreateOpen(false)
  }, [boardId])

  // In Kanban view the board handles "N" with its inline quick-add input; in List view we open this dialog.
  useEffect(() => {
    if (quickAdd.tick === lastQuickAddTick.current) return
    lastQuickAddTick.current = quickAdd.tick
    if (viewMode === 'list' && permissions.canEditTasks) setCreateOpen(true)
  }, [quickAdd, viewMode, permissions.canEditTasks])

  if (!board) {
    return (
      <div className="flex h-full items-center justify-center">
        {boardLoading ? <p className="font-mono text-meta text-muted">Loading board…</p> : null}
      </div>
    )
  }

  const canEdit = permissions.canEditTasks
  const canManageColumns = permissions.canManageColumns
  const canManage = permissions.canManageBoard
  const team = isTeamMode(board)
  const roster = resolveRosterMembers(board, [])
  // Single non-admin on a hidden-admin Individual board sees roster.length === 1 (themselves).
  const isShared = roster.length > 1
  const showAdminsHidden = session?.role === 'admin' && Boolean(board.hideAdminsFromMembers)
  const liveAdminAssignedCount = (() => {
    if (!canManage) return 0
    const adminIds = new Set(users.filter((user) => user.role === 'admin').map((user) => user.id))
    let count = 0
    for (const task of board.tasks) {
      if (task.assigneeId && adminIds.has(task.assigneeId)) count += 1
    }
    return count
  })()
  const hasAnyTasks = board.tasks.length > 0
  const filtersActive = isFilterActive(filters)
  const visibleTasks = filterTasks(board.tasks, filters)
  const openCount = board.tasks.length - doneCount
  const showEmpty = !hasAnyTasks || (filtersActive && visibleTasks.length === 0)

  async function handleExport(format: 'json' | 'markdown') {
    if (!board) return
    try {
      const exported = await getRepository().exportBoard(board.id, format)
      saveExportFile(exported.filename, exported.content, exported.format)
      pushToast({ message: `Exported ${exported.filename}` })
    } catch (error) {
      pushToast({
        message: error instanceof WorkspaceError ? error.message : 'That board could not be exported.',
        tone: 'danger',
      })
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <div className="relative shrink-0 border-b border-line bg-canvas/70 px-4 pb-3 pt-4 backdrop-blur-sm sm:px-6 sm:pt-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-dim">
              {canEdit ? (canManage ? 'Board · Owner' : 'Board · Editor') : 'Board · Read-Only'}
              {team ? ' · Team' : ''}
              {showAdminsHidden ? ' · Admins hidden' : ''}
            </span>
            <h1 className="text-balance text-display font-semibold leading-[1.2] tracking-[-0.02em] text-ink">
              {board.title}
            </h1>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <p className="font-mono text-[11px] tabular-nums text-muted">
                {openCount} open <span aria-hidden="true">·</span> {doneCount} done <span aria-hidden="true">·</span>{' '}
                {donePercent}%
              </p>
              {isShared ? (
                <button
                  type="button"
                  data-board-members-btn="true"
                  onClick={() => setShareOpen(true)}
                  aria-label={`View board members (${roster.length})`}
                  className="lab-press inline-flex h-6 items-center gap-1.5 rounded-full border border-line bg-surface px-2 font-mono text-[10px] font-medium text-muted transition-colors hover:border-line-strong hover:text-ink"
                >
                  {team ? (
                    <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                      {roster.slice(0, 3).map((member) => {
                        const letter = (member.displayName.trim()[0] ?? '?').toUpperCase()
                        return (
                          <span
                            key={member.id}
                            className="inline-flex size-[18px] items-center justify-center rounded-full border border-line bg-raised font-mono text-[9px] font-medium text-ink"
                          >
                            {letter}
                          </span>
                        )
                      })}
                    </span>
                  ) : (
                    <Users className="size-3 text-dim" aria-hidden="true" />
                  )}
                  <span className="tabular-nums">
                    {team ? `${roster.length}` : `Members · ${roster.length}`}
                  </span>
                </button>
              ) : null}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1.5">
            {canEdit ? (
              <Button variant="primary" size="sm" aria-label="New task" onClick={() => setCreateOpen(true)}>
                <Plus className="size-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">New task</span>
              </Button>
            ) : null}

            {canManage ? (
              <>
                <Button variant="ghost" size="sm" className="hidden sm:inline-flex" onClick={() => setShareOpen(true)}>
                  <UserPlus className="size-4" aria-hidden="true" />
                  Share
                </Button>
                <IconButton label="Share board" className="sm:hidden" onClick={() => setShareOpen(true)}>
                  <UserPlus className="size-4" aria-hidden="true" />
                </IconButton>
              </>
            ) : null}

            <Menu
              align="end"
              label="Export board"
              minWidth={190}
              renderTrigger={(props) => (
                <button
                  {...props}
                  aria-label="Export board"
                  className="inline-flex h-8 items-center gap-1.5 rounded-card px-2 text-ui font-medium text-muted transition-colors duration-[120ms] hover:bg-raised hover:text-ink sm:px-2.5"
                >
                  <Download className="size-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Export</span>
                </button>
              )}
              entries={[
                { id: 'export-md', label: 'Download Markdown', icon: FileText, onSelect: () => handleExport('markdown') },
                { id: 'export-json', label: 'Download JSON', icon: FileJson, onSelect: () => handleExport('json') },
              ]}
            />

            {canManage ? (
              <Menu
                align="end"
                label="Board actions"
                minWidth={184}
                renderTrigger={(props) => (
                  <IconButton {...props} label="Board actions">
                    <MoreHorizontal className="size-4" aria-hidden="true" />
                  </IconButton>
                )}
                entries={[
                  { id: 'rename', label: 'Board settings', icon: Pencil, onSelect: () => setRenameOpen(true) },
                  { type: 'separator', id: 'board-sep' },
                  { id: 'delete', label: 'Delete board', icon: Trash2, danger: true, onSelect: () => setDeleteOpen(true) },
                ]}
              />
            ) : null}
          </div>
        </div>

        <div className="mt-3 md:hidden">
          <Segmented
            size="sm"
            ariaLabel="Board view"
            value={viewMode}
            onChange={setViewMode}
            options={[
              { value: 'kanban', label: 'Kanban', icon: Columns3 },
              { value: 'list', label: 'List', icon: List },
            ]}
          />
        </div>

        <FilterChips className="mt-3" />

        <span
          key={milestoneKey}
          aria-hidden="true"
          className={
            milestoneKey > 0 && donePercent === 100
              ? 'animate-milestone-pulse pointer-events-none absolute -bottom-px left-0 h-[2px] w-full origin-left bg-accent transition-transform duration-500 ease-[cubic-bezier(0.2,0,0,1)]'
              : 'pointer-events-none absolute -bottom-px left-0 h-[2px] w-full origin-left bg-accent transition-transform duration-500 ease-[cubic-bezier(0.2,0,0,1)]'
          }
          style={{ transform: `scaleX(${donePercent / 100})` }}
        />
      </div>

      {board.sizeWarning ? (
        <div
          role="status"
          className="shrink-0 border-b border-danger/30 bg-danger-soft px-4 py-1.5 font-mono text-[11px] leading-relaxed text-danger sm:px-6"
        >
          {status?.storage === 'r2'
            ? `SIZE WARNING · ${Math.round(board.sizeWarning.sizeBytes / 1024)} KB — nearing the 1 MB portable board limit for GitHub backup compatibility. Consider archiving finished tasks.`
            : `SIZE WARNING · ${Math.round(board.sizeWarning.sizeBytes / 1024)} KB — nearing GitHub’s 1 MB Contents API limit. Consider archiving finished tasks.`}
        </div>
      ) : null}

      {showEmpty ? (
        <div className="flex min-h-0 flex-1 items-center justify-center">
          {!hasAnyTasks ? (
            <EmptyState
              message="This board has no tasks yet."
              action={
                canEdit ? (
                  <Button variant="outline" size="sm" onClick={() => setCreateOpen(true)}>
                    <Plus className="size-3.5" aria-hidden="true" />
                    Add a task
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <EmptyState
              message="No tasks match these filters."
              action={
                <Button variant="ghost" size="sm" onClick={clearFilters}>
                  Clear filters
                </Button>
              }
            />
          )}
        </div>
      ) : viewMode === 'kanban' ? (
        <KanbanBoard board={board} canEdit={canEdit} canManageColumns={canManageColumns} />
      ) : (
        <ListView board={board} canEdit={canEdit} onAddTask={() => setCreateOpen(true)} />
      )}

      <ShareModal
        board={
          shareOpen
            ? {
                id: board.id,
                title: board.title,
                ownerId: board.ownerId,
                shares: board.shares,
                mode: board.mode,
                hideAdminsFromMembers: board.hideAdminsFromMembers,
                members: board.members,
                tasks: board.tasks,
                adminAssignedTaskCount: liveAdminAssignedCount,
              }
            : null
        }
        readOnly={!canManage}
        onClose={() => setShareOpen(false)}
      />

      <BoardTitleDialog
        open={renameOpen && canManage}
        mode="rename"
        initialTitle={board.title}
        initialAccent={board.accent}
        initialBoardMode={board.mode ?? 'individual'}
        initialHideAdminsFromMembers={Boolean(board.hideAdminsFromMembers)}
        adminAssignedTaskCount={liveAdminAssignedCount}
        onClose={() => setRenameOpen(false)}
        onSubmit={async (title, accent, boardMode, hideAdminsFromMembers) => {
          await renameBoard(board.id, title, accent, boardMode, hideAdminsFromMembers)
        }}
      />

      <ConfirmDialog
        open={deleteOpen && canManage}
        onClose={() => setDeleteOpen(false)}
        onConfirm={async () => {
          setDeleting(true)
          await deleteBoard(board.id)
          setDeleting(false)
          setDeleteOpen(false)
        }}
        title="Delete board?"
        description={`“${board.title}” and its ${board.tasks.length} ${board.tasks.length === 1 ? 'task' : 'tasks'} will be permanently removed.`}
        confirmLabel="Delete board"
        busy={deleting}
      />

      <CreateTaskDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        defaultBoardId={board.id}
        lockBoard
      />

      <TaskPanel />
    </div>
  )
}
