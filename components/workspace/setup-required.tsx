'use client'

import type { WorkspaceStatus } from '@/lib/workspace/repository'
import { ThemeToggle } from './theme-toggle'

/** Shown in production when required server environment variables are missing. */
export function SetupRequired({ status }: { status: WorkspaceStatus }) {
  const missing = status.missing.length > 0 ? status.missing : ['server configuration']

  return (
    <main className="lab-canvas-bg relative flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="absolute right-4 top-4">
        <ThemeToggle compact />
      </div>

      <div className="w-full max-w-[440px]">
        <div className="card-specular rounded-[14px] border border-line-strong bg-surface p-6 shadow-modal">
          <p className="flex items-center gap-1.5 font-mono text-title font-medium tracking-[-0.02em] text-ink">
            <span>lab</span>
            <span className="text-muted">/</span>
            <span>todo</span>
          </p>
          <h1 className="mt-5 text-title font-semibold text-ink text-balance">Workspace setup required</h1>
          <p className="mt-1.5 text-ui leading-relaxed text-muted text-pretty">
            This deployment is not connected to its private GitHub data repository yet. Add these environment
            variables in the Vercel project, then redeploy:
          </p>
          <ul className="mt-4 flex flex-col gap-1 rounded-card border border-line bg-raised px-3 py-2.5 font-mono text-meta text-ink">
            {missing.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
          <p className="mt-4 text-meta leading-relaxed text-muted">
            The README in the repository describes creating the private data repository, generating a fine-grained
            GitHub token limited to it, and generating SESSION_SECRET.
          </p>
        </div>
      </div>
    </main>
  )
}
