'use client'

import { motion } from 'motion/react'

const ANGLES = [0, 45, 90, 135, 180, 225, 270, 315]

/**
 * Architectural 8-tick radial completion burst matching the Braun / Teenage Engineering
 * hardware aesthetic. GPU-only (transform + opacity), zero confetti, respects accent
 * (monochrome ink in E-Ink Mono).
 */
export function TickBurst({ burstKey }: { burstKey: number }) {
  if (burstKey <= 0) return null
  return (
    <span
      key={burstKey}
      aria-hidden="true"
      className="tick-burst pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
    >
      {ANGLES.map((deg) => (
        <span
          key={deg}
          className="absolute left-0 top-0"
          style={{ transform: `rotate(${deg}deg)` }}
        >
          <motion.span
            initial={{ y: -9, opacity: 0.95, scaleY: 0.55 }}
            animate={{ y: -19, opacity: 0, scaleY: 1.05 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="block h-[5px] w-[1.5px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent"
          />
        </span>
      ))}
    </span>
  )
}
