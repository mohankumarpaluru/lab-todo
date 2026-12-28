'use client'

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { Check, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

function useIsMounted() {
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  return mounted
}

interface AnchorOptions {
  align?: 'start' | 'end'
  offset?: number
  matchWidth?: boolean
}

function useAnchoredPosition(
  open: boolean,
  triggerRef: RefObject<HTMLElement | null>,
  panelRef: RefObject<HTMLElement | null>,
  { align = 'start', offset = 6, matchWidth = false }: AnchorOptions,
) {
  const [position, setPosition] = useState<{ top: number; left: number; width?: number } | null>(null)

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null)
      return
    }
    const update = () => {
      const trigger = triggerRef.current
      const panel = panelRef.current
      if (!trigger || !panel) return
      const rect = trigger.getBoundingClientRect()
      const panelRect = panel.getBoundingClientRect()
      const margin = 8
      let left = align === 'end' ? rect.right - panelRect.width : rect.left
      left = Math.min(Math.max(margin, left), Math.max(margin, window.innerWidth - panelRect.width - margin))
      let top = rect.bottom + offset
      if (top + panelRect.height > window.innerHeight - margin) {
        const above = rect.top - offset - panelRect.height
        top = above >= margin ? above : Math.max(margin, window.innerHeight - panelRect.height - margin)
      }
      setPosition({ top, left, width: matchWidth ? rect.width : undefined })
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [open, align, offset, matchWidth, triggerRef, panelRef])

  return position
}

export interface FloatingTriggerProps {
  ref: RefObject<HTMLButtonElement | null>
  onClick: () => void
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void
  'aria-haspopup': 'menu' | 'dialog' | 'listbox'
  'aria-expanded': boolean
  'aria-controls': string | undefined
}

function useOutsideDismiss(open: boolean, panelRef: RefObject<HTMLElement | null>, triggerRef: RefObject<HTMLElement | null>, onDismiss: (restoreFocus: boolean) => void) {
  const dismissRef = useRef(onDismiss)
  dismissRef.current = onDismiss

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      dismissRef.current(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [open, panelRef, triggerRef])
}

// ----------------------------------------------------------------------------- Menu

export interface MenuEntry {
  type?: 'item'
  id: string
  label: string
  icon?: LucideIcon
  /** Tailwind background class for a small leading colour dot (e.g. a board accent swatch). */
  dot?: string
  onSelect?: () => void
  danger?: boolean
  disabled?: boolean
  checked?: boolean
  hint?: string
}

export interface MenuSeparator {
  type: 'separator'
  id: string
}

export interface MenuLabel {
  type: 'label'
  id: string
  label: string
}

export type MenuItemEntry = MenuEntry | MenuSeparator | MenuLabel

interface MenuProps {
  renderTrigger: (props: FloatingTriggerProps) => ReactNode
  entries: MenuItemEntry[]
  align?: 'start' | 'end'
  label?: string
  minWidth?: number
  matchTriggerWidth?: boolean
  className?: string
}

const ITEM_SELECTOR = '[data-menu-item]:not([aria-disabled="true"])'

