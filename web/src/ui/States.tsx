import type { ReactNode } from 'react'
import { ApiError } from '@/api/client'
import { Button } from './Button'
import { Horn } from './brand'
import { EdIcon, Eyebrow, Mark, withMark } from './editorial'
import { Lock } from 'lucide-react'
import { cn } from '@/lib/cn'
import { LargeTitle } from '@/mobile/LargeTitle'
import { usePhone } from '@/mobile/useMedia'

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
    <div className="mx-auto mt-10 max-w-md rounded-[28px] bg-surface p-8 text-center ring-1 ring-[rgba(51,51,51,0.1)] page-enter phone:p-6">
      <EdIcon tone="peach" size={52} className="mx-auto">
        <Lock size={22} />
      </EdIcon>
      <Eyebrow className="mt-5 justify-center">Нет доступа</Eyebrow>
      <h1 className="mt-3 font-display text-[26px] font-semibold tracking-[-0.02em] text-ed-graphite">
        {who && who !== '—' ? (
          <>
            Доступно <Mark tone="mint">{who}</Mark>
          </>
        ) : (
          'Раздел недоступен'
        )}
      </h1>
      <p className="mt-3 text-[#4d4d4d]">
        Права проверяет сервер: войдите под другой ролью, чтобы открыть этот раздел.
      </p>
    </div>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('skeleton h-4', className)} />
}

/**
 * Page header, editorial: small-caps eyebrow with a rule, one dominant title
 * (optionally with a «плашка» on `mark`), quiet supporting line, actions on the right,
 * a faint paper grid behind and a hairline rule below.
 */
export function PageHeader({
  title,
  sub,
  actions,
  eyebrow,
  mark,
  tone = 'mint',
}: {
  title: ReactNode
  sub?: ReactNode
  actions?: ReactNode
  eyebrow?: ReactNode
  /** substring of a string `title` to highlight */
  mark?: string
  tone?: 'mint' | 'peach'
}) {
  const phone = usePhone()
  const shown = withMark(title, mark, tone)
  if (phone)
    return (
      <header className="mb-5">
        <LargeTitle text={typeof title === 'string' ? title : null} sub={sub}>
          {shown}
        </LargeTitle>
        {actions && <div className="mt-3 flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
    )
  return (
    <header className="relative isolate mb-8 border-b border-[rgba(51,51,51,0.12)] pb-6">
      <div
        aria-hidden
        className="ed-grid pointer-events-none absolute -inset-x-8 -top-8 bottom-0 -z-10 tablet:-inset-x-4"
      />
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          {eyebrow && <Eyebrow className="mb-3">{eyebrow}</Eyebrow>}
          <h1 className="font-display text-[40px] font-semibold leading-[1.1] tracking-[-0.03em] text-ed-graphite tablet:text-[32px]">
            {shown}
          </h1>
          {sub && <p className="mt-3 max-w-[72ch] text-md leading-[1.55] text-[#4d4d4d]">{sub}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  )
}

/** Card section with a header row: a small graphite square marks the title. */
export function Section({
  title,
  aside,
  children,
  className,
  id,
  style,
  marker,
}: {
  title: ReactNode
  /** replaces the default graphite square in front of the title */
  marker?: ReactNode
  aside?: ReactNode
  children: ReactNode
  className?: string
  id?: string
  style?: React.CSSProperties
}) {
  return (
    <section id={id} style={style} className={cn('card overflow-hidden', className)}>
      <div className="flex min-h-[56px] flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-border px-5 py-3">
        <h2 className="flex items-center gap-2.5 text-lg text-ed-graphite">
          {marker ?? <span aria-hidden className="h-2 w-2 shrink-0 bg-ed-graphite" />}
          {title}
        </h2>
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
