'use client'

import { useEffect, useId, useState, type FormEvent } from 'react'
import { ChevronDown, LoaderCircle, Plus, X } from 'lucide-react'
import { WorkspaceError } from '@/lib/workspace/errors'
import { resolveRosterMembers } from '@/lib/workspace/members'
import type { Board, BoardMember, BoardMode, BoardShare, ShareRole, Task } from '@/lib/workspace/types'
import { Button, IconButton } from './ui/button'
import { Initials } from './ui/bits'
import { Dialog } from './ui/dialog'
import { Menu } from './ui/floating'
import { Segmented } from './ui/segmented'
import { useWorkspace } from './workspace-provider'

interface ShareModalProps {
  board: (Pick<Board, 'id' | 'title' | 'ownerId' | 'shares' | 'mode'> & { members?: BoardMember[]; tasks?: Task[] }) | null
  readOnly?: boolean
  onClose: () => void
}

const ROLE_LABEL: Record<ShareRole, string> = { editor: 'Editor', viewer: 'Viewer' }

export function ShareModal({ board, readOnly = false, onClose }: ShareModalProps) {
  const { users, setShares, setBoardMode, pushToast } = useWorkspace()
  const [shares, setLocalShares] = useState<BoardShare[]>([])
  const [localMode, setLocalMode] = useState<BoardMode>('individual')
  const [username, setUsername] = useState('')
  const [role, setRole] = useState<ShareRole>('editor')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const suggestionsId = useId()

  const boardId = board?.id ?? null

  useEffect(() => {
    if (!boardId) return
    const current = board
    if (!current) return
    setLocalShares(current.shares.map((share) => ({ ...share })))
    setLocalMode(current.mode === 'team' ? 'team' : 'individual')
    setUsername('')
    setRole('editor')
    setError(null)
    setBusy(false)
    // Only reset when a different board's modal opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardId])

  if (!board) {
    return <Dialog open={false} onClose={onClose} title="Members" />
  }

  const roster = resolveRosterMembers(
    { ownerId: board.ownerId, shares, members: readOnly ? board.members : undefined },
    users,
  )
  const owner = roster.find((member) => member.id === board.ownerId)
  const memberById = (id: string) => roster.find((member) => member.id === id)
  const userById = (id: string) => users.find((user) => user.id === id)
  const sharedIds = new Set(shares.map((share) => share.userId))
  const suggestions = users.filter(
    (user) => user.status === 'active' && user.id !== board.ownerId && !sharedIds.has(user.id),
  )
  const openTasksByAssignee = new Map<string, number>()
  for (const task of board.tasks ?? []) {
    if (!task.completed && task.assigneeId) {
      openTasksByAssignee.set(task.assigneeId, (openTasksByAssignee.get(task.assigneeId) ?? 0) + 1)
    }
  }

  async function commit(next: BoardShare[], successMessage?: string): Promise<boolean> {
    if (!board || readOnly) return false
    const previous = shares
    setError(null)
    setBusy(true)
    setLocalShares(next)
    try {
      await setShares(board.id, next)
      if (successMessage) pushToast({ message: successMessage })
      return true
    } catch (caught) {
      setLocalShares(previous)
      setError(caught instanceof WorkspaceError ? caught.message : 'Sharing could not be updated.')
      return false
    } finally {
      setBusy(false)
    }
  }

  async function commitMode(nextMode: BoardMode) {
    if (!board || readOnly || busy || nextMode === localMode) return
    const previous = localMode
    setError(null)
    setBusy(true)
    setLocalMode(nextMode)
    try {
      await setBoardMode(board.id, nextMode)
      pushToast({
        message: nextMode === 'team' ? 'Board switched to Team mode.' : 'Board switched to Individual mode.',
      })
    } catch (caught) {
      setLocalMode(previous)
      setError(caught instanceof WorkspaceError ? caught.message : 'Board mode could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || readOnly) return
    const normalized = username.trim().toLowerCase().replace(/^@/, '')
    if (!normalized) {
      setError('Enter a username to add.')
      return
    }
    const target = users.find((user) => user.username.toLowerCase() === normalized)
    if (!target) {
      setError(`No user found with the username “${normalized}”.`)
      return
    }
    if (target.id === board?.ownerId) {
      setError(`${target.displayName} owns this board and already has full access.`)
      return
    }
    if (target.status !== 'active') {
      setError(`${target.displayName} is disabled and can’t be added to a board.`)
      return
    }
    if (sharedIds.has(target.id)) {
      setError(`${target.displayName} already has access.`)
      return
    }
    const added = await commit([...shares, { userId: target.id, role }], `Shared with ${target.displayName}.`)
    if (added) setUsername('')
  }

  return (
    <Dialog
      open={board !== null}
      onClose={busy ? () => undefined : onClose}
      title={readOnly ? `Members of “${board.title}”` : `Share “${board.title}”`}
      description={
        readOnly
          ? `${localMode === 'team' ? 'Team board' : 'Individual board'} · ${roster.length} ${roster.length === 1 ? 'member' : 'members'}.`
          : 'Editors can change tasks and columns. Viewers can read, filter and export.'
      }
      size="md"
      footer={
        <Button variant="outline" onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="flex flex-col">
        {!readOnly ? (
          <div className="mb-3 flex flex-col gap-1.5 rounded-[10px] border border-line bg-recessed/50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-ui font-medium text-ink">Board mode</span>
              <Segmented<BoardMode>
                size="sm"
                ariaLabel="Board mode"
                value={localMode}
                onChange={(next) => void commitMode(next)}
                options={[
                  { value: 'individual', label: 'Individual' },
                  { value: 'team', label: 'Team' },
                ]}
              />
            </div>
            <p className="text-meta text-muted">
              {localMode === 'team'
                ? 'Task assignment is active for owner and editors. Today shows only tasks assigned to you.'
                : 'Personal workflow. Shared members keep access, while assignment UI stays hidden.'}
            </p>
          </div>
        ) : null}

        <ul className="flex flex-col border-t border-line">
          <li className="flex items-center gap-2.5 border-b border-line py-2.5">
            <Initials name={owner?.displayName ?? 'Owner'} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-ui font-medium text-ink">
                {owner?.displayName ?? 'Board owner'}
                {owner?.status === 'disabled' ? (
                  <span className="ml-1.5 font-mono text-[10px] text-dim">(Disabled)</span>
                ) : null}
              </p>
              <p className="truncate text-meta text-muted">@{owner?.username ?? 'owner'}</p>
            </div>
            <span className="inline-flex h-5 shrink-0 items-center rounded-full border border-line px-2 text-meta font-medium text-muted">
              Owner
            </span>
          </li>

          {shares.map((share) => {
            const rosterEntry = memberById(share.userId)
            const member = userById(share.userId)
            const name = rosterEntry?.displayName ?? member?.displayName ?? 'Unknown user'
            const handle = rosterEntry?.username ?? member?.username ?? 'unknown'
            const disabled = (rosterEntry?.status ?? member?.status) === 'disabled'
            const openCount = openTasksByAssignee.get(share.userId) ?? 0
            return (
              <li key={share.userId} className="flex items-center gap-2.5 border-b border-line py-2.5">
                <Initials name={name} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-ui font-medium text-ink">
                    {name}
                    {disabled ? <span className="ml-1.5 font-mono text-[10px] text-dim">(Disabled)</span> : null}
                  </p>
                  <p className="truncate text-meta text-muted">
                    @{handle}
                    {!readOnly && openCount > 0 ? ` · ${openCount} open` : ''}
                  </p>
                </div>
                {readOnly ? (
                  <span className="inline-flex h-5 shrink-0 items-center rounded-full border border-line px-2 text-meta font-medium text-muted">
                    {ROLE_LABEL[share.role]}
                  </span>
                ) : (
                  <>
                    <Menu
                      align="end"
                      label={`Access for ${name}`}
                      minWidth={140}
                      renderTrigger={(props) => (
                        <button
                          {...props}
                          aria-label={`Access level for ${name}: ${ROLE_LABEL[share.role]}`}
                          disabled={busy}
                          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-card border border-line bg-surface px-2 text-meta font-medium text-ink transition-colors duration-[120ms] hover:border-line-strong hover:bg-raised disabled:opacity-50"
                        >
                          {ROLE_LABEL[share.role]}
                          <ChevronDown className="size-3 text-muted" aria-hidden="true" />
                        </button>
                      )}
                      entries={(Object.keys(ROLE_LABEL) as ShareRole[]).map((value) => ({
                        id: value,
                        label: ROLE_LABEL[value],
                        checked: share.role === value,
                        onSelect: () => {
                          if (share.role === value) return
                          const detail =
                            share.role === 'editor' && value === 'viewer' && openCount > 0
                              ? `${openCount} open ${openCount === 1 ? 'task' : 'tasks'} unassigned.`
                              : undefined
                          void commit(
                            shares.map((item) => (item.userId === share.userId ? { ...item, role: value } : item)),
                            `${name} is now ${value === 'editor' ? 'an editor' : 'a viewer'}.${detail ? ` ${detail}` : ''}`,
                          )
                        },
                      }))}
                    />
                    <IconButton
                      label={`Remove access for ${name}`}
                      tone="danger"
                      disabled={busy}
                      onClick={() => {
                        const detail =
                          openCount > 0 ? ` ${openCount} open ${openCount === 1 ? 'task' : 'tasks'} unassigned.` : ''
                        void commit(
                          shares.filter((item) => item.userId !== share.userId),
                          `Removed ${name}.${detail}`,
                        )
                      }}
                    >
                      <X className="size-4" aria-hidden="true" />
                    </IconButton>
                  </>
                )}
              </li>
            )
          })}

          {shares.length === 0 ? (
            <li className="border-b border-line py-3 text-ui text-muted">Only you can open this board right now.</li>
          ) : null}
        </ul>

        {!readOnly ? (
          <form onSubmit={handleAdd} className="mt-4 flex flex-col gap-2">
            <span className="text-ui font-medium text-ink">Add someone</span>
            <div className="flex items-center gap-1.5">
              <input
                className="field h-8 min-w-0 flex-1 text-ui"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="Username"
                aria-label="Username to share with"
                list={suggestionsId}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                disabled={busy}
              />
              <datalist id={suggestionsId}>
                {suggestions.map((user) => (
                  <option key={user.id} value={user.username}>
                    {user.displayName}
                  </option>
                ))}
              </datalist>
              <Menu
                align="end"
                label="Role for the new member"
                minWidth={140}
                renderTrigger={(props) => (
                  <button
                    {...props}
                    aria-label={`Role for the new member: ${ROLE_LABEL[role]}`}
                    disabled={busy}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-card border border-line bg-surface px-2.5 text-ui font-medium text-ink transition-colors duration-[120ms] hover:border-line-strong hover:bg-raised disabled:opacity-50"
                  >
                    {ROLE_LABEL[role]}
                    <ChevronDown className="size-3.5 text-muted" aria-hidden="true" />
                  </button>
                )}
                entries={(Object.keys(ROLE_LABEL) as ShareRole[]).map((value) => ({
                  id: value,
                  label: ROLE_LABEL[value],
                  checked: role === value,
                  onSelect: () => setRole(value),
                }))}
              />
              <Button type="submit" variant="outline" size="sm" className="h-8 shrink-0" disabled={busy}>
                {busy ? (
                  <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Plus className="size-3.5" aria-hidden="true" />
                )}
                Add
              </Button>
            </div>
            {error ? (
              <p role="alert" className="text-meta text-danger">
                {error}
              </p>
            ) : null}
          </form>
        ) : null}
      </div>
    </Dialog>
  )
}
