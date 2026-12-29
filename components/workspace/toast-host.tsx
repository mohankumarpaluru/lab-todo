'use client'

import { useEffect } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useFocus } from './focus/focus-provider'
import { useWorkspace, type Toast } from './workspace-provider'

function ToastItem({ toast }: { toast: Toast }) {
  const { dismissToast } = useWorkspace()

  useEffect(() => {
    const timer = setTimeout(() => dismissToast(toast.id), toast.duration)
    return () => clearTimeout(timer)
  }, [toast.id, toast.duration, dismissToast])

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 6, scale: 0.98, transition: { duration: 0.12 } }}
      transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
      className="pointer-events-auto relative max-w-[min(92vw,420px)] overflow-hidden rounded-card border border-line bg-surface text-ink shadow-pop"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-3 py-2 pl-3 pr-1.5">
        <div className="min-w-0">
          <p className={cn('text-ui font-medium', toast.tone === 'danger' ? 'text-danger' : 'text-ink')}>{toast.message}</p>
          {toast.detail ? <p className="font-mono text-meta tabular-nums text-muted">{toast.detail}</p> : null}
        </div>
        {toast.actionLabel && toast.onAction ? (
          <button
            type="button"
            onClick={() => {
              toast.onAction?.()
              dismissToast(toast.id)
            }}
            className="inline-flex h-7 shrink-0 items-center rounded-[6px] px-2 text-ui font-medium text-accent transition-colors duration-[120ms] hover:bg-accent-soft"
          >
            {toast.actionLabel}
          </button>
        ) : null}
        <button
          type="button"
          aria-label="Dismiss notification"
          onClick={() => dismissToast(toast.id)}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-[6px] text-muted transition-colors duration-[120ms] hover:bg-raised hover:text-ink"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      </div>
      {toast.actionLabel ? (
        <motion.div
          key={`${toast.id}-timer`}
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-[2px] origin-left bg-accent"
          initial={{ scaleX: 1 }}
          animate={{ scaleX: 0 }}
          transition={{ duration: toast.duration / 1000, ease: 'linear' }}
        />
      ) : null}
    </motion.div>
  )
}

export function ToastHost() {
  const { toasts, session } = useWorkspace()
  const { stageOpen } = useFocus()
  return (
    <div
      className={cn(
        'pointer-events-none fixed inset-x-0 z-[95] flex flex-col items-center gap-2 px-4',
        // Signed-in shells own the bottom edge with the focus dock (and undo bar); Tunnel Vision hides the dock.
        session && !stageOpen ? 'bottom-32' : 'bottom-4 sm:bottom-6',
      )}
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} />
        ))}
      </AnimatePresence>
    </div>
  )
}
