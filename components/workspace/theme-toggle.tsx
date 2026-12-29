'use client'

import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Check, Contrast, Moon, Sun, type LucideIcon } from 'lucide-react'
import type { SurfaceMaterial } from '@/lib/workspace/command-query'
import { cn } from '@/lib/utils'

export type { SurfaceMaterial }

const STORAGE_KEY = 'lab-todo:surface'
const LEGACY_STORAGE_KEY = 'lab-todo:theme'
const CHANGE_EVENT = 'lab-todo:surface-change'

interface SurfaceOption {
  id: SurfaceMaterial
  label: string
  short: string
  description: string
  icon: LucideIcon
}

export const SURFACES: SurfaceOption[] = [
  { id: 'obsidian', label: 'Obsidian', short: 'Obsidian', description: 'Dark graphite', icon: Moon },
  { id: 'paper', label: 'Warm Paper', short: 'Paper', description: 'Warm ivory', icon: Sun },
  { id: 'eink', label: 'E-Ink Mono', short: 'E-Ink', description: 'High-contrast mono', icon: Contrast },
]

const CYCLE: SurfaceMaterial[] = ['obsidian', 'paper', 'eink']

export function isSurface(value: unknown): value is SurfaceMaterial {
  return value === 'obsidian' || value === 'paper' || value === 'eink'
}

export function currentSurface(): SurfaceMaterial {
  if (typeof document === 'undefined') return 'obsidian'
  const root = document.documentElement
  if (root.getAttribute('data-theme') === 'eink' || root.classList.contains('eink')) return 'eink'
  if (root.getAttribute('data-theme') === 'light' || (root.classList.contains('light') && !root.classList.contains('dark'))) {
    return 'paper'
  }
  return 'obsidian'
}

const THEME_COLOR: Record<SurfaceMaterial, string> = {
  obsidian: '#0B0B0A',
  paper: '#F5F4EE',
  eink: '#F8F8F8',
}

function syncThemeColorMeta(mode: SurfaceMaterial) {
  if (typeof document === 'undefined') return
  const color = THEME_COLOR[mode]
  const metas = document.querySelectorAll('meta[name="theme-color"]')
  if (metas.length > 0) {
    metas[0].removeAttribute('media')
    metas[0].setAttribute('content', color)
    for (let i = 1; i < metas.length; i += 1) {
      metas[i].parentNode?.removeChild(metas[i])
    }
  } else {
    const meta = document.createElement('meta')
    meta.setAttribute('name', 'theme-color')
    meta.setAttribute('content', color)
    document.head.appendChild(meta)
  }
}

function applySurfaceClasses(mode: SurfaceMaterial) {
  const root = document.documentElement
  const themeAttr = mode === 'obsidian' ? 'dark' : mode === 'eink' ? 'eink' : 'light'
  root.setAttribute('data-theme', themeAttr)
  root.classList.toggle('dark', mode === 'obsidian')
  root.classList.toggle('eink', mode === 'eink')
  root.classList.toggle('light', mode !== 'obsidian')
  syncThemeColorMeta(mode)
  try {
    window.localStorage.setItem(STORAGE_KEY, mode)
    window.localStorage.setItem(LEGACY_STORAGE_KEY, mode === 'obsidian' ? 'dark' : 'light')
  } catch {
    // Private browsing or quota errors must never block theme switching.
  }
  window.dispatchEvent(new CustomEvent<SurfaceMaterial>(CHANGE_EVENT, { detail: mode }))
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Switches between Obsidian, Warm Paper, and E-Ink Mono using the View
 * Transitions circular clip-path reveal radiating from `origin`.
 */
export function setSurface(mode: SurfaceMaterial, origin?: { x: number; y: number }): void {
  if (typeof document === 'undefined') return
  if (currentSurface() === mode) return

  if (!origin || prefersReducedMotion() || typeof document.startViewTransition !== 'function') {
    applySurfaceClasses(mode)
    return
  }

  const x = origin.x
  const y = origin.y
  const radius = Math.ceil(Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)))
  try {
    const transition = document.startViewTransition(() => applySurfaceClasses(mode))
    transition.ready
      .then(() => {
        const animation = document.documentElement.animate(
          { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
          {
            duration: 420,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            pseudoElement: '::view-transition-new(root)',
          } as unknown as KeyframeAnimationOptions,
        )
        return animation.finished
      })
      .catch(() => undefined)
  } catch {
    applySurfaceClasses(mode)
  }
}

