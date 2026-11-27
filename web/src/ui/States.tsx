import type { ReactNode } from 'react'
import { ApiError } from '@/api/client'
import { Button } from './Button'
import { cn } from '@/lib/cn'

/** Empty: one line explaining what the emptiness means + optional action. */
export function Empty({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-4 text-base text-muted', className)}>
      <span>{children}</span>
      {action}
    </div>
  )
}

/** Error: what happened in plain words + «Повторить». No stack traces. */
export function ErrorState({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  const msg =
    error instanceof ApiError
      ? error.message
      : 'Не удалось загрузить данные.'
  return (
    <div role="alert" className={cn('flex flex-wrap items-center gap-x-4 gap-y-2 border-l-[3px] border-danger bg-danger-soft px-4 py-3', className)}>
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
    <div className="px-1 py-10">
      <h1 className="text-xl">Нет доступа</h1>
      <p className="mt-2 text-muted">Этот раздел доступен {who}.</p>
    </div>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('skeleton h-4', className)} />
}

/** Page header: one dominant title, quiet supporting line, actions on the right. */
export function PageHeader({ title, sub, actions, eyebrow }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-sm text-muted">{eyebrow}</div>}
        <h1 className="text-2xl">{title}</h1>
        {sub && <p className="mt-1 text-base text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}

/** Section with a hairline header row. */
export function Section({ title, aside, children, className, id }: { title: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={cn('rounded border border-border bg-surface', className)}>
      <div className="flex min-h-[44px] flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-border px-4 py-2">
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
