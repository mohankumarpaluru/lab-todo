'use client'

import { useMemo, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { motion } from 'motion/react'
import { EyeOff, FileJson, FileText, MoreHorizontal, Pencil, Plus, Timer, Trash2, UserPlus, Users } from 'lucide-react'
import { resolveAccent } from '@/lib/workspace/accents'
import { formatDuration, formatRelative } from '@/lib/workspace/dates'
import { WorkspaceError } from '@/lib/workspace/errors'
import { saveExportFile } from '@/lib/workspace/export'
import { isTeamMode, memberCountForBoard } from '@/lib/workspace/members'
import { BOARD_ACCESS_LABEL } from '@/lib/workspace/permissions'
import { getRepository } from '@/lib/workspace/repository-instance'
import type { BoardSummary } from '@/lib/workspace/types'
import { BoardTitleDialog } from './board-dialogs'
import { ShareModal } from './share-modal'
import { Button, IconButton } from './ui/button'
import { EmptyState } from './ui/bits'
import { ConfirmDialog } from './ui/dialog'
import { Menu } from './ui/floating'
import { RollNumber } from './ui/roll-number'
import { useWorkspace } from './workspace-provider'

type ExportFormat = 'json' | 'markdown'

function accessLabelFor(board: BoardSummary, sessionId: string | undefined): string {
  if (board.access) return BOARD_ACCESS_LABEL[board.access]
  if (board.ownerId === sessionId) return BOARD_ACCESS_LABEL.owner
  const share = board.shares.find((item) => item.userId === sessionId)
  if (share) return share.role === 'editor' ? BOARD_ACCESS_LABEL.editor : BOARD_ACCESS_LABEL.viewer
  return 'Member'
}

interface BoardTileProps {
  board: BoardSummary
  code: string
  accessLabel: string
  canManage: boolean
  isAdmin: boolean
  onOpen: () => void
  onRename: () => void
  onShare: () => void
  onDelete: () => void
  onExport: (format: ExportFormat) => void
}

function BoardTile({
  board,
  code,
  accessLabel,
  canManage,
  isAdmin,
  onOpen,
  onRename,
  onShare,
  onDelete,
  onExport,
}: BoardTileProps) {
  const percent = board.totalCount > 0 ? Math.round((board.doneCount / board.totalCount) * 100) : 0
  const accent = resolveAccent(board.accent)
  const focusSeconds = board.focusSeconds ?? 0
  const team = isTeamMode(board)
  const memberCount = memberCountForBoard(board)

  function handlePointerMove(event: ReactPointerEvent<HTMLLIElement>) {
    if (event.pointerType !== 'mouse') return
    const rect = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    const nx = rect.width > 0 ? x / rect.width - 0.5 : 0
    const ny = rect.height > 0 ? y / rect.height - 0.5 : 0
    event.currentTarget.style.setProperty('--spot-x', `${x}px`)
    event.currentTarget.style.setProperty('--spot-y', `${y}px`)
    // Whisper-subtle ±1.2deg machined micro-tilt (suppressed in E-Ink Mono & reduced motion via CSS).
    event.currentTarget.style.setProperty('--tilt-x', `${(-ny * 2.4).toFixed(2)}deg`)
    event.currentTarget.style.setProperty('--tilt-y', `${(nx * 2.4).toFixed(2)}deg`)
    event.currentTarget.style.setProperty('--lift-y', '-1px')
  }

  function handlePointerLeave(event: ReactPointerEvent<HTMLLIElement>) {
    event.currentTarget.style.setProperty('--tilt-x', '0deg')
    event.currentTarget.style.setProperty('--tilt-y', '0deg')
    event.currentTarget.style.setProperty('--lift-y', '0px')
  }

  const entries = [
    ...(canManage
      ? [
          { id: 'rename', label: 'Board settings', icon: Pencil, onSelect: onRename },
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
      onPointerLeave={handlePointerLeave}
      className="lab-surface-card tile-tilt-card group relative flex flex-col justify-between overflow-hidden rounded-[8px] border border-line bg-surface hover:border-muted/50"
    >
      <span
        aria-hidden="true"
        className="tile-spotlight pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-200 group-hover:opacity-100"
      />
      <button
        type="button"
        onClick={onOpen}
        className="relative z-[1] flex h-full w-full flex-col gap-3 px-4 pb-4 pt-3 text-left"
      >
        <span className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.14em] text-dim">
          <span>{code}</span>
          <span className="pr-7 tabular-nums transition-opacity duration-[120ms] md:pr-0 md:group-hover:opacity-0 md:group-focus-within:opacity-0">
            <RollNumber value={percent} suffix="%" />
          </span>
        </span>

        <span className="flex min-w-0 items-center gap-2">
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-accent" />
          <span className="truncate text-[15px] font-semibold leading-snug tracking-tight text-ink">
            {board.title}
          </span>
        </span>

        <span className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2.5">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex h-5 items-center rounded-[5px] border border-line bg-recessed px-1.5 font-mono text-[11px] font-medium text-muted">
              {accessLabel}
            </span>
            {team ? (
              <span
                data-board-mode-badge="team"
                className="inline-flex h-5 items-center rounded-[5px] border border-line bg-surface px-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.06em] text-muted"
              >
                Team
              </span>
            ) : null}
            {isAdmin && board.hideAdminsFromMembers ? (
              <span
                data-board-hidden-admins-badge="true"
                title="Admins hidden from non-admin members"
                className="inline-flex h-5 items-center gap-1 rounded-[5px] border border-line bg-surface px-1.5 font-mono text-[10px] font-medium text-dim"
              >
                <EyeOff className="size-3" aria-hidden="true" />
                <span className="sr-only">Admins hidden</span>
              </span>
            ) : null}
          </span>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] tabular-nums text-muted">
            {team || memberCount > 1 ? (
              <>
                <span
                  data-board-member-count={memberCount}
                  className="inline-flex items-center gap-1"
                  title={`${memberCount} ${memberCount === 1 ? 'member' : 'members'}`}
                >
                  <Users className="size-3 text-dim" aria-hidden="true" />
                  {memberCount}
                </span>
                <span aria-hidden="true" className="text-dim">
                  ·
                </span>
              </>
            ) : null}
            <span>{board.openCount} open</span>
            <span aria-hidden="true" className="text-dim">
              ·
            </span>
            <span className="inline-flex items-center gap-1" title="Total focus time logged on this board">
              <Timer className="size-3 text-dim" aria-hidden="true" />
              {formatDuration(focusSeconds)}
            </span>
            <span aria-hidden="true" className="text-dim">
              ·
            </span>
            <span className="text-dim">{formatRelative(board.updatedAt)}</span>
          </span>
        </span>
      </button>

      <div className="absolute right-2 top-2 z-[2] opacity-100 transition-opacity duration-[120ms] md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
        <Menu
          align="end"
          label={`Actions for ${board.title}`}
          minWidth={196}
          renderTrigger={(props) => (
            <IconButton {...props} size="sm" label={`Actions for ${board.title}`}>
              <MoreHorizontal className="size-4" aria-hidden="true" />
            </IconButton>
          )}
          entries={entries}
        />
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden bg-raised" aria-hidden="true">
        <motion.div
          className="h-full w-full origin-left bg-accent"
          initial={{ scaleX: 0 }}
          animate={{ scaleX: percent / 100 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        />
      </div>
    </li>
  )
}

export function Dashboard() {
  const { boards, navigate, session, permissions, createBoard, renameBoard, deleteBoard, pushToast } = useWorkspace()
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
  const totalFocusSeconds = boards.reduce((sum, item) => sum + (item.focusSeconds ?? 0), 0)

  const boardCodes = useMemo(() => {
    const ordered = [...boards].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    return new Map(ordered.map((board, index) => [board.id, `BRD-${String(index + 1).padStart(2, '0')}`]))
  }, [boards])

  return (
    <div className="scroll-thin h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-[1120px] px-4 pb-28 pt-7 sm:px-6 sm:pt-10">
        <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 border-b border-line pb-5">
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-dim">
              Workspace Index
            </span>
            <h1 className="text-display font-semibold tracking-[-0.02em] text-ink">Boards</h1>
            <p className="font-mono text-meta tabular-nums text-muted">
              {boards.length} {boards.length === 1 ? 'board' : 'boards'} · {totalOpen} open
              {totalFocusSeconds > 0 ? ` · ${formatDuration(totalFocusSeconds)} focused` : ''}
            </p>
          </div>
          {permissions.canCreateBoard ? (
            <Button variant="primary" onClick={() => setNewOpen(true)} className="lab-press">
              <Plus className="size-4" aria-hidden="true" />
              New board
            </Button>
          ) : null}
        </header>

        {boards.length === 0 ? (
          <EmptyState
            className="py-20"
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
          <ul className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {boards.map((item) => (
              <BoardTile
                key={item.id}
                board={item}
                code={boardCodes.get(item.id) ?? 'BRD-00'}
                accessLabel={accessLabelFor(item, session?.id)}
                canManage={item.access === 'owner'}
                isAdmin={session?.role === 'admin'}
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
        onSubmit={async (title, accent, boardMode) => {
          const id = await createBoard(title, accent, boardMode)
          navigate({ name: 'board', boardId: id })
        }}
      />

      <BoardTitleDialog
        open={renameTarget !== null}
        mode="rename"
        initialTitle={renameTarget?.title ?? ''}
        initialAccent={renameTarget?.accent}
        initialBoardMode={renameTarget?.mode ?? 'individual'}
        initialHideAdminsFromMembers={Boolean(renameTarget?.hideAdminsFromMembers)}
        adminAssignedTaskCount={renameTarget?.adminAssignedTaskCount ?? 0}
        onClose={() => setRenameId(null)}
        onSubmit={async (title, accent, boardMode, hideAdminsFromMembers) => {
          if (renameTarget) await renameBoard(renameTarget.id, title, accent, boardMode, hideAdminsFromMembers)
        }}
      />

      <ShareModal
        board={
          shareTarget
            ? {
                id: shareTarget.id,
                title: shareTarget.title,
                ownerId: shareTarget.ownerId,
                shares: shareTarget.shares,
                mode: shareTarget.mode,
                hideAdminsFromMembers: shareTarget.hideAdminsFromMembers,
                members: shareTarget.members,
                adminAssignedTaskCount: shareTarget.adminAssignedTaskCount ?? 0,
              }
            : null
        }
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
    </div>
  )
}
