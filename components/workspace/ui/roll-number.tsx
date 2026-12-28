'use client'

import { motion } from 'motion/react'
import { cn } from '@/lib/utils'

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]

function RollDigit({ value }: { value: number }) {
  return (
    <span
      aria-hidden="true"
      className="relative inline-block h-[1em] w-[1ch] shrink-0 overflow-hidden align-baseline leading-[1em]"
    >
      <motion.span
        className="absolute inset-x-0 top-0 flex flex-col items-center"
        initial={false}
        animate={{ y: `${-value}em` }}
        transition={{ type: 'spring', stiffness: 460, damping: 36, mass: 0.6 }}
      >
        {DIGITS.map((digit) => (
          <span key={digit} className="block h-[1em] w-full text-center leading-[1em]">
            {digit}
          </span>
        ))}
      </motion.span>
    </span>
  )
}

interface RollNumberProps {
  value: number | string
  suffix?: string
  className?: string
}

/**
 * Compact masked rolling-digit readout for integer counters, percentages,
 * SLOTS meters, and thermal receipt totals.
 */
export function RollNumber({ value, suffix = '', className }: RollNumberProps) {
  const str = `${value}${suffix}`
  return (
    <span
      aria-label={str}
      className={cn('inline-flex items-center font-mono-display tabular-nums leading-none', className)}
    >
      {Array.from(str).map((ch, idx) =>
        ch >= '0' && ch <= '9' ? (
          <RollDigit key={`${idx}-${str.length}`} value={Number(ch)} />
        ) : (
          <span key={`sep-${idx}`} aria-hidden="true" className="inline-block h-[1em] leading-[1em]">
            {ch}
          </span>
        ),
      )}
    </span>
  )
}
