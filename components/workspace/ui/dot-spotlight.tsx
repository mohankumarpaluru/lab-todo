'use client'

import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'

/**
 * Zero-rerender pointer-reactive dot-grid illumination overlay.
 * Writes --mx / --my directly on a ref inside requestAnimationFrame.
 * Automatically hidden in E-Ink Mono, coarse pointers, and prefers-reduced-motion via CSS.
 */
export function DotSpotlight({ className }: { className?: string }) {
  const layerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = layerRef.current
    const host = el?.parentElement
    if (!el || !host) return
    if (window.matchMedia('(pointer: coarse), (prefers-reduced-motion: reduce)').matches) return

    let rafId = 0
    let pendingX = -999
    let pendingY = -999

    const apply = () => {
      rafId = 0
      el.style.setProperty('--mx', `${pendingX}px`)
      el.style.setProperty('--my', `${pendingY}px`)
    }

    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      const rect = host.getBoundingClientRect()
      pendingX = event.clientX - rect.left
      pendingY = event.clientY - rect.top
      if (!rafId) rafId = window.requestAnimationFrame(apply)
    }

    const onLeave = () => {
      pendingX = -999
      pendingY = -999
      if (!rafId) rafId = window.requestAnimationFrame(apply)
    }

    host.addEventListener('pointermove', onMove, { passive: true })
    host.addEventListener('pointerleave', onLeave, { passive: true })
    return () => {
      host.removeEventListener('pointermove', onMove)
      host.removeEventListener('pointerleave', onLeave)
      if (rafId) window.cancelAnimationFrame(rafId)
    }
  }, [])

  return (
    <div
      ref={layerRef}
      aria-hidden="true"
      className={cn('dot-spotlight-layer pointer-events-none absolute inset-0 z-0', className)}
    />
  )
}
