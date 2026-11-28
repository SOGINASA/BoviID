import { useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import * as RD from '@radix-ui/react-dialog'
import { cn } from '@/lib/cn'
import { haptic } from './haptics'

interface SheetProps {
  open: boolean
  onOpenChange: (v: boolean) => void
  title?: string
  /** visually hide the title (still announced) */
  hideTitle?: boolean
  description?: ReactNode
  children: ReactNode
  footer?: ReactNode
  /** «large» = up to 92% of the screen, like iOS page sheets */
  size?: 'auto' | 'large'
  className?: string
}

const DISMISS_PX = 110
const DISMISS_VELOCITY = 0.55 // px per ms

/**
 * iOS-style bottom sheet: grabber, swipe down to dismiss (with rubber-band upwards),
 * spring in / ease out, dimmed backdrop. Focus trap & Esc from Radix Dialog.
 */
export function Sheet({
  open,
  onOpenChange,
  title,
  hideTitle,
  description,
  children,
  footer,
  size = 'auto',
  className,
}: SheetProps) {
  const panel = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y: number; t: number; last: number; lastT: number; active: boolean } | null>(null)
  const [dy, setDy] = useState(0)
  const [dragging, setDragging] = useState(false)

  const start = (e: RPointerEvent) => {
    // drag from the grabber / title zone (content keeps native scrolling)
    if ((e.target as HTMLElement).closest('button, a, input, select, textarea')) return
    drag.current = {
      y: e.clientY,
      t: performance.now(),
      last: e.clientY,
      lastT: performance.now(),
      active: true,
    }
    setDragging(true)
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  const move = (e: RPointerEvent) => {
    const d = drag.current
    if (!d?.active) return
    const raw = e.clientY - d.y
    // rubber band when pulling up
    setDy(raw < 0 ? -Math.sqrt(-raw) * 3 : raw)
    d.last = e.clientY
    d.lastT = performance.now()
  }
  const end = () => {
    const d = drag.current
    if (!d?.active) return
    const v = (d.last - d.y) / Math.max(1, d.lastT - d.t)
    drag.current = null
    setDragging(false)
    if (dy > DISMISS_PX || (dy > 24 && v > DISMISS_VELOCITY)) {
      haptic.tick()
      onOpenChange(false)
      setTimeout(() => setDy(0), 260)
    } else setDy(0)
  }

  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      <RD.Portal>
        <RD.Overlay
          className="fixed inset-0 z-50 bg-[rgba(12,18,15,0.38)] data-[state=closed]:animate-[fade_220ms_ease-in_reverse_both] data-[state=open]:animate-[fade_260ms_ease-out]"
          style={{ opacity: dy > 0 ? Math.max(0.2, 1 - dy / 400) : undefined }}
        />
        <RD.Content
          ref={panel}
          {...(description ? {} : { 'aria-describedby': undefined })}
          className={cn(
            'fixed inset-x-0 bottom-0 z-50 mx-auto flex max-w-[640px] flex-col rounded-t-[22px] bg-surface shadow-[0_-8px_40px_rgba(12,18,15,0.18)] outline-none',
            'pb-[env(safe-area-inset-bottom)]',
            size === 'large' ? 'h-[92dvh]' : 'max-h-[88dvh]',
            !dragging &&
              'transition-transform duration-[360ms] [transition-timing-function:cubic-bezier(0.32,0.72,0,1)]',
            'data-[state=open]:animate-[sheet-in_460ms_cubic-bezier(0.32,0.72,0,1)] data-[state=closed]:animate-[sheet-out_240ms_cubic-bezier(0.4,0,1,1)_both]',
            className,
          )}
          style={{ transform: dy ? `translateY(${dy}px)` : undefined }}
        >
          <div
            className="shrink-0 cursor-grab touch-none select-none active:cursor-grabbing"
            onPointerDown={start}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
          >
            <div className="flex justify-center pb-1 pt-2" aria-hidden>
              <span className="h-[5px] w-9 rounded-full bg-[rgba(60,60,67,0.3)]" />
            </div>
            {title ? (
              <div className={cn('px-5 pb-2 pt-1', hideTitle && 'sr-only')}>
                <RD.Title className="text-center text-[17px] font-semibold text-ink">{title}</RD.Title>
                {description && (
                  <RD.Description className="mt-1 text-center text-[13px] text-muted">
                    {description}
                  </RD.Description>
                )}
              </div>
            ) : (
              <RD.Title className="sr-only">Панель</RD.Title>
            )}
          </div>
          <div ref={body} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">
            {children}
          </div>
          {footer && <div className="shrink-0 border-t border-border bg-raised px-4 py-3">{footer}</div>}
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  )
}
