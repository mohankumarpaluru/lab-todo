'use client'

import { Fragment } from 'react'
import { motion } from 'motion/react'
import { cn } from '@/lib/utils'

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]

/**
 * Rolling mechanical digit column. Each glyph lives in a strict 1em-tall
 * overflow-hidden window, so the incoming and outgoing digits never overlap
 * mid-roll.
 */
function OdometerDigit({ value }: { value: number }) {
  return (
    <span
      aria-hidden="true"
      className="relative inline-block h-[1em] w-[1ch] shrink-0 overflow-hidden align-baseline leading-[1em]"
    >
      <motion.span
        className="absolute inset-x-0 top-0 flex flex-col items-center"
        initial={false}
        animate={{ y: `${-value}em` }}
        transition={{ type: 'spring', stiffness: 520, damping: 40, mass: 0.55 }}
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

interface OdometerProps {
  /** Clock string such as `24:59` or `1:05:00`. Colons stay fixed between digit groups. */
  value: string
  className?: string
}

export function Odometer({ value, className }: OdometerProps) {
  const groups = value.split(':')
  return (
    <span
      role="timer"
      aria-label={value}
      className={cn('inline-flex items-center font-mono-display tabular-nums leading-none', className)}
    >
      {groups.map((group, groupIndex) => (
        <Fragment key={groupIndex}>
          {groupIndex > 0 ? (
            <span
              aria-hidden="true"
              className="mx-1 inline-flex h-[1em] w-[0.45em] shrink-0 items-center justify-center leading-[1em] opacity-70"
            >
              :
            </span>
          ) : null}
          <span className="inline-flex items-center">
            {Array.from(group).map((character, index) =>
              character >= '0' && character <= '9' ? (
                <OdometerDigit key={index} value={Number(character)} />
              ) : (
                <span key={index} className="inline-block h-[1em] w-[0.5ch] text-center leading-[1em] opacity-70">
                  {character}
                </span>
              ),
            )}
          </span>
        </Fragment>
      ))}
    </span>
  )
}
