'use client'

import { useEffect, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { Contrast, Moon, Sun, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

export type SurfaceMaterial = 'obsidian' | 'paper' | 'eink'

const STORAGE_KEY = 'lab-todo:surface'
const LEGACY_STORAGE_KEY = 'lab-todo:theme'
const CHANGE_EVENT = 'lab-todo:surface-change'

interface SurfaceOption {
  id: SurfaceMaterial
  label: string
  description: string
  icon: LucideIcon
}

const SURFACES: SurfaceOption[] = [
  { id: 'obsidian', label: 'Obsidian', description: 'Dark surface', icon: Moon },
  { id: 'paper', label: 'Paper', description: 'Warm light surface', icon: Sun },
  { id: 'eink', label: 'E-Ink', description: 'High-contrast monochrome', icon: Contrast },
]

const CYCLE: SurfaceMaterial[] = ['paper', 'obsidian', 'eink']

function isSurface(value: unknown): value is SurfaceMaterial {
  return value === 'obsidian' || value === 'paper' || value === 'eink'
}

/** The material currently applied to <html>. */
export function currentSurface(): SurfaceMaterial {
  if (typeof document === 'undefined') return 'paper'
  const root = document.documentElement
  if (root.classList.contains('dark')) return 'obsidian'
  if (root.classList.contains('eink')) return 'eink'
  return 'paper'
}

function applySurfaceClasses(mode: SurfaceMaterial) {
  const root = document.documentElement
  root.classList.toggle('dark', mode === 'obsidian')
  root.classList.toggle('eink', mode === 'eink')
  root.classList.toggle('light', mode !== 'obsidian')
  try {
    localStorage.setItem(STORAGE_KEY, mode)
    localStorage.setItem(LEGACY_STORAGE_KEY, mode === 'obsidian' ? 'dark' : 'light')
  } catch {
    // Storage can be unavailable in private windows; the material still applies for this visit.
  }
  window.dispatchEvent(new CustomEvent<SurfaceMaterial>(CHANGE_EVENT, { detail: mode }))
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Switches the surface material. When the browser supports View Transitions
 * and motion is welcome, the new material is revealed as a circle expanding
 * from the tapped control; everything else switches instantly.
 */
export function setSurface(mode: SurfaceMaterial, origin?: { x: number; y: number }) {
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
            easing: 'cubic-bezier(0.2, 0, 0, 1)',
            pseudoElement: '::view-transition-new(root)',
          } as unknown as KeyframeAnimationOptions,
        )
        return animation.finished
      })
      .catch(() => {
        // The material already switched; a dropped reveal animation is harmless.
      })
  } catch {
    applySurfaceClasses(mode)
  }
}

/** Cycles Paper → Obsidian → E-Ink; used by the command palette. */
export function toggleTheme() {
  const next = CYCLE[(CYCLE.indexOf(currentSurface()) + 1) % CYCLE.length]
  setSurface(next)
}

export function ThemeToggle({ className }: { className?: string }) {
  const [mode, setMode] = useState<SurfaceMaterial>('paper')
  const [hydrated, setHydrated] = useState(false)

  useEffect(() => {
    setMode(currentSurface())
    setHydrated(true)
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail
      setMode(isSurface(detail) ? detail : currentSurface())
    }
    window.addEventListener(CHANGE_EVENT, onChange)
    return () => window.removeEventListener(CHANGE_EVENT, onChange)
  }, [])

  function handleSelect(next: SurfaceMaterial, event: ReactMouseEvent<HTMLButtonElement>) {
    if (next === mode) return
    const rect = event.currentTarget.getBoundingClientRect()
    setSurface(next, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
  }

  return (
    <div
      role="radiogroup"
      aria-label="Surface material"
      className={cn(
        'inline-flex h-8 shrink-0 items-center gap-0.5 rounded-card border border-line bg-surface p-[3px]',
        className,
      )}
    >
      {SURFACES.map((surface) => {
        const active = hydrated && mode === surface.id
        const Icon = surface.icon
        return (
          <button
            key={surface.id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={`${surface.label} — ${surface.description}`}
            title={`${surface.label} · ${surface.description}`}
            data-surface={surface.id}
            onClick={(event) => handleSelect(surface.id, event)}
            className={cn(
              'inline-flex h-6 items-center gap-1 rounded-[6px] px-1.5 text-meta font-medium transition-colors duration-[120ms]',
              active ? 'bg-raised text-ink' : 'text-muted hover:bg-raised/60 hover:text-ink',
            )}
          >
            <Icon className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden lg:inline">{surface.label}</span>
          </button>
        )
      })}
    </div>
  )
}
