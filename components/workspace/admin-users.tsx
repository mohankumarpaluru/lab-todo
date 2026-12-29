'use client'

import { useEffect, useId, useState, type FormEvent } from 'react'
import { LoaderCircle, Plus } from 'lucide-react'
import { WorkspaceError } from '@/lib/workspace/errors'
import type { User, UserRole } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'
import { Button } from './ui/button'
import { EmptyState, Field, Initials } from './ui/bits'
import { ConfirmDialog, Dialog } from './ui/dialog'
import { PasswordInput } from './ui/password-input'
import { Segmented } from './ui/segmented'
import { useWorkspace } from './workspace-provider'

function generatePassword(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'
  const bytes = new Uint8Array(14)
  crypto.getRandomValues(bytes)
  const raw = Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('')
  return `${raw.slice(0, 4)}-${raw.slice(4, 9)}-${raw.slice(9, 14)}`
}

function UserIdentity({ user }: { user: User }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <Initials name={user.displayName} />
      <span className="flex min-w-0 flex-col">
        <span className="flex items-center gap-1.5 truncate text-ui font-medium text-ink">
          {user.displayName}
          {user.role === 'admin' ? <span className="sr-only"> (administrator)</span> : null}
        </span>
        <span className="truncate text-meta text-muted">@{user.username}</span>
      </span>
    </span>
  )
}

function StatusLabel({ status }: { status: User['status'] }) {
  const active = status === 'active'
  return (
    <span className="inline-flex items-center gap-1.5 text-ui text-ink">
      <span className={cn('size-1.5 rounded-full', active ? 'bg-ink' : 'bg-line-strong')} aria-hidden="true" />
      {active ? 'Active' : 'Disabled'}
    </span>
  )
}

// ------------------------------------------------------------------ Create user

function CreateUserDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { createUser } = useWorkspace()
  const usernameId = useId()
  const passwordId = useId()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<UserRole>('user')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setUsername('')
    setPassword('')
    setRole('user')
    setError(null)
    setBusy(false)
  }, [open])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const name = username.trim().toLowerCase()
    if (!name) {
      setError('Enter a username.')
      return
    }
    if (password.length < 10) {
      setError('Temporary password must be at least 10 characters.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await createUser({ username: name, temporaryPassword: password, role })
      onClose()
    } catch (caught) {
      setError(caught instanceof WorkspaceError ? caught.message : 'That user could not be created.')
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onClose={busy ? () => undefined : onClose} title="New user" description="Create an account with a temporary password to share privately.">
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <Field
          label="Username"
          htmlFor={usernameId}
          hint="3–24 characters: letters, numbers, dots, dashes or underscores."
        >
          <input
            id={usernameId}
            className="field"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={24}
            data-autofocus
            disabled={busy}
          />
        </Field>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={passwordId} className="text-ui font-medium text-ink">
            Temporary password
          </label>
          <div className="flex items-center gap-1.5">
            <PasswordInput
              id={passwordId}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="new-password"
              className="min-w-0 flex-1 font-mono text-ui"
              disabled={busy}
              toggleLabel="temporary password"
            />
            <Button variant="outline" size="sm" className="h-9 shrink-0" disabled={busy} onClick={() => setPassword(generatePassword())}>
              Generate
            </Button>
          </div>
          <p className="text-meta text-muted">At least 10 characters. It’s shown once in a confirmation after saving.</p>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-ui font-medium text-ink">Role</span>
          <Segmented
            ariaLabel="Role"
            value={role}
            onChange={setRole}
            options={[
              { value: 'user', label: 'User' },
              { value: 'admin', label: 'Admin' },
            ]}
          />
        </div>

        {error ? (
          <p role="alert" className="text-ui text-danger">
            {error}
          </p>
        ) : null}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : null}
            Create user
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

// ------------------------------------------------------------- Reset password

function ResetPasswordDialog({ user, onClose }: { user: User | null; onClose: () => void }) {
  const { resetUserPassword } = useWorkspace()
  const passwordId = useId()
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!user) return
    setPassword(generatePassword())
    setError(null)
    setBusy(false)
  }, [user])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!user || busy) return
    if (password.length < 10) {
      setError('Temporary password must be at least 10 characters.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await resetUserPassword(user.id, password)
      onClose()
    } catch (caught) {
      setError(caught instanceof WorkspaceError ? caught.message : 'That password could not be reset.')
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={user !== null}
      onClose={busy ? () => undefined : onClose}
      title={user ? `Reset password for @${user.username}` : 'Reset password'}
      description="Their current password stops working immediately."
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={passwordId} className="text-ui font-medium text-ink">
            Temporary password
          </label>
          <div className="flex items-center gap-1.5">
            <PasswordInput
              id={passwordId}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="new-password"
              className="min-w-0 flex-1 font-mono text-ui"
              disabled={busy}
              toggleLabel="temporary password"
              data-autofocus
            />
            <Button variant="outline" size="sm" className="h-9 shrink-0" disabled={busy} onClick={() => setPassword(generatePassword())}>
              Generate
            </Button>
          </div>
          <p className="text-meta text-muted">At least 10 characters. It’s shown once in a confirmation after saving.</p>
        </div>

        {error ? (
          <p role="alert" className="text-ui text-danger">
            {error}
          </p>
        ) : null}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : null}
            Reset password
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

// ---------------------------------------------------------------------- Screen

export function AdminUsers() {
  const { users, permissions, session, setUserStatus, goBackToBoards } = useWorkspace()
  const [createOpen, setCreateOpen] = useState(false)
  const [resetTarget, setResetTarget] = useState<User | null>(null)
  const [disableTarget, setDisableTarget] = useState<User | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  if (!permissions.canManageUsers) {
    return (
      <div className="flex h-full items-center justify-center overflow-y-auto">
        <EmptyState
          message="You don’t have access to user administration."
          action={
            <Button variant="outline" size="sm" onClick={goBackToBoards}>
              Back to boards
            </Button>
          }
        />
      </div>
    )
  }

  const activeCount = users.filter((user) => user.status === 'active').length
  const isSelf = (user: User) => user.id === session?.id

  async function enableUser(user: User) {
    setBusyId(user.id)
    try {
      await setUserStatus(user.id, 'active')
    } finally {
      setBusyId(null)
    }
  }

  async function confirmDisable() {
    if (!disableTarget) return
    setBusyId(disableTarget.id)
    try {
      await setUserStatus(disableTarget.id, 'disabled')
    } catch {
      // The provider reports the failure through a toast; the dialog stays open.
    } finally {
      setBusyId(null)
      setDisableTarget(null)
    }
  }

  return (
    <div className="scroll-thin h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-[1080px] px-4 pb-28 pt-7 sm:px-6 sm:pt-10">
        <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 border-b border-line pb-5">
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-dim">Administration</span>
            <h1 className="text-display font-semibold tracking-[-0.02em] text-ink">Users</h1>
            <p className="font-mono text-meta tabular-nums text-muted">
              {users.length} {users.length === 1 ? 'account' : 'accounts'} <span aria-hidden="true">·</span> {activeCount} active
            </p>
          </div>
          <Button variant="primary" onClick={() => setCreateOpen(true)} className="lab-press">
            <Plus className="size-4" aria-hidden="true" />
            New user
          </Button>
        </header>

        <table className="mt-8 hidden w-full border-collapse md:table">
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className="py-2.5 pr-4 text-left text-meta font-medium text-muted">
                User
              </th>
              <th scope="col" className="w-[108px] py-2.5 pr-4 text-left text-meta font-medium text-muted">
                Role
              </th>
              <th scope="col" className="w-[128px] py-2.5 pr-4 text-left text-meta font-medium text-muted">
                Status
              </th>
              <th scope="col" className="w-[240px] py-2.5 text-right text-meta font-medium text-muted">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => {
              const self = isSelf(user)
              const active = user.status === 'active'
              const busy = busyId === user.id
              return (
                <tr key={user.id} className="border-b border-line">
                  <td className="py-3 pr-4 align-middle">
                    <UserIdentity user={user} />
                    {self ? <span className="mt-0.5 block pl-[38px] text-meta text-muted">That’s you</span> : null}
                  </td>
                  <td className="py-3 pr-4 align-middle">
                    <span className="inline-flex h-5 items-center rounded-full border border-line px-2 text-meta font-medium text-muted">
                      {user.role === 'admin' ? 'Admin' : 'User'}
                    </span>
                  </td>
                  <td className="py-3 pr-4 align-middle">
                    <StatusLabel status={user.status} />
                  </td>
                  <td className="py-3 align-middle">
                    <div className="flex items-center justify-end gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setResetTarget(user)} disabled={busy}>
                        Reset password
                      </Button>
                      {active ? (
                        <span title={self ? 'You can’t disable your own account.' : undefined}>
                          <Button
                            variant="danger-ghost"
                            size="sm"
                            disabled={self || busy}
                            onClick={() => setDisableTarget(user)}
                          >
                            Disable
                          </Button>
                        </span>
                      ) : (
                        <Button variant="ghost" size="sm" disabled={busy} onClick={() => void enableUser(user)}>
                          Re-enable
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>

        <ul className="mt-8 flex flex-col border-t border-line md:hidden">
          {users.map((user) => {
            const self = isSelf(user)
            const active = user.status === 'active'
            const busy = busyId === user.id
            return (
              <li key={user.id} className="flex flex-col gap-3 border-b border-line py-4">
                <div className="flex items-start justify-between gap-3">
                  <UserIdentity user={user} />
                  <span className="inline-flex h-5 shrink-0 items-center rounded-full border border-line px-2 text-meta font-medium text-muted">
                    {user.role === 'admin' ? 'Admin' : 'User'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 pl-[38px]">
                  <div className="flex items-center gap-2">
                    <StatusLabel status={user.status} />
                    {self ? <span className="text-meta text-muted">· You</span> : null}
                  </div>
                  <div className="flex items-center gap-1">
                    <Button variant="ghost" size="sm" onClick={() => setResetTarget(user)} disabled={busy}>
                      Reset password
                    </Button>
                    {active ? (
                      <span title={self ? 'You can’t disable your own account.' : undefined}>
                        <Button
                          variant="danger-ghost"
                          size="sm"
                          disabled={self || busy}
                          onClick={() => setDisableTarget(user)}
                        >
                          Disable
                        </Button>
                      </span>
                    ) : (
                      <Button variant="ghost" size="sm" disabled={busy} onClick={() => void enableUser(user)}>
                        Re-enable
                      </Button>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      </div>

      <CreateUserDialog open={createOpen} onClose={() => setCreateOpen(false)} />
      <ResetPasswordDialog user={resetTarget} onClose={() => setResetTarget(null)} />

      <ConfirmDialog
        open={disableTarget !== null}
        onClose={() => setDisableTarget(null)}
        onConfirm={confirmDisable}
        title={disableTarget ? `Disable @${disableTarget.username}?` : 'Disable user?'}
        description={
          disableTarget
            ? `${disableTarget.displayName} won’t be able to sign in until you re-enable the account. Their boards and tasks stay intact.`
            : ''
        }
        confirmLabel="Disable user"
        busy={busyId === disableTarget?.id}
      />
    </div>
  )
}
