import type { ReactNode } from 'react'
import { CheckSquare, CornerDownLeft, SignalHigh, SignalLow, SignalMedium, type LucideIcon } from 'lucide-react'
import { checklistProgress } from '@/lib/workspace/checklist'
import { getTagToneClass } from '@/lib/workspace/visual-tokens'
import { PRIORITY_LABEL, type Priority } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  if (children === '↵') {
    return (
      <kbd className={cn('kbd inline-flex items-center justify-center', className)} aria-label="Enter">
        <CornerDownLeft className="size-2.5 shrink-0" strokeWidth={2.2} aria-hidden="true" />
      </kbd>
    )
  }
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

export function tagTintClass(tag: string): string {
  return getTagToneClass(tag)
}

interface TagPillProps {
  tag: string
  className?: string
  active?: boolean
  onMouseEnter?: () => void
  onMouseLeave?: () => void
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void
}

export function TagPill({ tag, className, active = false, onMouseEnter, onMouseLeave, onClick }: TagPillProps) {
  const classes = cn(
    'tag-pill max-w-[7.5rem] shrink-0 truncate leading-none',
    getTagToneClass(tag),
    active && 'ring-1 ring-accent',
    onClick && 'cursor-pointer transition-opacity hover:opacity-90',
    className,
  )

  if (onClick) {
    return (
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation()
          onClick(event)
        }}
        onPointerDown={(event) => event.stopPropagation()}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
        className={classes}
        title={`Spotlight #${tag}`}
      >
        <span className="truncate">#{tag}</span>
      </button>
    )
  }

  return (
    <span
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className={classes}
      title={`Tag: ${tag}`}
    >
      <span className="truncate">#{tag}</span>
    </span>
  )
}

/** Compact mono `☑ 2/4` readout shown on cards, list rows, and Today rows with checklists. */
export function ChecklistBadge({ description, className }: { description: string; className?: string }) {
  const { done, total } = checklistProgress(description)
  if (total === 0) return null
  const allDone = done === total
  return (
    <span
      className={cn(
        'inline-flex h-[18px] shrink-0 items-center gap-1 rounded-[4px] border px-1 font-mono text-[11px] leading-none tabular-nums',
        allDone
          ? 'border-break-accent/40 bg-break-soft text-break-accent'
          : 'border-line bg-recessed text-muted',
        className,
      )}
      title={`Checklist: ${done} of ${total} done`}
    >
      <CheckSquare className="size-2.5 shrink-0" aria-hidden="true" />
      <span>
        {done}/{total}
      </span>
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
        'inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-line bg-raised font-mono text-[11px] font-medium text-muted',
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
