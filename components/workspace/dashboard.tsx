'use client'

import { useMemo, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { FileJson, FileText, MoreHorizontal, Pencil, Plus, Timer, Trash2, UserPlus } from 'lucide-react'
import { resolveAccent } from '@/lib/workspace/accents'
import { formatDuration, formatRelative } from '@/lib/workspace/dates'
import { WorkspaceError } from '@/lib/workspace/errors'
import { saveExportFile } from '@/lib/workspace/export'
import { BOARD_ACCESS_LABEL } from '@/lib/workspace/permissions'
import { getRepository } from '@/lib/workspace/repository-instance'
import type { BoardSummary } from '@/lib/workspace/types'
import { BoardTitleDialog } from './board-dialogs'
import { ShareModal } from './share-modal'
import { Button, IconButton } from './ui/button'
import { EmptyState } from './ui/bits'
import { ConfirmDialog } from './ui/dialog'
import { Menu } from './ui/floating'
import { useWorkspace } from './workspace-provider'

type ExportFormat = 'json' | 'markdown'

function accessLabelFor(board: BoardSummary, sessionId: string | undefined): string {
  if (board.access) return BOARD_ACCESS_LABEL[board.access]
  if (board.ownerId === sessionId) return BOARD_ACCESS_LABEL.owner
  const share = board.shares.find((item) => item.userId === sessionId)
  if (share) return share.role === 'editor' ? BOARD_ACCESS_LABEL.editor : BOARD_ACCESS_LABEL.viewer
  return 'Board member'
}

interface BoardTileProps {
  board: BoardSummary
  /** Quiet mono board code derived from the board's creation order (BRD-01, BRD-02…). */
  code: string
  accessLabel: string
  canManage: boolean
  onOpen: () => void
  onRename: () => void
  onShare: () => void
  onDelete: () => void
  onExport: (format: ExportFormat) => void
}

function BoardTile({ board, code, accessLabel, canManage, onOpen, onRename, onShare, onDelete, onExport }: BoardTileProps) {
  const percent = board.totalCount > 0 ? Math.round((board.doneCount / board.totalCount) * 100) : 0
  const accent = resolveAccent(board.accent)
  const focusSeconds = board.focusSeconds ?? 0

  function handlePointerMove(event: ReactPointerEvent<HTMLLIElement>) {
    if (event.pointerType !== 'mouse') return
    const rect = event.currentTarget.getBoundingClientRect()
    event.currentTarget.style.setProperty('--spot-x', `${event.clientX - rect.left}px`)
    event.currentTarget.style.setProperty('--spot-y', `${event.clientY - rect.top}px`)
  }

  const entries = [
    ...(canManage
      ? [
          { id: 'rename', label: 'Rename', icon: Pencil, onSelect: onRename },
          { id: 'share', label: 'Share', icon: UserPlus, onSelect: onShare },
          { type: 'separator' as const, id: 'sep-1' },
        ]
      : []),
    { id: 'export-md', label: 'Export Markdown', icon: FileText, onSelect: () => onExport('markdown') },
    { id: 'export-json', label: 'Export JSON', icon: FileJson, onSelect: () => onExport('json') },
    ...(canManage
      ? [
          { type: 'separator' as const, id: 'sep-2' },
          { id: 'delete', label: 'Delete board', icon: Trash2, danger: true, onSelect: onDelete },
        ]
      : []),
  ]

  return (
    <li
      data-accent={accent}
      onPointerMove={handlePointerMove}
      className="card-specular group relative overflow-hidden rounded-card border border-line bg-surface transition-[border-color,transform] duration-[140ms] hover:-translate-y-px hover:border-line-strong"
    >
      <span
        aria-hidden="true"
        className="tile-spotlight pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-200 group-hover:opacity-100"
      />
      <button
        type="button"
        onClick={onOpen}
        className="relative z-[1] flex h-full w-full flex-col gap-3 px-4 pb-4 pt-3.5 text-left sm:px-5 sm:pb-5 sm:pt-4"
      >
        <span className="flex min-w-0 items-start gap-2 pr-8">
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex items-center gap-1.5 font-mono text-meta tabular-nums text-muted">
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-accent" />
              {code}
            </span>
            <span className="block min-w-0 text-title font-medium leading-6 text-ink text-balance">{board.title}</span>
          </span>
        </span>
        <span className="flex flex-col gap-1.5">
          <span className="flex items-center gap-2">
            <span className="inline-flex h-5 items-center rounded-full border border-line px-2 text-meta font-medium text-muted">
              {accessLabel}
            </span>
            <span className="font-mono text-meta font-medium tabular-nums text-ink">{percent}% done</span>
          </span>
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-meta tabular-nums text-muted">
            <span>{board.openCount} open</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1" title="Total focus time logged on this board">
              <Timer className="size-3" aria-hidden="true" />
              {formatDuration(focusSeconds)}
            </span>
            <span aria-hidden="true">·</span>
            <span>Updated {formatRelative(board.updatedAt)}</span>
          </span>
        </span>
      </button>

      <div className="absolute right-2 top-2 opacity-100 transition-opacity duration-[120ms] md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
        <Menu
          align="end"
          label={`Actions for ${board.title}`}
          minWidth={196}
          renderTrigger={(props) => (
            <IconButton {...props} label={`Actions for ${board.title}`}>
              <MoreHorizontal className="size-4" aria-hidden="true" />
            </IconButton>
          )}
          entries={entries}
        />
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-raised" aria-hidden="true">
        <div
          className="h-full bg-accent transition-[width] duration-300 ease-[cubic-bezier(0.2,0,0,1)]"
          style={{ width: `${percent}%` }}
        />
      </div>
    </li>
  )
}

export function Dashboard() {
  const {
    boards,
    navigate,
    session,
    permissions,
    createBoard,
    renameBoard,
    deleteBoard,
    pushToast,
  } = useWorkspace()
  const [newOpen, setNewOpen] = useState(false)
  const [renameId, setRenameId] = useState<string | null>(null)
  const [shareId, setShareId] = useState<string | null>(null)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  const renameTarget = renameId ? boards.find((item) => item.id === renameId) ?? null : null
  const shareTarget = shareId ? boards.find((item) => item.id === shareId) ?? null : null
  const deleteTarget = deleteId ? boards.find((item) => item.id === deleteId) ?? null : null

  async function handleExport(boardId: string, format: ExportFormat) {
    try {
      const exported = await getRepository().exportBoard(boardId, format)
      saveExportFile(exported.filename, exported.content, exported.format)
      pushToast({ message: `Exported ${exported.filename}` })
    } catch (error) {
      pushToast({
        message: error instanceof WorkspaceError ? error.message : 'That board could not be exported.',
        tone: 'danger',
      })
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return
    setDeleting(true)
    await deleteBoard(deleteTarget.id)
    setDeleting(false)
    setDeleteId(null)
  }

  const totalOpen = boards.reduce((sum, item) => sum + item.openCount, 0)

  // Codes follow creation order so a board keeps its code as activity reorders the list.
  const boardCodes = useMemo(() => {
    const ordered = [...boards].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    return new Map(ordered.map((board, index) => [board.id, `BRD-${String(index + 1).padStart(2, '0')}`]))
  }, [boards])

  return (
    <main className="scroll-thin h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-[1080px] px-4 pb-24 pt-7 sm:px-6 sm:pt-10">
        <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
          <div className="flex flex-col gap-1">
            <h1 className="text-display font-semibold tracking-[-0.015em] text-ink">Boards</h1>
            <p className="font-mono text-meta tabular-nums text-muted">
              {boards.length} {boards.length === 1 ? 'board' : 'boards'} · {totalOpen} open
            </p>
          </div>
          {permissions.canCreateBoard ? (
            <Button variant="primary" onClick={() => setNewOpen(true)}>
              <Plus className="size-4" aria-hidden="true" />
              New board
            </Button>
          ) : null}
        </header>

        {boards.length === 0 ? (
          <EmptyState
            className="py-16"
            message="No boards yet."
            action={
              permissions.canCreateBoard ? (
                <Button variant="outline" size="sm" onClick={() => setNewOpen(true)}>
                  New board
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ul className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {boards.map((item) => (
              <BoardTile
                key={item.id}
                board={item}
                code={boardCodes.get(item.id) ?? 'BRD-00'}
                accessLabel={accessLabelFor(item, session?.id)}
                canManage={item.access === 'owner'}
                onOpen={() => navigate({ name: 'board', boardId: item.id })}
                onRename={() => setRenameId(item.id)}
                onShare={() => setShareId(item.id)}
                onDelete={() => setDeleteId(item.id)}
                onExport={(format) => void handleExport(item.id, format)}
              />
            ))}
          </ul>
        )}
      </div>

      <BoardTitleDialog
        open={newOpen}
        mode="create"
        onClose={() => setNewOpen(false)}
        onSubmit={async (title, accent) => {
          const id = await createBoard(title, accent)
          navigate({ name: 'board', boardId: id })
        }}
      />

      <BoardTitleDialog
        open={renameTarget !== null}
        mode="rename"
        initialTitle={renameTarget?.title ?? ''}
        initialAccent={renameTarget?.accent}
        onClose={() => setRenameId(null)}
        onSubmit={async (title, accent) => {
          if (renameTarget) await renameBoard(renameTarget.id, title, accent)
        }}
      />

      <ShareModal
        board={shareTarget ? { id: shareTarget.id, title: shareTarget.title, ownerId: shareTarget.ownerId, shares: shareTarget.shares } : null}
        onClose={() => setShareId(null)}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteId(null)}
        onConfirm={confirmDelete}
        title="Delete board?"
        description={
          deleteTarget
            ? `“${deleteTarget.title}” and its ${deleteTarget.totalCount} ${deleteTarget.totalCount === 1 ? 'task' : 'tasks'} will be permanently removed.`
            : ''
        }
        confirmLabel="Delete board"
        busy={deleting}
      />
    </main>
  )
}
