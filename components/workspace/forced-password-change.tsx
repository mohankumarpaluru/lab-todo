'use client'

import { useId, useState, type FormEvent } from 'react'
import { LoaderCircle, LogOut } from 'lucide-react'
import { WorkspaceError } from '@/lib/workspace/errors'
import { ThemeToggle } from './theme-toggle'
import { Button } from './ui/button'
import { Field } from './ui/bits'
import { PasswordInput } from './ui/password-input'
import { useWorkspace } from './workspace-provider'

export function ForcedPasswordChange() {
  const { session, changePassword, signOut, pushToast } = useWorkspace()
  const currentId = useId()
  const nextId = useId()
  const confirmId = useId()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<{ current?: string; next?: string; confirm?: string; form?: string }>({})
  const [busy, setBusy] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const nextErrors: typeof errors = {}
    if (!current) nextErrors.current = 'Enter your temporary password.'
    if (next.length < 10) nextErrors.next = 'New password must be at least 10 characters.'
    else if (next === current) nextErrors.next = 'Choose a password that is different from the current one.'
    if (confirm !== next) nextErrors.confirm = 'Passwords don’t match.'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    setBusy(true)
    try {
      await changePassword(current, next)
      pushToast({ message: 'Password updated.' })
    } catch (caught) {
      setErrors({ form: caught instanceof WorkspaceError ? caught.message : 'Your password could not be changed.' })
      setBusy(false)
    }
  }

  return (
    <main className="lab-canvas-bg relative flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="absolute right-4 top-4">
        <ThemeToggle compact />
      </div>

      <div className="w-full max-w-[392px]">
        <div className="card-specular rounded-[14px] border border-line-strong bg-surface p-6 shadow-modal">
          <div className="flex items-baseline justify-between">
            <p className="flex items-center gap-1 font-mono text-[16px] font-semibold tracking-[-0.02em] text-ink">
              <span>lab</span>
              <span className="font-normal text-muted">/</span>
              <span>todo</span>
            </p>
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-accent">required</span>
          </div>

          <h1 className="mt-5 text-title font-semibold text-ink text-balance">Choose a new password</h1>
          <p className="mt-1.5 text-ui leading-relaxed text-muted text-pretty">
            {session?.displayName ?? 'Your account'} is signed in with a temporary password. Set a private one to
            continue.
          </p>

          <form onSubmit={handleSubmit} noValidate className="mt-6 flex flex-col gap-4">
            <Field label="Temporary password" htmlFor={currentId} error={errors.current}>
              <PasswordInput
                id={currentId}
                value={current}
                onChange={(event) => setCurrent(event.target.value)}
                autoComplete="current-password"
                aria-invalid={errors.current ? true : undefined}
                disabled={busy}
                toggleLabel="temporary password"
              />
            </Field>
            <Field label="New password" htmlFor={nextId} error={errors.next} hint="At least 10 characters.">
              <PasswordInput
                id={nextId}
                value={next}
                onChange={(event) => setNext(event.target.value)}
                autoComplete="new-password"
                aria-invalid={errors.next ? true : undefined}
                disabled={busy}
                toggleLabel="new password"
              />
            </Field>
            <Field label="Confirm new password" htmlFor={confirmId} error={errors.confirm}>
              <PasswordInput
                id={confirmId}
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                autoComplete="new-password"
                aria-invalid={errors.confirm ? true : undefined}
                disabled={busy}
                toggleLabel="password confirmation"
              />
            </Field>

            {errors.form ? (
              <p role="alert" className="text-[12px] font-medium text-danger">
                {errors.form}
              </p>
            ) : null}

            <Button type="submit" variant="primary" className="lab-press w-full" disabled={busy}>
              {busy ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : null}
              {busy ? 'Updating password…' : 'Set new password'}
            </Button>
          </form>
        </div>

        <div className="mt-4 flex justify-center">
          <Button variant="ghost" size="sm" onClick={() => void signOut()} disabled={busy}>
            <LogOut className="size-3.5" aria-hidden="true" />
            Sign out
          </Button>
        </div>
      </div>
    </main>
  )
}
