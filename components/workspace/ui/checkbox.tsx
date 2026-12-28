'use client'

import { useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { cn } from '@/lib/utils'
import { TickBurst } from './tick-burst'

interface TaskCheckboxProps {
  checked: boolean
  onToggle: () => void
  label: string
  disabled?: boolean
  className?: string
}

/** The signature completion control: a drawn tick inside a quiet rounded square. */
export function TaskCheckbox({ checked, onToggle, label, disabled = false, className }: TaskCheckboxProps) {
  const [pulseId, setPulseId] = useState(0)
  const previousChecked = useRef(checked)

  useEffect(() => {
    if (checked && !previousChecked.current) setPulseId((id) => id + 1)
    previousChecked.current = checked
  }, [checked])

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation()
        onToggle()
      }}
      onPointerDown={(event) => event.stopPropagation()}
      className={cn(
        'relative inline-flex size-4 shrink-0 items-center justify-center rounded-[5px] border transition-[background-color,border-color,transform] duration-[150ms] active:scale-90 disabled:pointer-events-none',
        checked ? 'border-accent bg-accent text-on-accent' : 'border-line-strong bg-transparent hover:border-accent',
        disabled && 'opacity-55',
        className,
      )}
    >
      {pulseId > 0 && checked ? (
        <>
          <span key={pulseId} aria-hidden="true" className="checkbox-pulse pointer-events-none absolute inset-0 rounded-[5px]" />
          <TickBurst burstKey={pulseId} />
        </>
      ) : null}
      <svg viewBox="0 0 12 12" className="size-3" fill="none" aria-hidden="true">
        <motion.path
          d="M2.4 6.2 4.9 8.6 9.6 3.4"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={false}
          animate={{ pathLength: checked ? 1 : 0, opacity: checked ? 1 : 0 }}
          transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
        />
      </svg>
    </button>
  )
}
