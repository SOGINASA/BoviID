import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/cn'

/**
 * iOS «inset grouped» list (Settings / Health): section header in small caps,
 * rounded card of rows, hairline separators inset from the leading edge, footer note.
 */
export function InsetSection({
  header,
  footer,
  children,
  aside,
  className,
  id,
}: {
  header?: ReactNode
  footer?: ReactNode
  children: ReactNode
  aside?: ReactNode
  className?: string
  id?: string
}) {
  return (
    <section id={id} className={cn('scroll-mt-20', className)}>
      {(header || aside) && (
        <div className="flex items-end justify-between gap-3 px-4 pb-1.5">
          {header && (
            <h2 className="text-[13px] font-normal uppercase tracking-[0.02em] text-muted">{header}</h2>
          )}
          {aside}
        </div>
      )}
      <div className="overflow-hidden rounded-[12px] bg-surface shadow-[0_1px_2px_rgba(28,36,32,0.05)] ring-1 ring-[rgba(28,36,32,0.06)]">
        {children}
      </div>
      {footer && <p className="px-4 pt-1.5 text-[13px] leading-[18px] text-muted">{footer}</p>}
    </section>
  )
}

interface RowProps {
  /** leading accessory: icon tile, inv. number, avatar */
  leading?: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  /** trailing value (detail text) */
  value?: ReactNode
  /** extra line under subtitle (tags, flags) */
  meta?: ReactNode
  to?: string
  onClick?: () => void
  chevron?: boolean
  tone?: 'default' | 'danger'
  i?: number
  className?: string
}

/** A 44pt+ row; a link/button gets the iOS pressed highlight and a chevron. */
export function ListRow({
  leading,
  title,
  subtitle,
  value,
  meta,
  to,
  onClick,
  chevron = !!(to || onClick),
  tone = 'default',
  i,
  className,
}: RowProps) {
  const inner = (
    <>
      {leading && <span className="flex shrink-0 items-center self-start pt-[11px]">{leading}</span>}
      <span className="flex min-w-0 flex-1 items-center gap-3 border-b border-[rgba(60,60,67,0.14)] py-[11px] pr-4 group-last/row:border-b-0">
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              'block truncate text-[17px] leading-[22px]',
              tone === 'danger' ? 'text-danger' : 'text-ink',
            )}
          >
            {title}
          </span>
          {subtitle && <span className="mt-0.5 block text-[15px] leading-[20px] text-muted">{subtitle}</span>}
          {meta && <span className="mt-1.5 flex flex-wrap items-center gap-1.5">{meta}</span>}
        </span>
        {value != null && <span className="shrink-0 text-right text-[17px] text-muted">{value}</span>}
        {chevron && (
          <ChevronRight
            size={18}
            strokeWidth={2.4}
            className="-mr-1 shrink-0 text-[rgba(60,60,67,0.3)]"
            aria-hidden
          />
        )}
      </span>
    </>
  )
  const cls = cn(
    'group/row enter flex w-full items-stretch gap-3 pl-4 text-left',
    (to || onClick) && 'transition-colors duration-100 active:bg-[rgba(60,60,67,0.1)]',
    className,
  )
  const style = i != null ? ({ '--i': Math.min(i, 12) } as CSSProperties) : undefined
  if (to)
    return (
      <Link to={to} className={cls} style={style}>
        {inner}
      </Link>
    )
  if (onClick)
    return (
      <button type="button" onClick={onClick} className={cls} style={style}>
        {inner}
      </button>
    )
  return (
    <div className={cls} style={style}>
      {inner}
    </div>
  )
}

/** Rounded square icon tile (iOS Settings style). */
export function IconTile({
  children,
  tone = 'accent',
}: {
  children: ReactNode
  tone?: 'accent' | 'gold' | 'danger' | 'ok' | 'warning' | 'info'
}) {
  const bg = {
    accent: 'bg-accent',
    gold: 'bg-gold',
    danger: 'bg-danger',
    ok: 'bg-ok',
    warning: 'bg-warning',
    info: 'bg-info',
  }[tone]
  return (
    <span className={cn('grid h-[30px] w-[30px] place-items-center rounded-[8px] text-white', bg)}>
      {children}
    </span>
  )
}
