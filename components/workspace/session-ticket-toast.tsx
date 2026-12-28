'use client'

import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { Check, Copy, X } from 'lucide-react'
import { formatDuration } from '@/lib/workspace/dates'
import { formatSessionTicketMarkdown, type SessionTicket } from '@/lib/workspace/focus-rhythm'

interface SessionTicketToastProps {
  ticket: SessionTicket
  onDismiss: () => void
}

export function SessionTicketToast({ ticket, onDismiss }: SessionTicketToastProps) {
  const [copied, setCopied] = useState(false)
  const [timeStr, setTimeStr] = useState('')

  useEffect(() => {
    const stamp = new Date(ticket.completedAt)
    setTimeStr(`${String(stamp.getHours()).padStart(2, '0')}:${String(stamp.getMinutes()).padStart(2, '0')}`)
  }, [ticket.completedAt])

  useEffect(() => {
    const id = window.setTimeout(onDismiss, 6000)
    return () => window.clearTimeout(id)
  }, [ticket.id, onDismiss])

  async function handleCopy() {
    const md = formatSessionTicketMarkdown(ticket)
    try {
      await navigator.clipboard.writeText(md)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = md
      ta.setAttribute('readonly', '')
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }

  return (
    <motion.div
      data-testid="session-ticket"
      initial={{ y: 20, opacity: 0, scaleY: 0.78 }}
      animate={{ y: 0, opacity: 1, scaleY: 1 }}
      exit={{ y: 14, opacity: 0, scaleY: 0.85, transition: { duration: 0.14 } }}
      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
      style={{ transformOrigin: 'bottom center' }}
      className="ticket-perforated animate-ticket-feed pointer-events-auto mb-2 w-[min(320px,calc(100vw-28px))] rounded-t-[10px] border border-b-0 border-line-strong bg-surface px-3.5 pb-3 pt-2.5 font-mono shadow-modal"
    >
      <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.14em] text-dim">
        <span>{ticket.kind === 'focus_block' ? 'Focus Receipt' : 'Completion Ticket'}</span>
        <div className="flex items-center gap-2">
          <span className="tabular-nums">{ticket.code}</span>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss session ticket"
            className="text-muted transition-colors hover:text-ink"
          >
            <X className="size-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="my-2 border-t border-dashed border-line" />

      <div className="truncate font-sans text-[13px] font-medium leading-snug text-ink">{ticket.taskTitle}</div>

      <div className="mt-1.5 flex items-center justify-between text-[11px] tabular-nums text-muted">
        <span className="max-w-[140px] truncate">{ticket.boardTitle}</span>
        <span>
          {ticket.durationSeconds > 0 ? `${formatDuration(ticket.durationSeconds)} · ` : ''}
          {timeStr}
        </span>
      </div>

      <div className="mt-2.5 flex items-center justify-between border-t border-dashed border-line pt-2">
        <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-break-accent">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-break-accent" />
          Logged
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="lab-press inline-flex items-center gap-1 rounded-[5px] border border-line bg-recessed px-2 py-0.5 text-[11px] text-ink hover:border-accent/60"
        >
          {copied ? (
            <>
              <Check className="size-3 text-break-accent" aria-hidden="true" />
              Copied
            </>
          ) : (
            <>
              <Copy className="size-3 text-muted" aria-hidden="true" />
              Copy MD
            </>
          )}
        </button>
      </div>
    </motion.div>
  )
}
