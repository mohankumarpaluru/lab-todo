import type { ReactNode } from 'react'
import { SignalHigh, SignalLow, SignalMedium, type LucideIcon } from 'lucide-react'
import { checklistProgress } from '@/lib/workspace/checklist'
import { PRIORITY_LABEL, type Priority } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return <kbd className={cn('kbd', className)}>{children}</kbd>
}

const PRIORITY_ICON: Record<Priority, LucideIcon> = {
  low: SignalLow,
  medium: SignalMedium,
  high: SignalHigh,
}

const PRIORITY_TONE: Record<Priority, string> = {
  low: 'text-priority-low',
  medium: 'text-priority-medium',
  high: 'text-priority-high',
}

export function PriorityMark({ priority, className }: { priority: Priority; className?: string }) {
  const Icon = PRIORITY_ICON[priority]
  return (
    <span
      className={cn('inline-flex items-center gap-1 text-meta text-muted', className)}
      title={`Priority: ${PRIORITY_LABEL[priority]}`}
    >
      <Icon className={cn('size-3.5 shrink-0', PRIORITY_TONE[priority])} aria-hidden="true" />
      <span>{PRIORITY_LABEL[priority]}</span>
    </span>
  )
}

const TAG_TINTS = ['tag-blue', 'tag-amber', 'tag-green', 'tag-plum', 'tag-rust', 'tag-teal'] as const

/** Deterministically maps a tag string to one of six muted tint styles. */
export function tagTintClass(tag: string): string {
  let hash = 2166136261
  for (let index = 0; index < tag.length; index += 1) {
    hash ^= tag.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return TAG_TINTS[(hash >>> 0) % TAG_TINTS.length]
}

export function TagPill({ tag, className }: { tag: string; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-[18px] max-w-[7.5rem] shrink-0 items-center truncate rounded-[4px] border px-1.5 text-meta leading-none',
        tagTintClass(tag),
        className,
      )}
      title={`Tag: ${tag}`}
    >
      <span className="truncate">#{tag}</span>
    </span>
  )
}

/** Compact mono `2/4` readout shown on cards and rows whose description has checkboxes. */
export function ChecklistBadge({ description, className }: { description: string; className?: string }) {
  const { done, total } = checklistProgress(description)
  if (total === 0) return null
  return (
    <span
      className={cn(
        'inline-flex h-4 shrink-0 items-center rounded-[4px] border border-line bg-canvas px-1 font-mono text-meta leading-none tabular-nums text-muted',
        className,
      )}
      title={`Checklist: ${done} of ${total} done`}
    >
      {done}/{total}
      <span className="sr-only"> checklist items done</span>
    </span>
  )
}

export function Initials({ name, className }: { name: string; className?: string }) {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-line bg-raised text-meta font-medium text-muted',
        className,
      )}
    >
      {letters || '?'}
    </span>
  )
}

export function EmptyState({ message, action, className }: { message: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center gap-3 px-6 py-12 text-center', className)}>
      <p className="text-body text-muted">{message}</p>
      {action}
    </div>
  )
}

interface FieldProps {
  label: string
  htmlFor?: string
  error?: string | null
  hint?: string
  children: ReactNode
  className?: string
}

export function Field({ label, htmlFor, error, hint, children, className }: FieldProps) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={htmlFor} className="text-ui font-medium text-ink">
        {label}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-meta text-danger">
          {error}
        </p>
      ) : hint ? (
        <p className="text-meta text-muted">{hint}</p>
      ) : null}
    </div>
  )
}
