'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { LoaderCircle } from 'lucide-react'
import { WorkspaceError } from '@/lib/workspace/errors'
import { Button } from './ui/button'
import { Field } from './ui/bits'
import { Dialog } from './ui/dialog'
import { PasswordInput } from './ui/password-input'
import { useWorkspace } from './workspace-provider'

interface ChangePasswordModalProps {
  open: boolean
  onClose: () => void
}

export function ChangePasswordModal({ open, onClose }: ChangePasswordModalProps) {
  const { changePassword, pushToast } = useWorkspace()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<{ current?: string; next?: string; confirm?: string; form?: string }>({})
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) {
      setCurrent('')
      setNext('')
      setConfirm('')
      setErrors({})
      setBusy(false)
    }
  }, [open])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const nextErrors: typeof errors = {}
    if (!current) nextErrors.current = 'Enter your current password.'
    if (next.length < 10) nextErrors.next = 'New password must be at least 10 characters.'
    else if (next === current) nextErrors.next = 'Choose a password that is different from the current one.'
    if (confirm !== next) nextErrors.confirm = 'Passwords don’t match.'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    setBusy(true)
    try {
      await changePassword(current, next)
      pushToast({ message: 'Password updated.' })
      onClose()
    } catch (caught) {
      const message = caught instanceof WorkspaceError ? caught.message : 'Your password could not be changed.'
      setErrors({ form: message })
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onClose={busy ? () => undefined : onClose}
      title="Change password"
      description="You’ll stay signed in on this device."
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <Field label="Current password" htmlFor="cp-current" error={errors.current}>
          <PasswordInput
            id="cp-current"
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
            autoComplete="current-password"
            aria-invalid={errors.current ? true : undefined}
            data-autofocus
            disabled={busy}
            toggleLabel="current password"
          />
        </Field>
        <Field label="New password" htmlFor="cp-next" error={errors.next} hint="At least 10 characters.">
          <PasswordInput
            id="cp-next"
            value={next}
            onChange={(event) => setNext(event.target.value)}
            autoComplete="new-password"
            aria-invalid={errors.next ? true : undefined}
            disabled={busy}
            toggleLabel="new password"
          />
        </Field>
        <Field label="Confirm new password" htmlFor="cp-confirm" error={errors.confirm}>
          <PasswordInput
            id="cp-confirm"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            autoComplete="new-password"
            aria-invalid={errors.confirm ? true : undefined}
            disabled={busy}
            toggleLabel="password confirmation"
          />
        </Field>
        {errors.form ? (
          <p role="alert" className="text-ui text-danger">
            {errors.form}
          </p>
        ) : null}
        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : null}
            Update password
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
