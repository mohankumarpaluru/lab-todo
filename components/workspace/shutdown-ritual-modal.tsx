'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Archive, ArrowRight, CalendarArrowUp, Check, Copy, MoonStar, Sunset, X } from 'lucide-react'
import { accentDotClass } from '@/lib/workspace/accents'
import { formatDuration, todayISO } from '@/lib/workspace/dates'
import {
  formatShutdownReceiptMarkdown,
  getTomorrowIso,
  type ShutdownReceiptData,
} from '@/lib/workspace/focus-rhythm'
import { cn } from '@/lib/utils'
import { Kbd } from './ui/bits'
import { RollNumber } from './ui/roll-number'
import { useScrollLock } from './ui/dialog'
import { useWorkspace } from './workspace-provider'

type RitualStep = 0 | 1 | 2

const BARCODE_WIDTHS = [2, 1, 3, 1, 2, 1, 1, 3, 2, 1, 2, 1, 3, 1, 1, 2, 3, 1, 2, 1, 1, 3, 2, 1, 2, 2, 1, 3]

export function ShutdownRitualModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const {
    today,
    updateTask,
    toggleTodayFocus,
    setTaskCompletedAnywhere,
    tomorrowIntent,
    setTomorrowIntent,
    clockOut,
    pushToast,
  } = useWorkspace()

  const [step, setStep] = useState<RitualStep>(0)
  const [intentDraft, setIntentDraft] = useState('')
  const [rolledKeys, setRolledKeys] = useState<string[]>([])
  const [rolledTomorrowCount, setRolledTomorrowCount] = useState(0)
  const [rolledBacklogCount, setRolledBacklogCount] = useState(0)
  const [copied, setCopied] = useState(false)
  const [receiptCode, setReceiptCode] = useState('EOD-0000-00')
  const [closedAtTime, setClosedAtTime] = useState('18:00')
  const [tomorrowIso, setTomorrowIso] = useState('')
  const intentInputRef = useRef<HTMLInputElement>(null)

  useScrollLock(open)

  // Strictly only editable open Today tasks appear in Step 0 rollover (viewers skip straight to Intent!).
  const openEditableToday = useMemo(
    () => (today?.tasks ?? []).filter((task) => !task.completed && task.editable),
    [today?.tasks],
  )

  const remaining = useMemo(
    () => openEditableToday.filter((task) => !rolledKeys.includes(`${task.boardId}:${task.id}`)),
    [openEditableToday, rolledKeys],
  )
  const activeTask = remaining[0] ?? null

  useEffect(() => {
    if (!open) return
    const now = new Date()
    const hh = String(now.getHours()).padStart(2, '0')
    const mm = String(now.getMinutes()).padStart(2, '0')
    const doneCount = today?.completedToday.length ?? 0
    const suffix = String((now.getMinutes() * 7 + doneCount * 13) % 97).padStart(2, '0')
    setTomorrowIso(getTomorrowIso(now))
    setClosedAtTime(`${hh}:${mm}`)
    setReceiptCode(`EOD-${hh}${mm}-${suffix}`)
    setIntentDraft(tomorrowIntent)
    setRolledKeys([])
    setRolledTomorrowCount(0)
    setRolledBacklogCount(0)
    setCopied(false)
    setStep(openEditableToday.length > 0 ? 0 : 1)
    // Snapshot initial state only on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (open && step === 1) {
      const id = window.setTimeout(() => intentInputRef.current?.focus(), 60)
      return () => window.clearTimeout(id)
    }
  }, [open, step])

  const receiptData = useMemo<ShutdownReceiptData>(
    () => ({
      dateIso: today?.day ?? todayISO(),
      closedAtTime,
      receiptCode,
      completedTasks: (today?.completedToday ?? []).map((task) => ({
        title: task.title,
        boardTitle: task.boardTitle,
        timeSpentSeconds: task.timeSpentSeconds,
      })),
      totalFocusSeconds: today?.focus.seconds ?? 0,
      completedPomodoros: today?.focus.pomodoros ?? 0,
      tomorrowIntent: intentDraft.trim(),
    }),
    [today, closedAtTime, receiptCode, intentDraft],
  )

  async function handleTomorrow() {
    if (!activeTask) return
    const key = `${activeTask.boardId}:${activeTask.id}`
    const targetDate = tomorrowIso || getTomorrowIso()
    setRolledKeys((prev) => [...prev, key])
    setRolledTomorrowCount((c) => c + 1)
    await updateTask(activeTask.boardId, activeTask.id, { dueDate: targetDate })
    if (!activeTask.isTodayFocus) {
      await toggleTodayFocus(activeTask.boardId, activeTask.id, true)
    }
  }

  async function handleBacklog() {
    if (!activeTask) return
    const key = `${activeTask.boardId}:${activeTask.id}`
    setRolledKeys((prev) => [...prev, key])
    setRolledBacklogCount((c) => c + 1)
    if (activeTask.isTodayFocus) {
      await toggleTodayFocus(activeTask.boardId, activeTask.id, false)
    }
    await updateTask(activeTask.boardId, activeTask.id, { dueDate: null })
  }

  async function handleDone() {
    if (!activeTask) return
    const key = `${activeTask.boardId}:${activeTask.id}`
    setRolledKeys((prev) => [...prev, key])
    await setTaskCompletedAnywhere(activeTask.boardId, activeTask.id, true)
  }

  async function handleCopyReceipt() {
    const md = formatShutdownReceiptMarkdown(receiptData)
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
    pushToast({ message: 'Shutdown standup copied.' })
    window.setTimeout(() => setCopied(false), 1800)
  }

  function advanceToReceipt() {
    setTomorrowIntent(intentDraft.trim())
    setStep(2)
  }

  useEffect(() => {
    if (!open) return
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null
      const typing =
        !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')

      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }

      if (step === 0 && !typing) {
        const key = event.key.toLowerCase()
        if (activeTask) {
          if (key === 't' || key === '1') {
            event.preventDefault()
            void handleTomorrow()
            return
          }
          if (key === 'b' || key === '2') {
            event.preventDefault()
            void handleBacklog()
            return
          }
          if (key === 'd' || key === '3') {
            event.preventDefault()
            void handleDone()
            return
          }
        }
        if (event.key === 'Enter') {
          event.preventDefault()
          setStep(1)
        }
      } else if (step === 2 && !typing) {
        if (event.key.toLowerCase() === 'c') {
          event.preventDefault()
          void handleCopyReceipt()
        } else if (event.key === 'Enter') {
          event.preventDefault()
          setTomorrowIntent(intentDraft.trim())
          clockOut(receiptData)
        }
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  })

  const steps: Array<{ idx: RitualStep; label: string }> = [
    { idx: 0, label: '01 Rollover' },
    { idx: 1, label: '02 Intent' },
    { idx: 2, label: '03 Receipt' },
  ]

  return (
    <AnimatePresence>
      {open ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="End-of-Day Shutdown Ritual"
          className="fixed inset-0 z-[80] flex items-center justify-center px-4 py-6"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-canvas/94 backdrop-blur-md"
            aria-hidden="true"
            onClick={onClose}
          />

          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98, transition: { duration: 0.14 } }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="relative flex w-full max-w-[490px] flex-col gap-4"
          >
            {/* Unboxed minimal header matching Triage */}
            <div className="w-full">
              <div className="mb-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Sunset className="size-4 text-accent" aria-hidden="true" />
                  <div className="flex flex-col">
                    <span className="text-[14px] font-semibold tracking-tight text-ink">
                      Shutdown Ritual
                    </span>
                    <div className="mt-0.5 flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider">
                      {steps.map((s) => (
                        <button
                          key={s.idx}
                          type="button"
                          onClick={() => {
                            if (s.idx === 0 && openEditableToday.length === 0) return
                            setStep(s.idx)
                          }}
                          className={cn(
                            'transition-colors',
                            step === s.idx ? 'font-semibold text-accent' : 'text-dim hover:text-muted',
                          )}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close shutdown ritual"
                  className="lab-press inline-flex size-8 items-center justify-center rounded-[8px] border border-line bg-surface text-muted transition-colors hover:border-line-strong hover:text-ink"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
              <div className="h-[3px] w-full overflow-hidden rounded-full bg-raised" aria-hidden="true">
                <motion.div
                  className="h-full rounded-full bg-accent"
                  initial={false}
                  animate={{ width: `${((step + 1) / 3) * 100}%` }}
                  transition={{ type: 'spring', stiffness: 320, damping: 32 }}
                />
              </div>
            </div>

            {/* Step 01: Rollover */}
            {step === 0 ? (
              <div className="rounded-[14px] border border-line-strong bg-surface p-5 shadow-modal">
                {activeTask ? (
                  <>
                    <div className="flex items-center justify-between font-mono text-[11px] text-dim">
                      <span className="inline-flex items-center gap-1.5">
                        <span className={cn('size-2 rounded-full', accentDotClass(activeTask.boardAccent))} />
                        {activeTask.boardTitle}
                      </span>
                      <span className="tabular-nums">{remaining.length} left</span>
                    </div>

                    <h3 className="mt-4 text-[19px] font-semibold leading-snug text-ink text-balance">
                      {activeTask.title}
                    </h3>

                    <div className="mt-6 grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => void handleTomorrow()}
                        className="lab-press flex flex-col items-center gap-1.5 rounded-[10px] border border-accent/40 bg-accent-soft px-3 py-3 text-[12px] font-medium text-ink hover:border-accent"
                      >
                        <CalendarArrowUp className="size-4 text-accent" aria-hidden="true" />
                        <span>Tomorrow</span>
                        <Kbd>T</Kbd>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleBacklog()}
                        className="lab-press flex flex-col items-center gap-1.5 rounded-[10px] border border-line bg-recessed px-3 py-3 text-[12px] font-medium text-ink hover:border-line-strong"
                      >
                        <Archive className="size-4 text-muted" aria-hidden="true" />
                        <span>Backlog</span>
                        <Kbd>B</Kbd>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDone()}
                        className="lab-press flex flex-col items-center gap-1.5 rounded-[10px] border border-line bg-recessed px-3 py-3 text-[12px] font-medium text-ink hover:border-break-accent/60"
                      >
                        <Check className="size-4 text-break-accent" aria-hidden="true" />
                        <span>Done</span>
                        <Kbd>D</Kbd>
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="py-4 text-center">
                    <p className="text-title font-semibold text-ink">Rollover complete.</p>
                    <p className="mt-1 font-mono text-[12px] text-muted">
                      {rolledTomorrowCount} tomorrow · {rolledBacklogCount} backlog
                    </p>
                  </div>
                )}

                <div className="mt-5 flex items-center justify-end border-t border-line pt-3">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="lab-press inline-flex h-8 items-center gap-1.5 rounded-[8px] bg-accent px-3 text-[12px] font-medium text-on-accent"
                  >
                    Next: Intent
                    <ArrowRight className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ) : null}

            {/* Step 02: Tomorrow's #1 Intent */}
            {step === 1 ? (
              <div className="rounded-[14px] border border-line-strong bg-surface p-6 shadow-modal">
                <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-dim">
                  Tomorrow’s #1 Intent
                </span>
                <h3 className="mt-2 text-[19px] font-semibold tracking-tight text-ink">
                  What is the single thing that matters most tomorrow?
                </h3>

                <form
                  onSubmit={(event) => {
                    event.preventDefault()
                    advanceToReceipt()
                  }}
                  className="mt-5 flex flex-col gap-5"
                >
                  <input
                    ref={intentInputRef}
                    value={intentDraft}
                    onChange={(event) => setIntentDraft(event.target.value)}
                    placeholder="e.g. Ship connection pool retry fix and review PR #42"
                    aria-label="Tomorrow's #1 Intent"
                    maxLength={140}
                    className="no-focus-ring w-full border-b-2 border-line-strong bg-transparent pb-2 text-[15px] text-ink placeholder:text-dim focus:border-accent"
                  />
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] text-dim">Stored locally · pinned inside Today</span>
                    <button
                      type="submit"
                      className="lab-press inline-flex h-8 items-center gap-1.5 rounded-[8px] bg-accent px-3.5 text-[12px] font-medium text-on-accent"
                    >
                      Print Receipt
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </form>
              </div>
            ) : null}

            {/* Step 03: Perforated Thermal Receipt */}
            {step === 2 ? (
              <div className="flex flex-col items-center gap-5 pt-2">
                <div className="ticket-perforated-both animate-receipt-feed w-full max-w-[390px] border-x border-line-strong bg-surface px-6 py-6 font-mono text-ink shadow-modal">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="text-[12px] font-semibold tracking-tight">lab / todo</div>
                      <div className="text-[10px] uppercase tracking-[0.16em] text-dim">Daily Closeout Receipt</div>
                    </div>
                    <div className="text-right text-[11px] tabular-nums text-muted">
                      <div>{receiptData.dateIso}</div>
                      <div>{receiptData.closedAtTime}</div>
                    </div>
                  </div>

                  <div className="my-4 border-t border-dashed border-line-strong" />

                  <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-dim">Done</div>
                      <div className="mt-0.5 text-[18px] font-semibold text-ink">
                        <RollNumber value={receiptData.completedTasks.length} />
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-dim">Focus</div>
                      <div className="mt-0.5 text-[18px] font-semibold text-accent">
                        <RollNumber value={formatDuration(receiptData.totalFocusSeconds)} />
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-dim">Pomos</div>
                      <div className="mt-0.5 text-[18px] font-semibold text-ink">
                        <RollNumber value={receiptData.completedPomodoros} />
                      </div>
                    </div>
                  </div>

                  {receiptData.completedTasks.length > 0 ? (
                    <>
                      <div className="my-4 border-t border-dashed border-line" />
                      <ul className="max-h-[120px] space-y-1.5 overflow-y-auto text-[11px]">
                        {receiptData.completedTasks.map((task, idx) => (
                          <li key={idx} className="flex items-start justify-between gap-2">
                            <span className="min-w-0 truncate">
                              <span className="mr-1.5 text-break-accent">✓</span>
                              {task.title}
                            </span>
                            {task.timeSpentSeconds ? (
                              <span className="shrink-0 tabular-nums text-dim">
                                {formatDuration(task.timeSpentSeconds)}
                              </span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : null}

                  {receiptData.tomorrowIntent ? (
                    <>
                      <div className="my-4 border-t border-dashed border-line" />
                      <div className="text-[10px] uppercase tracking-[0.14em] text-dim">Tomorrow’s #1 Intent</div>
                      <p className="mt-1 font-sans text-[13px] italic leading-snug text-ink">
                        “{receiptData.tomorrowIntent}”
                      </p>
                    </>
                  ) : null}

                  <div className="my-4 border-t border-dashed border-line-strong" />

                  {/* Decorative thermal barcode */}
                  <div className="flex flex-col items-center gap-1.5">
                    <div className="flex h-7 items-stretch gap-[2px]" aria-hidden="true">
                      {BARCODE_WIDTHS.map((w, idx) => (
                        <motion.span
                          key={idx}
                          initial={{ opacity: 0, scaleY: 0.4 }}
                          animate={{ opacity: idx % 3 === 0 ? 0.9 : 0.65, scaleY: 1 }}
                          transition={{ duration: 0.22, delay: 0.24 + idx * 0.012, ease: [0.22, 1, 0.36, 1] }}
                          className="origin-top bg-ink"
                          style={{ width: w }}
                        />
                      ))}
                    </div>
                    <span className="font-mono-display text-[10px] tracking-[0.2em] text-dim">{receiptData.receiptCode}</span>
                  </div>
                </div>

                <div className="flex w-full max-w-[390px] items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyReceipt()}
                    className="lab-press inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[9px] border border-line-strong bg-surface px-3 text-[12px] font-medium text-ink hover:border-accent/60"
                  >
                    {copied ? <Check className="size-3.5 text-break-accent" aria-hidden="true" /> : <Copy className="size-3.5 text-muted" aria-hidden="true" />}
                    {copied ? 'Copied' : 'Copy Markdown'}
                    <Kbd className="ml-0.5">C</Kbd>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTomorrowIntent(intentDraft.trim())
                      clockOut(receiptData)
                    }}
                    className="lab-press inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[9px] bg-accent px-3 text-[12px] font-medium text-on-accent"
                  >
                    <MoonStar className="size-3.5" aria-hidden="true" />
                    Clock Out
                    <Kbd className="ml-0.5 border-transparent bg-black/15 text-on-accent">↵</Kbd>
                  </button>
                </div>
              </div>
            ) : null}
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  )
}
