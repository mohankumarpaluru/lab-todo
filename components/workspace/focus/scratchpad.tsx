'use client'

import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowRight } from 'lucide-react'

const STORAGE_KEY = 'lab-todo:scratchpad'

interface ScratchpadProps {
  /** Creates a real task for the line; resolves with the destination column name or null. */
  onPromote: (title: string) => Promise<string | null>
  /** False for readers with no editable board: lines stay local and the → Task action is hidden. */
  canPromote: boolean
}

function readLines(raw: string | null): string[] {
  if (!raw) return ['']
  try {
    const parsed = JSON.parse(raw) as unknown
    if (Array.isArray(parsed)) {
      const lines = parsed.filter((line): line is string => typeof line === 'string').slice(0, 200)
      return lines.length > 0 ? lines : ['']
    }
  } catch {
    // Fall back to plain text for any older or hand-edited value.
    const lines = raw.split('\n').slice(0, 200)
    return lines.length > 0 ? lines : ['']
  }
  return ['']
}

/**
 * Parking-lot scratchpad: raw lines live only in localStorage so typing never
 * touches the GitHub board. Promoting a line runs the normal createTask
 * mutation and removes the line with a quiet confirmation pulse.
 */
export function Scratchpad({ onPromote, canPromote }: ScratchpadProps) {
  const [lines, setLines] = useState<string[]>([''])
  const [hydrated, setHydrated] = useState(false)
  const [promoting, setPromoting] = useState<number | null>(null)
  const [confirmation, setConfirmation] = useState<{ id: number; destination: string } | null>(null)
  const inputs = useRef<Array<HTMLInputElement | null>>([])

  useEffect(() => {
    let stored: string | null = null
    try {
      stored = window.localStorage.getItem(STORAGE_KEY)
    } catch {
      stored = null
    }
    setLines(readLines(stored))
    setHydrated(true)
  }, [])

  useEffect(() => {
    if (!hydrated) return
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(lines))
    } catch {
      // Storage can be unavailable in private mode; lines still work for this visit.
    }
  }, [lines, hydrated])

  useEffect(() => {
    if (!confirmation) return
    const timer = window.setTimeout(() => setConfirmation(null), 1800)
    return () => window.clearTimeout(timer)
  }, [confirmation])

  function focusLine(index: number) {
    requestAnimationFrame(() => {
      const input = inputs.current[index]
      if (!input) return
      input.focus()
      const end = input.value.length
      input.setSelectionRange(end, end)
    })
  }

  function updateLine(index: number, value: string) {
    setLines((previous) => previous.map((line, position) => (position === index ? value : line)))
  }

  function insertLineAfter(index: number) {
    setLines((previous) => [...previous.slice(0, index + 1), '', ...previous.slice(index + 1)])
    focusLine(index + 1)
  }

  function removeEmptyLine(index: number) {
    if (lines.length <= 1) return
    setLines((previous) => previous.filter((_, position) => position !== index))
    focusLine(Math.max(0, index - 1))
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>, index: number) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Enter') {
      event.preventDefault()
      insertLineAfter(index)
    } else if (event.key === 'Backspace' && lines[index] === '' && lines.length > 1) {
      event.preventDefault()
      removeEmptyLine(index)
    }
  }

  async function promote(index: number) {
    const title = lines[index]?.trim()
    if (!title || !canPromote || promoting !== null) return
    setPromoting(index)
    let destination: string | null = null
    try {
      destination = await onPromote(title)
    } finally {
      setPromoting(null)
    }
    if (!destination) return
    setLines((previous) => {
      const remaining = previous.filter((_, position) => position !== index)
      return remaining.length > 0 ? remaining : ['']
    })
    setConfirmation({ id: Date.now(), destination })
    focusLine(Math.min(index, Math.max(0, lines.length - 2)))
  }

  const filledCount = lines.filter((line) => line.trim().length > 0).length

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="scroll-thin min-h-[180px] flex-1 overflow-y-auto rounded-card border border-line bg-canvas px-3 py-1.5">
        <ul className="flex flex-col">
          {lines.map((line, index) => (
            <li
              key={index}
              className="group flex items-center gap-2 border-b border-line/70 py-0.5 last:border-b-0"
            >
              <span
                aria-hidden="true"
                className="w-4 shrink-0 select-none text-right font-mono text-meta tabular-nums text-muted/70"
              >
                {index + 1}
              </span>
              <input
                ref={(element) => {
                  inputs.current[index] = element
                }}
                value={line}
                onChange={(event) => updateLine(index, event.target.value)}
                onKeyDown={(event) => handleKeyDown(event, index)}
                placeholder={index === lines.length - 1 ? 'Park a thought… (Saved on this device)' : ''}
                aria-label={`Scratchpad line ${index + 1}`}
                maxLength={200}
                autoComplete="off"
                spellCheck={false}
                className="h-8 min-w-0 flex-1 bg-transparent text-ui text-ink placeholder:text-muted focus:outline-none"
              />
              {canPromote && line.trim().length > 0 ? (
                <button
                  type="button"
                  onClick={() => void promote(index)}
                  disabled={promoting !== null}
                  aria-label={`Turn “${line.trim()}” into a task`}
                  title="Create a task from this line"
                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded-[6px] border border-line bg-surface px-1.5 text-meta font-medium text-muted opacity-0 transition-[opacity,color,border-color] duration-150 hover:border-line-strong hover:text-ink focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 disabled:opacity-50"
                >
                  <ArrowRight className="size-3" aria-hidden="true" />
                  Task
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </div>

      <div className="flex min-h-5 items-center justify-between gap-2">
        <span className="font-mono text-meta tabular-nums text-muted">
          {filledCount} {filledCount === 1 ? 'line' : 'lines'} · saved locally
        </span>
        <AnimatePresence initial={false}>
          {confirmation ? (
            <motion.span
              key={confirmation.id}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.18 } }}
              transition={{ type: 'spring', stiffness: 520, damping: 26 }}
              role="status"
              className="inline-flex items-center gap-1.5 font-mono text-meta text-accent"
            >
              <motion.span
                aria-hidden="true"
                className="size-1.5 rounded-full bg-accent"
                initial={{ scale: 0.4, opacity: 0.9 }}
                animate={{ scale: [0.4, 1.7, 1], opacity: [0.9, 0.35, 1] }}
                transition={{ duration: 0.5, ease: [0.2, 0, 0, 1] }}
              />
              Moved to {confirmation.destination}
            </motion.span>
          ) : null}
        </AnimatePresence>
      </div>
      {!canPromote ? (
        <p className="text-meta text-muted">Read-only access: lines stay on this device and can’t become tasks.</p>
      ) : null}
    </div>
  )
}