export function Menu({ renderTrigger, entries, align = 'start', label, minWidth = 184, matchTriggerWidth = false, className }: MenuProps) {
  const [open, setOpen] = useState(false)
  const mounted = useIsMounted()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const position = useAnchoredPosition(open, triggerRef, panelRef, { align, matchWidth: matchTriggerWidth })

  useOutsideDismiss(open, panelRef, triggerRef, () => setOpen(false))

  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => {
      panelRef.current?.querySelector<HTMLElement>(ITEM_SELECTOR)?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const menus = document.querySelectorAll('[data-floating-menu]')
      if (menus.length > 0 && menus[menus.length - 1] !== panelRef.current) return
      event.stopPropagation()
      setOpen(false)
      triggerRef.current?.focus({ preventScroll: true })
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  function close(restoreFocus = true) {
    setOpen(false)
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true })
  }

  function activate(entry: MenuEntry) {
    if (entry.disabled) return
    close(true)
    entry.onSelect?.()
  }

  function onPanelKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(panelRef.current?.querySelectorAll<HTMLElement>(ITEM_SELECTOR) ?? [])
    if (items.length === 0) return
    const current = items.indexOf(document.activeElement as HTMLElement)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      items[(current + 1 + items.length) % items.length]?.focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      items[(current - 1 + items.length) % items.length]?.focus()
    } else if (event.key === 'Home') {
      event.preventDefault()
      items[0]?.focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      items[items.length - 1]?.focus()
    } else if (event.key === 'Tab') {
      close(false)
    } else if (event.key === ' ' && document.activeElement === panelRef.current) {
      event.preventDefault()
    }
  }

  const triggerProps: FloatingTriggerProps = {
    ref: triggerRef,
    onClick: () => setOpen((value) => !value),
    onKeyDown: (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        setOpen(true)
      }
    },
    'aria-haspopup': 'menu',
    'aria-expanded': open,
    'aria-controls': open ? panelId : undefined,
  }

  return (
    <>
      {renderTrigger(triggerProps)}
      {mounted
        ? createPortal(
            <AnimatePresence>
              {open ? (
                <motion.div
                  ref={panelRef}
                  id={panelId}
                  data-floating-menu="true"
                  role="menu"
                  aria-label={label}
                  onKeyDown={onPanelKeyDown}
                  initial={{ opacity: 0, scale: 0.97, y: -3 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.09 } }}
                  transition={{ duration: 0.13, ease: [0.2, 0, 0, 1] }}
                  className={cn('fixed z-[90] max-h-[min(420px,70dvh)] overflow-y-auto rounded-card border border-line bg-surface p-1 shadow-pop scroll-thin', className)}
                  style={{
                    top: position?.top ?? -9999,
                    left: position?.left ?? -9999,
                    minWidth: position?.width ? Math.max(minWidth, position.width) : minWidth,
                    visibility: position ? 'visible' : 'hidden',
                  }}
                >
                  {entries.map((entry) => {
                    if (entry.type === 'separator') return <div key={entry.id} role="separator" className="my-1 h-px bg-line" />
                    if (entry.type === 'label') {
                      return (
                        <div key={entry.id} className="px-2 pb-1 pt-1.5 text-meta text-muted">
                          {entry.label}
                        </div>
                      )
                    }
                    const Icon = entry.icon
                    const itemRole = entry.checked !== undefined ? 'menuitemradio' : 'menuitem'
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        role={itemRole}
                        data-menu-item="true"
                        aria-checked={entry.checked}
                        aria-disabled={entry.disabled || undefined}
                        disabled={entry.disabled}
                        tabIndex={-1}
                        onClick={() => activate(entry)}
                        className={cn(
                          'flex h-8 w-full items-center gap-2 rounded-[6px] px-2 text-left text-ui transition-colors duration-[120ms] focus:bg-raised focus:outline-none disabled:opacity-40',
                          entry.danger ? 'text-danger' : 'text-ink',
                          entry.disabled ? 'cursor-default' : 'hover:bg-raised',
                        )}
                      >
                        <span className="flex size-4 shrink-0 items-center justify-center text-muted">
                          {entry.dot ? (
                            <span className={cn('size-2 rounded-full', entry.dot)} aria-hidden="true" />
                          ) : Icon ? (
                            <Icon className={cn('size-3.5', entry.danger && 'text-danger')} aria-hidden="true" />
                          ) : null}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                        {entry.hint ? <span className="shrink-0 font-mono text-meta tabular-nums text-muted">{entry.hint}</span> : null}
                        {entry.checked ? <Check className="size-3.5 shrink-0 text-accent" aria-hidden="true" /> : null}
                      </button>
                    )
                  })}
                </motion.div>
              ) : null}
            </AnimatePresence>,
            document.body,
          )
        : null}
    </>
  )
}

// -------------------------------------------------------------------------- Popover

interface PopoverProps {
  renderTrigger: (props: FloatingTriggerProps) => ReactNode
  children: ReactNode
  align?: 'start' | 'end'
  label: string
  minWidth?: number
  className?: string
}

export function Popover({ renderTrigger, children, align = 'end', label, minWidth = 240, className }: PopoverProps) {
  const [open, setOpen] = useState(false)
  const mounted = useIsMounted()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const position = useAnchoredPosition(open, triggerRef, panelRef, { align })

  function dismiss(restoreFocus: boolean) {
    setOpen(false)
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true })
  }

  useOutsideDismiss(open, panelRef, triggerRef, dismiss)

  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => panelRef.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(frame)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      dismiss(true)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  const triggerProps: FloatingTriggerProps = {
    ref: triggerRef,
    onClick: () => setOpen((value) => !value),
    onKeyDown: (event) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setOpen(true)
      }
    },
    'aria-haspopup': 'dialog',
    'aria-expanded': open,
    'aria-controls': open ? panelId : undefined,
  }

  return (
    <>
      {renderTrigger(triggerProps)}
      {mounted
        ? createPortal(
            <AnimatePresence>
              {open ? (
                <motion.div
                  ref={panelRef}
                  id={panelId}
                  data-floating-popover="true"
                  role="dialog"
                  aria-label={label}
                  tabIndex={-1}
                  initial={{ opacity: 0, scale: 0.97, y: -3 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.09 } }}
                  transition={{ duration: 0.13, ease: [0.2, 0, 0, 1] }}
                  className={cn(
                    'fixed z-[90] max-h-[min(480px,78dvh)] overflow-y-auto rounded-card border border-line bg-surface p-3 shadow-pop outline-none scroll-thin',
                    className,
                  )}
                  style={{
                    top: position?.top ?? -9999,
                    left: position?.left ?? -9999,
                    minWidth: position?.width ? Math.max(minWidth, position.width) : minWidth,
                    visibility: position ? 'visible' : 'hidden',
                  }}
                >
                  {children}
                </motion.div>
              ) : null}
            </AnimatePresence>,
            document.body,
          )
        : null}
    </>
  )
}
