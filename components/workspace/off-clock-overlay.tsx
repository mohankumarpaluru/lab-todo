'use client'

import { AnimatePresence, motion } from 'motion/react'
import { MoonStar, Sun } from 'lucide-react'
import { formatDuration } from '@/lib/workspace/dates'
import type { ShutdownReceiptData } from '@/lib/workspace/focus-rhythm'
import { BrandWordmark } from './brand-mark'
import { DotSpotlight } from './ui/dot-spotlight'

interface OffClockOverlayProps {
  open: boolean
  receipt: ShutdownReceiptData | null
  tomorrowIntent: string
  onDismiss: () => void
}

export function OffClockOverlay({ open, receipt, tomorrowIntent, onDismiss }: OffClockOverlayProps) {
  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Off the Clock"
          data-testid="off-clock-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.24 }}
          className="lab-canvas-bg fixed inset-0 z-[84] flex items-center justify-center overflow-hidden bg-canvas/95 px-6 backdrop-blur-[4px]"
        >
          <DotSpotlight />
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
            className="relative z-10 w-full max-w-[440px] text-center"
          >
            <div className="relative mx-auto mb-5 inline-flex size-11 items-center justify-center rounded-full border border-line-strong bg-surface text-accent">
              <span aria-hidden="true" className="dial-halo pointer-events-none absolute -inset-3 rounded-full" />
              <MoonStar className="relative z-10 size-5" aria-hidden="true" />
            </div>

            <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-dim">
              {receipt ? `${receipt.dateIso} · ${receipt.closedAtTime} · ${receipt.receiptCode}` : <BrandWordmark size="sm" className="normal-case tracking-[-0.02em]" />}
            </div>

            <h2 className="mt-2.5 text-[24px] font-semibold tracking-tight text-ink text-balance">
              Off the Clock — Ready for Tomorrow
            </h2>

            {receipt ? (
              <div className="mt-5 inline-flex items-center gap-4 rounded-[10px] border border-line bg-surface px-4 py-2 font-mono text-[12px] tabular-nums text-muted">
                <span>
                  <strong className="text-ink">{receipt.completedTasks.length}</strong> done
                </span>
                <span className="h-3 w-px bg-line" aria-hidden="true" />
                <span>
                  <strong className="text-accent">{formatDuration(receipt.totalFocusSeconds)}</strong> focused
                </span>
                <span className="h-3 w-px bg-line" aria-hidden="true" />
                <span>
                  <strong className="text-ink">{receipt.completedPomodoros}</strong> pomos
                </span>
              </div>
            ) : null}

            {tomorrowIntent.trim() ? (
              <div className="mt-6 border-t border-line pt-5">
                <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-dim">
                  Waiting for you tomorrow
                </div>
                <p className="mt-1.5 text-[15px] italic leading-relaxed text-ink">
                  “{tomorrowIntent.trim()}”
                </p>
              </div>
            ) : null}

            <button
              type="button"
              onClick={onDismiss}
              data-testid="resume-workspace-btn"
              className="lab-press mt-8 inline-flex h-9 items-center gap-1.5 rounded-[9px] border border-line-strong bg-surface px-4 text-[12px] font-medium text-ink hover:border-accent/60"
            >
              <Sun className="size-3.5 text-accent" aria-hidden="true" />
              Return to workspace
            </button>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}
