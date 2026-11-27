import type { HTMLAttributes } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/cn'

/** Status tag: colour + word, pill shape, no border (spec «Цвет несёт смысл»). */
export const tagStyles = cva(
  'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-sm font-medium leading-5',
  {
    variants: {
      tone: {
        neutral: 'bg-sunken text-ink',
        accent: 'bg-accent-soft text-accent-ink',
        gold: 'bg-gold-soft text-gold-ink',
        ok: 'bg-ok-soft text-ok',
        warning: 'bg-warning-soft text-warning',
        danger: 'bg-danger-soft text-danger',
        info: 'bg-info-soft text-info',
        outline: 'border border-border text-muted',
      },
    },
    defaultVariants: { tone: 'neutral' },
  },
)

export function Tag({
  tone,
  className,
  ...rest
}: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof tagStyles>) {
  return <span className={cn(tagStyles({ tone }), className)} {...rest} />
}

/** Small dot + label for table flags (keeps rows calm). */
export function Flag({
  tone,
  children,
  title,
}: {
  tone: 'danger' | 'warning' | 'ok' | 'info'
  children: React.ReactNode
  title?: string
}) {
  const dot = { danger: 'bg-danger', warning: 'bg-warning', ok: 'bg-ok', info: 'bg-info' }[tone]
  const text = { danger: 'text-danger', warning: 'text-warning', ok: 'text-ok', info: 'text-info' }[tone]
  return (
    <span title={title} className={cn('inline-flex items-center gap-1.5 whitespace-nowrap text-sm', text)}>
      <span aria-hidden className={cn('h-1.5 w-1.5 rounded-full', dot)} />
      {children}
    </span>
  )
}
