'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowDown, ArrowUp, ArrowUpToLine, Check, X } from 'lucide-react'
import { columnStatusDotClass } from '@/lib/workspace/accents'
import {
  buildMoveSheetHistoryState,
  computeMoveTarget,
  isActiveMoveSheetState,
  type MobileMoveAction,
} from '@/lib/workspace/mobile-accordion'
import type { Column, Task } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'
import { useScrollLock } from './ui/dialog'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

interface MobileMoveSheetProps {
  task: Task | null
  allTasks: Task[]
  columns: Column[]
  filtersActive: boolean
  onSelect: (task: Task, action: MobileMoveAction) => void
  onDismiss: () => void
}

export function MobileMoveSheet({
  task,
  allTasks,
  columns,
  filtersActive,
  onSelect,
  onDismiss,
}: MobileMoveSheetProps) {
  const open = task !== null
  const [mounted, setMounted] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const onDismissRef = useRef(onDismiss)
  onDismissRef.current = onDismiss

  const activeTokenRef = useRef<string | null>(null)
  const closedByHistoryRef = useRef(false)
  const pendingBackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    setMounted(true)
  }, [])

  useScrollLock(open)

  // StrictMode-safe history entry preserving existing Next.js history.state fields.
  useEffect(() => {
    if (!open || typeof window === 'undefined') return

    if (pendingBackTimerRef.current !== null) {
      clearTimeout(pendingBackTimerRef.current)
      pendingBackTimerRef.current = null
    }

    let token = activeTokenRef.current
    if (!token || !isActiveMoveSheetState(window.history.state, token)) {
      token = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      activeTokenRef.current = token
      closedByHistoryRef.current = false
      try {
        window.history.pushState(buildMoveSheetHistoryState(window.history.state, token), '')
      } catch {
        // Ignore history restrictions in sandboxed environments.
      }
    }

    const activeToken = token
    const handlePopState = (event: PopStateEvent) => {
      if (!isActiveMoveSheetState(event.state, activeToken)) {
        closedByHistoryRef.current = true
        activeTokenRef.current = null
        onDismissRef.current()
      }
    }

    window.addEventListener('popstate', handlePopState)
    return () => {
      window.removeEventListener('popstate', handlePopState)
      // Defer back() one macrotask so React StrictMode's immediate re-mount cancels it cleanly.
      pendingBackTimerRef.current = setTimeout(() => {
        pendingBackTimerRef.current = null
        const stillSameToken = activeTokenRef.current === activeToken
        if (stillSameToken && !closedByHistoryRef.current && isActiveMoveSheetState(window.history.state, activeToken)) {
          activeTokenRef.current = null
          try {
            window.history.back()
          } catch {
            // Ignore history restrictions.
          }
        } else if (stillSameToken) {
          activeTokenRef.current = null
        }
      }, 0)
    }
  }, [open])

  // Focus trap + Escape dismissal (focus restoration is orchestrated by parent so moves & dismiss never race).
  useEffect(() => {
    if (!open) return
    const panel = panelRef.current
    if (!panel) return

    const focusables = () =>
      Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (element) => element.tabIndex !== -1 && element.getAttribute('aria-hidden') !== 'true',
      )

    const frame = requestAnimationFrame(() => {
      ;(focusables()[0] ?? panel).focus({ preventScroll: true })
    })

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onDismissRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const items = focusables()
      if (items.length === 0) {
        event.preventDefault()
        panel.focus({ preventScroll: true })
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (event.shiftKey && (active === first || active === panel || !panel.contains(active))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  if (!mounted) return null

  const currentColumn = task ? columns.find((col) => col.id === task.columnId) ?? null : null
  const currentColumnCount = task ? allTasks.filter((item) => item.columnId === task.columnId).length : 0
  const showReorder = currentColumnCount > 1

  const topTarget = task && !filtersActive ? computeMoveTarget(allTasks, task.id, { type: 'top' }) : null
  const upTarget = task && !filtersActive ? computeMoveTarget(allTasks, task.id, { type: 'up' }) : null
  const downTarget = task && !filtersActive ? computeMoveTarget(allTasks, task.id, { type: 'down' }) : null

  return createPortal(
    <AnimatePresence>
      {task ? (
        <div className="fixed inset-0 z-[80] flex items-end justify-center md:hidden">
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14 } }}
            transition={{ duration: 0.18 }}
            onClick={onDismiss}
            className="eink-opaque absolute inset-0 bg-scrim backdrop-blur-[2px]"
          />

          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            data-mobile-move-sheet="true"
            initial={{ y: '100%', opacity: 0.92 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0.92, transition: { duration: 0.16, ease: [0.4, 0, 1, 1] } }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-[1] flex max-h-[82dvh] w-full flex-col overflow-hidden rounded-t-[16px] border-x border-t border-line-strong bg-surface pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-modal outline-none"
          >
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-2.5">
              <div className="min-w-0">
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-dim">Move task</p>
                <h2 id={titleId} className="truncate text-[15px] font-semibold text-ink">
                  {task.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Close move sheet"
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-[10px] text-muted transition-colors hover:bg-raised hover:text-ink"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="scroll-thin overflow-y-auto px-3 pt-3">
              <div className="px-1 pb-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-dim">
                Column
              </div>
              <ul className="flex flex-col gap-1">
                {columns.map((column) => {
                  const isCurrent = column.id === task.columnId
                  const count = allTasks.filter((item) => item.columnId === column.id).length
                  return (
                    <li key={column.id}>
                      <button
                        type="button"
                        disabled={isCurrent}
                        aria-current={isCurrent ? 'true' : undefined}
                        onClick={() => onSelect(task, { type: 'column', columnId: column.id })}
                        className={cn(
                          'flex min-h-[44px] w-full items-center gap-2.5 rounded-[10px] border px-3 text-left text-[14px] font-medium transition-colors',
                          isCurrent
                            ? 'cursor-default border-line-strong bg-raised text-ink'
                            : 'border-line bg-canvas/50 text-ink hover:border-line-strong hover:bg-raised/70',
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className={cn('size-2 shrink-0 rounded-full', columnStatusDotClass(column))}
                        />
                        <span className="min-w-0 flex-1 truncate">{column.title}</span>
                        <span className="shrink-0 font-mono text-[11px] tabular-nums text-dim">{count}</span>
                        {isCurrent ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-[5px] border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">
                            <Check className="size-3 text-accent" aria-hidden="true" />
                            Current
                          </span>
                        ) : null}
                      </button>
                    </li>
                  )
                })}
              </ul>

              {showReorder ? (
                <div className="mt-4 border-t border-line pt-3">
                  <div className="px-1 pb-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-dim">
                    Reorder in {currentColumn?.title ?? 'column'}
                  </div>
                  {filtersActive ? (
                    <p className="px-1 pb-2 text-[12px] text-muted">
                      Reorder is disabled while filters are active. Clear filters to change order within this column.
                    </p>
                  ) : null}
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      disabled={!topTarget}
                      onClick={() => onSelect(task, { type: 'top' })}
                      className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-[10px] border border-line bg-canvas/50 px-2 py-1.5 text-[12px] font-medium text-ink transition-colors hover:border-line-strong hover:bg-raised disabled:cursor-default disabled:opacity-40"
                    >
                      <ArrowUpToLine className="size-4 text-muted" aria-hidden="true" />
                      <span>Move to top</span>
                    </button>
                    <button
                      type="button"
                      disabled={!upTarget}
                      onClick={() => onSelect(task, { type: 'up' })}
                      className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-[10px] border border-line bg-canvas/50 px-2 py-1.5 text-[12px] font-medium text-ink transition-colors hover:border-line-strong hover:bg-raised disabled:cursor-default disabled:opacity-40"
                    >
                      <ArrowUp className="size-4 text-muted" aria-hidden="true" />
                      <span>Move up</span>
                    </button>
                    <button
                      type="button"
                      disabled={!downTarget}
                      onClick={() => onSelect(task, { type: 'down' })}
                      className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-[10px] border border-line bg-canvas/50 px-2 py-1.5 text-[12px] font-medium text-ink transition-colors hover:border-line-strong hover:bg-raised disabled:cursor-default disabled:opacity-40"
                    >
                      <ArrowDown className="size-4 text-muted" aria-hidden="true" />
                      <span>Move down</span>
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body,
  )
}
