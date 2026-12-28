import type { ComponentPropsWithRef, ReactNode } from 'react'
import { cn } from '@/lib/utils'

type Variant = 'primary' | 'outline' | 'ghost' | 'danger' | 'danger-ghost'
type Size = 'sm' | 'md'

const BASE =
  'inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-card text-ui font-medium transition-[background-color,border-color,color,opacity,transform] duration-[120ms] active:scale-[0.992] disabled:pointer-events-none disabled:opacity-45'

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-accent text-on-accent hover:bg-accent/90',
  outline: 'border border-line bg-surface text-ink hover:border-line-strong hover:bg-raised',
  ghost: 'text-muted hover:bg-raised hover:text-ink',
  danger: 'bg-danger text-on-danger hover:bg-danger/90',
  'danger-ghost': 'text-danger hover:bg-danger-soft',
}

const SIZES: Record<Size, string> = {
  sm: 'h-8 px-2.5',
  md: 'h-9 px-3.5',
}

interface ButtonProps extends ComponentPropsWithRef<'button'> {
  variant?: Variant
  size?: Size
}

export function Button({ variant = 'outline', size = 'md', className, type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={cn(BASE, VARIANTS[variant], SIZES[size], className)} {...props} />
}

interface IconButtonProps extends ComponentPropsWithRef<'button'> {
  label: string
  size?: 'sm' | 'md'
  tone?: 'default' | 'danger'
  children: ReactNode
}

export function IconButton({ label, size = 'md', tone = 'default', className, type = 'button', children, ...props }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center rounded-card transition-[background-color,color,opacity,transform] duration-[120ms] active:scale-[0.96] disabled:pointer-events-none disabled:opacity-40',
        size === 'sm' ? 'size-7' : 'size-8',
        tone === 'danger' ? 'text-danger hover:bg-danger-soft' : 'text-muted hover:bg-raised hover:text-ink',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}
