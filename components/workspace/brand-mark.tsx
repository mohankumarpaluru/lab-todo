import { cn } from '@/lib/utils'

interface BrandMarkProps {
  className?: string
  /** Use pure single-color mode (e.g. monochrome thermal prints or muted stamps). */
  monochrome?: boolean
}

/**
 * Geometric `[ / ]` emblem for lab / todo. Exact 1:3 parallel diagonal slash
 * mirrors the wordmark separator while adapting cleanly to Obsidian, Warm Paper,
 * E-Ink Mono, and per-board accent tokens.
 */
export function BrandMark({ className, monochrome = false }: BrandMarkProps) {
  return (
    <svg
      viewBox="0 0 256 256"
      fill="none"
      aria-hidden="true"
      className={cn('shrink-0', className)}
    >
      <path
        fill="currentColor"
        d="M72 44h50l-10 30H70v122a16 16 0 0 1-16 16H40V76a32 32 0 0 1 32-32Z"
      />
      <path
        fill="currentColor"
        d="M184 212h-50l10-30h42V60a16 16 0 0 1 16-16h14v136a32 32 0 0 1-32 32Z"
      />
      <polygon
        fill={monochrome ? 'currentColor' : 'var(--accent)'}
        points="140,44 172,44 116,212 84,212"
      />
    </svg>
  )
}

interface BrandWordmarkProps {
  size?: 'sm' | 'md' | 'lg'
  monochrome?: boolean
  className?: string
}

const SIZE_CLASSES = {
  sm: { mark: 'size-3.5', text: 'text-[12px]' },
  md: { mark: 'size-4', text: 'text-[14px]' },
  lg: { mark: 'size-[18px]', text: 'text-[16px]' },
} as const

export function BrandWordmark({ size = 'md', monochrome = false, className }: BrandWordmarkProps) {
  const styles = SIZE_CLASSES[size]
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 font-mono-display font-semibold tracking-[-0.02em] text-ink',
        styles.text,
        className,
      )}
    >
      <BrandMark className={styles.mark} monochrome={monochrome} />
      <span className="inline-flex items-center gap-1 whitespace-nowrap">
        <span>lab</span>
        <span className="font-normal text-muted">/</span>
        <span>todo</span>
      </span>
    </span>
  )
}
