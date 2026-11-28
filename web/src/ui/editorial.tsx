import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { t } from '@/i18n'

export type EdTone = 'mint' | 'peach' | 'milk' | 'sage' | 'white'

/** «Плашка»: a straight highlight behind a phrase; wraps with the text, draws left→right. */
export function Mark({ children, tone = 'mint' }: { children: ReactNode; tone?: 'mint' | 'peach' | 'milk' }) {
  return <span className={cn('ed-mark', `ed-mark-${tone}`)}>{children}</span>
}

/** Small caps label with a short rule — the editorial section marker. */
export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('ed-eyebrow', className)}>{children}</div>
}

const TONE: Record<EdTone, string> = {
  mint: 'bg-ed-mint',
  peach: 'bg-ed-peach',
  milk: 'bg-ed-milk',
  sage: 'bg-ed-sage',
  white: 'bg-surface',
}

/** Round icon with a graphite outline (landing «Выписка и QR» style). */
export function EdIcon({
  children,
  tone = 'mint',
  size = 40,
  className,
}: {
  children: ReactNode
  tone?: EdTone
  size?: number
  className?: string
}) {
  return (
    <span aria-hidden className={cn('ed-icon', TONE[tone], className)} style={{ width: size, height: size }}>
      {children}
    </span>
  )
}

/** Wrap the first occurrence of `mark` inside a string title with a «плашка». */
export function withMark(title: ReactNode, mark?: string, tone?: 'mint' | 'peach' | 'milk'): ReactNode {
  if (!mark || typeof title !== 'string') return title
  // translate both before splitting, so the highlight lands on the same word in Kazakh
  const full = t(title)
  const word = t(mark)
  const i = full.toLowerCase().indexOf(word.toLowerCase())
  if (i < 0) return full
  return (
    <>
      {full.slice(0, i)}
      <Mark tone={tone}>{full.slice(i, i + word.length)}</Mark>
      {full.slice(i + word.length)}
    </>
  )
}