/** Cycles Obsidian → Warm Paper → E-Ink Mono and returns the applied material. */
export function toggleTheme(origin?: { x: number; y: number }): SurfaceMaterial {
  const next = CYCLE[(CYCLE.indexOf(currentSurface()) + 1) % CYCLE.length]
  setSurface(next, origin)
  return next
}

export function ThemeToggle({ className }: { className?: string; compact?: boolean }) {
  const [mode, setMode] = useState<SurfaceMaterial>('obsidian')
  const [hydrated, setHydrated] = useState(false)
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const initial = currentSurface()
    setMode(initial)
    syncThemeColorMeta(initial)
    setHydrated(true)
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail
      const next = isSurface(detail) ? detail : currentSurface()
      setMode(next)
      syncThemeColorMeta(next)
    }
    window.addEventListener(CHANGE_EVENT, onChange)
    return () => window.removeEventListener(CHANGE_EVENT, onChange)
  }, [])

  useEffect(() => {
    if (!open) return
    const onMouseDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  function handleSelect(next: SurfaceMaterial, event: ReactMouseEvent<HTMLButtonElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    setOpen(false)
    if (next === mode) return
    setSurface(next, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
  }

  const activeSurface = SURFACES.find((item) => item.id === mode) ?? SURFACES[0]
  const ActiveIcon = hydrated ? activeSurface.icon : Moon

  return (
    <div ref={containerRef} className={cn('relative inline-flex shrink-0', className)}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Surface material: ${activeSurface.label}. Switch material`}
        title={`Material: ${activeSurface.label} (⇧T)`}
        data-material-trigger="true"
        className={cn(
          'lab-press inline-flex size-8 items-center justify-center rounded-[8px] border transition-colors duration-[120ms]',
          open
            ? 'border-line-strong bg-raised text-ink'
            : 'border-line bg-surface text-muted hover:border-line-strong hover:text-ink',
        )}
      >
        <ActiveIcon className="size-3.5" aria-hidden="true" />
      </button>

      <AnimatePresence>
        {open ? (
          <motion.div
            role="radiogroup"
            aria-label="Surface material theme"
            initial={{ opacity: 0, y: -4, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -3, scale: 0.98, transition: { duration: 0.1 } }}
            transition={{ duration: 0.14, ease: [0.2, 0, 0, 1] }}
            className="absolute right-0 top-full z-[90] mt-1.5 w-[204px] rounded-[11px] border border-line-strong bg-surface p-1 shadow-pop"
          >
            <div className="px-2 pb-1 pt-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-dim">
              Surface · ⇧T
            </div>
            {SURFACES.map((surface) => {
              const active = hydrated && mode === surface.id
              const Icon = surface.icon
              return (
                <button
                  key={surface.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={`${surface.label} (${surface.description})`}
                  data-material-btn={surface.id}
                  onClick={(event) => handleSelect(surface.id, event)}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-[7px] px-2 py-1.5 text-left transition-colors duration-[100ms]',
                    active ? 'bg-raised text-ink' : 'text-ink/85 hover:bg-raised/60',
                  )}
                >
                  <Icon className={cn('size-3.5 shrink-0', active ? 'text-accent' : 'text-muted')} aria-hidden="true" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-[12px] font-medium leading-tight">{surface.label}</span>
                    <span className="font-mono text-[10px] leading-tight text-dim">{surface.description}</span>
                  </span>
                  {active ? <Check className="size-3.5 shrink-0 text-accent" aria-hidden="true" /> : null}
                </button>
              )
            })}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}
