'use client'

import type { InputHTMLAttributes, RefObject } from 'react'
import { CalendarDays, SignalHigh, SignalLow, SignalMedium } from 'lucide-react'
import { parseQuickCapture } from '@/lib/workspace/quick-capture'
import { PRIORITY_LABEL, type Priority } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'
import { TagPill, tagTintClass } from './ui/bits'

const PRIORITY_ICON: Record<Priority, typeof SignalHigh> = {
  high: SignalHigh,
  medium: SignalMedium,
  low: SignalLow,
}

const PRIORITY_TONE: Record<Priority, string> = {
  high: 'text-priority-high',
  medium: 'text-priority-medium',
  low: 'text-priority-low',
}

interface QuickCaptureFieldProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'className'> {
  value: string
  onChange: (value: string) => void
  inputRef?: RefObject<HTMLInputElement | null>
  className?: string
  inputClassName?: string
  /** Show the token legend when nothing has been typed yet. */
  showHint?: boolean
}

/**
 * Text input with live natural-language token parsing. Recognised tokens render
 * as subtle preview pills under the field while the typed text keeps its raw
 * form until submit.
 */
export function QuickCaptureField({
  value,
  onChange,
  inputRef,
  className,
  inputClassName,
  showHint = false,
  ...props
}: QuickCaptureFieldProps) {
  const parsed = parseQuickCapture(value)

  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <input
        ref={inputRef}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete="off"
        spellCheck={false}
        className={cn('field', inputClassName)}
        {...props}
      />
      {parsed.tokens.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5" aria-live="polite">
          {parsed.tokens.map((token, index) => {
            if (token.kind === 'priority') {
              const priority = parsed.priority ?? 'medium'
              const Icon = PRIORITY_ICON[priority]
              return (
                <span
                  key={`${token.kind}-${token.start}-${index}`}
                  className={cn(
                    'inline-flex h-5 items-center gap-1 rounded-full border border-line bg-raised px-2 text-meta font-medium',
                    PRIORITY_TONE[priority],
                  )}
                >
                  <Icon className="size-3" aria-hidden="true" />
                  {PRIORITY_LABEL[priority]}
                </span>
              )
            }
            if (token.kind === 'due') {
              return (
                <span
                  key={`${token.kind}-${token.start}-${index}`}
                  className="inline-flex h-5 items-center gap-1 rounded-full border border-line bg-raised px-2 text-meta font-medium text-ink"
                >
                  <CalendarDays className="size-3 text-muted" aria-hidden="true" />
                  {token.label}
                </span>
              )
            }
            const tag = token.raw.replace(/^#+/, '').toLowerCase().slice(0, 24)
            return <TagPill key={`${token.kind}-${token.start}-${index}`} tag={tag} className={tagTintClass(tag)} />
          })}
        </div>
      ) : showHint ? (
        <p className="font-mono text-meta text-muted">
          {'Try '}
          <span className="text-ink">!high</span>
          {' · '}
          <span className="text-ink">@tomorrow</span>
          {' · '}
          <span className="text-ink">#infra</span>
        </p>
      ) : null}
    </div>
  )
}
