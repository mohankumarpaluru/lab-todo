'use client'

import { AnimatePresence, motion } from 'motion/react'

export interface KeycapEchoEvent {
  id: number
  keyLabel: string
  actionLabel: string
}

export function KeycapEchoHud({ event }: { event: KeycapEchoEvent | null }) {
  return (
    <div
      className="pointer-events-none fixed bottom-4 left-4 z-[65] hidden items-center sm:flex"
      aria-live="polite"
    >
      <AnimatePresence mode="wait">
        {event ? (
          <motion.div
            key={event.id}
            data-testid="keycap-echo-hud"
            initial={{ opacity: 0, y: 8, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 520, damping: 32 }}
            className="card-specular inline-flex items-center gap-2 rounded-[9px] border border-line-strong bg-dock px-2.5 py-1.5"
          >
            <kbd className="inline-flex min-w-[22px] items-center justify-center rounded-[5px] border border-line-strong bg-raised px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-none text-ink">
              {event.keyLabel}
            </kbd>
            <span className="whitespace-nowrap font-mono text-[11px] text-muted">{event.actionLabel}</span>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}
