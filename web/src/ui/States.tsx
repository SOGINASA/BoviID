import type { ReactNode } from 'react'
import { ApiError } from '@/api/client'
import { Button } from './Button'
import { Horn } from './brand'
import { cn } from '@/lib/cn'

/** Empty: one line explaining what the emptiness means + optional action, with a quiet horn. */
export function Empty({
  children,
  action,
  className,
}: {
  children: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-6 text-md text-muted enter-fade',
        className,
      )}
    >
      <Horn className="h-4 w-8 shrink-0 text-gold" strokeWidth={3.4} />
      <span>{children}</span>
      {action}
    </div>
  )
}

/** Error: what happened in plain words + «Повторить». No stack traces. */
export function ErrorState({
  error,
  onRetry,
  className,
}: {
  error: unknown
  onRetry?: () => void
  className?: string
}) {
  const msg = error instanceof ApiError ? error.message : 'Не удалось загрузить данные.'
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-[#f1c9c4] bg-danger-soft px-4 py-3 enter-fade',
        className,
      )}
    >
      <span className="text-ink">{msg}</span>
      {onRetry && (
        <Button size="sm" onClick={onRetry}>
          Повторить
        </Button>
      )}
    </div>
  )
}

export function NoAccess({ who }: { who: string }) {
  return (
    <div className="card mx-auto mt-10 max-w-md p-8 text-center page-enter">
      <Horn className="mx-auto h-6 w-12 text-gold" />
      <h1 className="mt-4 text-xl">Нет доступа</h1>
      <p className="mt-2 text-muted">Этот раздел доступен {who}.</p>
    </div>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('skeleton h-4', className)} />
}

/** Page header: one dominant title, quiet supporting line, actions on the right. */
export function PageHeader({
  title,
  sub,
  actions,
  eyebrow,
}: {
  title: ReactNode
  sub?: ReactNode
  actions?: ReactNode
  eyebrow?: ReactNode
}) {
  return (
    <header className="mb-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 phone:mb-5">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1.5 text-sm text-muted">{eyebrow}</div>}
        <h1 className="text-3xl phone:text-2xl">{title}</h1>
        {sub && <p className="mt-1.5 max-w-[72ch] text-md text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}

/** Card section with a header row. */
export function Section({
  title,
  aside,
  children,
  className,
  id,
  style,
}: {
  title: ReactNode
  aside?: ReactNode
  children: ReactNode
  className?: string
  id?: string
  style?: React.CSSProperties
}) {
  return (
    <section id={id} style={style} className={cn('card overflow-hidden', className)}>
      <div className="flex min-h-[56px] flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-border px-5 py-3">
        <h2 className="text-lg">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  )
}

/** Quiet provenance line: «Ветжурнал, стр. 412» / «привязано по кличке». */
export function SourceNote({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('text-xs text-faint', className)}>{children}</span>
}
