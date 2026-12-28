'use client'

import { useId, useRef, useState, type FormEvent } from 'react'
import { LoaderCircle } from 'lucide-react'
import { WorkspaceError } from '@/lib/workspace/errors'
import { cn } from '@/lib/utils'
import { ThemeToggle } from './theme-toggle'
import { Button } from './ui/button'
import { Field } from './ui/bits'
import { PasswordInput } from './ui/password-input'
import { useWorkspace } from './workspace-provider'

export function LoginView() {
  const { signIn, status } = useWorkspace()
  const usernameId = useId()
  const passwordId = useId()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [nudging, setNudging] = useState(false)
  const frame = useRef<number | null>(null)

  function fail(message: string) {
    setError(message)
    setNudging(false)
    if (frame.current) cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => setNudging(true))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    setError(null)
    if (!username.trim() || !password) {
      fail('Invalid username or password')
      return
    }
    setSubmitting(true)
    try {
      await signIn(username, password)
    } catch (caught) {
      fail(caught instanceof WorkspaceError ? caught.message : 'Invalid username or password')
      setSubmitting(false)
    }
  }

  return (
    <main className="relative flex min-h-dvh items-center justify-center bg-canvas px-4 py-10">
      <div className="absolute right-3 top-3">
        <ThemeToggle />
      </div>

      <div className="w-full max-w-[360px]">
        <div
          className={cn('rounded-dialog border border-line bg-surface px-6 py-7', nudging && 'nudge')}
          onAnimationEnd={() => setNudging(false)}
        >
          <p className="flex items-center gap-1.5 font-mono text-title font-medium tracking-[-0.02em] text-ink">
            <span>lab</span>
            <span className="text-muted">/</span>
            <span>todo</span>
          </p>

          <form onSubmit={handleSubmit} noValidate className="mt-7 flex flex-col gap-4">
            <Field label="Username" htmlFor={usernameId}>
              <input
                id={usernameId}
                name="username"
                className="field"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoFocus
                aria-invalid={error ? true : undefined}
                disabled={submitting}
              />
            </Field>

            <Field label="Password" htmlFor={passwordId}>
              <PasswordInput
                id={passwordId}
                name="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                aria-invalid={error ? true : undefined}
                disabled={submitting}
              />
            </Field>

            <div aria-live="assertive">
              {error ? (
                <p role="alert" className="text-ui text-danger">
                  {error}
                </p>
              ) : null}
            </div>

            <Button type="submit" variant="primary" className="w-full" disabled={submitting}>
              {submitting ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : null}
              {submitting ? 'Signing in…' : 'Sign In'}
            </Button>
          </form>
        </div>

        {status?.devLogin ? (
          <p className="mt-4 text-center font-mono text-meta text-muted">
            local dev storage · {status.devLogin.username} / {status.devLogin.password}
          </p>
        ) : (
          <p className="mt-4 text-center font-mono text-meta text-muted">Private workspace · access by invitation</p>
        )}
      </div>
    </main>
  )
}
