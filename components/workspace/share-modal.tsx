'use client'

import { useEffect, useId, useState, type FormEvent } from 'react'
import { ChevronDown, LoaderCircle, Plus, X } from 'lucide-react'
import { WorkspaceError } from '@/lib/workspace/errors'
import type { Board, BoardShare, ShareRole } from '@/lib/workspace/types'
import { Button, IconButton } from './ui/button'
import { Initials } from './ui/bits'
import { Dialog } from './ui/dialog'
import { Menu } from './ui/floating'
import { useWorkspace } from './workspace-provider'

interface ShareModalProps {
  board: Pick<Board, 'id' | 'title' | 'ownerId' | 'shares'> | null
  onClose: () => void
}

const ROLE_LABEL: Record<ShareRole, string> = { editor: 'Editor', viewer: 'Viewer' }

export function ShareModal({ board, onClose }: ShareModalProps) {
  const { users, setShares, pushToast } = useWorkspace()
  const [shares, setLocalShares] = useState<BoardShare[]>([])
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
    setUsername('')
    setRole('editor')
    setError(null)
    setBusy(false)
    // Only reset when a different board's modal opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardId])

  if (!board) {
    return <Dialog open={false} onClose={onClose} title="Share board" />
  }

  const userById = (id: string) => users.find((user) => user.id === id)
  const owner = userById(board.ownerId)
  const sharedIds = new Set(shares.map((share) => share.userId))
  const suggestions = users.filter(
    (user) => user.status === 'active' && user.id !== board.ownerId && !sharedIds.has(user.id),
  )

  async function commit(next: BoardShare[], successMessage?: string): Promise<boolean> {
    if (!board) return false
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

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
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
      title={`Share “${board.title}”`}
      description="Editors can change tasks. Viewers can read, filter and export."
      size="md"
      footer={
        <Button variant="outline" onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="flex flex-col">
        <ul className="flex flex-col border-t border-line">
          <li className="flex items-center gap-2.5 border-b border-line py-2.5">
            <Initials name={owner?.displayName ?? 'Owner'} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-ui font-medium text-ink">{owner?.displayName ?? 'Board owner'}</p>
              <p className="truncate text-meta text-muted">@{owner?.username ?? 'owner'}</p>
            </div>
            <span className="inline-flex h-5 shrink-0 items-center rounded-full border border-line px-2 text-meta font-medium text-muted">
              Owner
            </span>
          </li>

          {shares.map((share) => {
            const member = userById(share.userId)
            const name = member?.displayName ?? 'Unknown user'
            return (
              <li key={share.userId} className="flex items-center gap-2.5 border-b border-line py-2.5">
                <Initials name={name} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-ui font-medium text-ink">{name}</p>
                  <p className="truncate text-meta text-muted">@{member?.username ?? 'unknown'}</p>
                </div>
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
                      void commit(
                        shares.map((item) => (item.userId === share.userId ? { ...item, role: value } : item)),
                        `${name} is now ${value === 'editor' ? 'an editor' : 'a viewer'}.`,
                      )
                    },
                  }))}
                />
                <IconButton
                  label={`Remove access for ${name}`}
                  tone="danger"
                  disabled={busy}
                  onClick={() => void commit(shares.filter((item) => item.userId !== share.userId), `Removed ${name}.`)}
                >
                  <X className="size-4" aria-hidden="true" />
                </IconButton>
              </li>
            )
          })}

          {shares.length === 0 ? (
            <li className="border-b border-line py-3 text-ui text-muted">Only you can open this board right now.</li>
          ) : null}
        </ul>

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
      </div>
    </Dialog>
  )
}
