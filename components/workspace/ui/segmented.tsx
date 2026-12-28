'use client'

import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

interface SegmentedOption<T extends string> {
  value: T
  label: string
  icon?: LucideIcon
}

interface SegmentedProps<T extends string> {
  options: SegmentedOption<T>[]
  value: T
  onChange: (value: T) => void
  ariaLabel: string
  className?: string
  size?: 'sm' | 'md'
}

export function Segmented<T extends string>({ options, value, onChange, ariaLabel, className, size = 'md' }: SegmentedProps<T>) {
  const index = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  )
  const count = options.length
  const inset = 3
  const gap = 2

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn('relative inline-grid rounded-card border border-line bg-surface p-[3px]', className)}
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))`, columnGap: gap }}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-[3px] top-[3px] left-[3px] rounded-[6px] bg-raised transition-transform duration-200 ease-[cubic-bezier(0.2,0,0,1)]"
        style={{
          width: `calc((100% - ${inset * 2}px - ${gap * (count - 1)}px) / ${count})`,
          transform: `translateX(calc(${index} * (100% + ${gap}px)))`,
        }}
      />
      {options.map((option) => {
        const active = option.value === value
        const Icon = option.icon
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={cn(
              'relative z-[1] inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] font-medium transition-colors duration-[120ms]',
              size === 'sm' ? 'h-7 px-2.5 text-meta' : 'h-7 px-3 text-ui',
              active ? 'text-ink' : 'text-muted hover:text-ink',
            )}
          >
            {Icon ? <Icon className="size-3.5" aria-hidden="true" /> : null}
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
