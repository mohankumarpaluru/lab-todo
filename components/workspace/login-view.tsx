'use client'

import { useId, useRef, useState, type FormEvent } from 'react'
import { LoaderCircle } from 'lucide-react'
import { WorkspaceError } from '@/lib/workspace/errors'
import { cn } from '@/lib/utils'
import { ThemeToggle } from './theme-toggle'
import { Button } from './ui/button'
import { Field } from './ui/bits'
import { DotSpotlight } from './ui/dot-spotlight'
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
    <main className="lab-canvas-bg relative flex min-h-dvh items-center justify-center overflow-hidden px-4 py-10">
      <DotSpotlight />
      <div className="absolute right-4 top-4 z-10">
        <ThemeToggle compact />
      </div>

      <div className="relative z-10 w-full max-w-[368px]">
        <div
          className={cn(
            'card-specular rounded-[14px] border border-line-strong bg-surface p-6 shadow-modal',
            nudging && 'animate-lab-shake',
          )}
          onAnimationEnd={() => setNudging(false)}
        >
          <div className="flex items-baseline justify-between">
            <p className="flex items-center gap-1 font-mono text-[16px] font-semibold tracking-[-0.02em] text-ink">
              <span>lab</span>
              <span className="font-normal text-muted">/</span>
              <span>todo</span>
            </p>
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-dim">private</span>
          </div>

          <form onSubmit={handleSubmit} noValidate className="mt-6 flex flex-col gap-4">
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
                <p role="alert" className="text-[12px] font-medium text-danger">
                  {error}
                </p>
              ) : null}
            </div>

            <Button type="submit" variant="primary" className="lab-press w-full" disabled={submitting}>
              {submitting ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : null}
              {submitting ? 'Signing in…' : 'Sign In'}
            </Button>
          </form>
        </div>

        {/* Dev-only login hint guard: strictly rendered only when server exposes status.devLogin */}
        {status?.devLogin ? (
          <p className="mt-4 text-center font-mono text-[11px] text-dim">
            local dev storage · {status.devLogin.username} / {status.devLogin.password}
          </p>
        ) : (
          <p className="mt-4 text-center font-mono text-[11px] text-dim">Private workspace · access by invitation</p>
        )}
      </div>
    </main>
  )
}
