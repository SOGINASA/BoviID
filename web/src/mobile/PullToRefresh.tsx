import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { cn } from '@/lib/cn'
import { Horn } from '@/ui/brand'
import { haptic } from './haptics'

const THRESHOLD = 72
const MAX = 120

/**
 * Pull to refresh (iOS Mail / Notes): drag down at the very top, the horn ornament
 * winds up with the pull, a tick at the threshold, release → refetch active queries.
 */
export function PullToRefresh({ children, disabled }: { children: ReactNode; disabled?: boolean }) {
  const qc = useQueryClient()
  const [pull, setPull] = useState(0)
  const [busy, setBusy] = useState(false)
  const st = useRef<{ y: number; armed: boolean; ticked: boolean } | null>(null)

  useEffect(() => {
    if (disabled) return
    const down = (e: TouchEvent) => {
      if (window.scrollY > 0 || busy) return
      if ((e.target as HTMLElement).closest('[role="dialog"], input, textarea, select, [data-no-ptr]')) return
      st.current = { y: e.touches[0].clientY, armed: false, ticked: false }
    }
    const move = (e: TouchEvent) => {
      const s = st.current
      if (!s) return
      const d = e.touches[0].clientY - s.y
      if (d <= 0 || window.scrollY > 0) {
        if (s.armed) setPull(0)
        st.current = null
        return
      }
      s.armed = true
      // resistance: the further you pull, the slower it moves
      const p = Math.min(MAX, d * 0.5)
      if (p >= THRESHOLD && !s.ticked) {
        s.ticked = true
        haptic.tick()
      }
      if (p < THRESHOLD) s.ticked = false
      setPull(p)
      if (e.cancelable) e.preventDefault()
    }
    const up = async () => {
      const s = st.current
      st.current = null
      if (!s?.armed) return
      if (pullRef.current >= THRESHOLD) {
        setBusy(true)
        setPull(56)
        await Promise.all([qc.refetchQueries({ type: 'active' }), new Promise((r) => setTimeout(r, 600))])
        haptic.success()
        setBusy(false)
      }
      setPull(0)
    }
    window.addEventListener('touchstart', down, { passive: true })
    window.addEventListener('touchmove', move, { passive: false })
    window.addEventListener('touchend', up)
    window.addEventListener('touchcancel', up)
    return () => {
      window.removeEventListener('touchstart', down)
      window.removeEventListener('touchmove', move)
      window.removeEventListener('touchend', up)
      window.removeEventListener('touchcancel', up)
    }
  }, [disabled, busy, qc])

  const pullRef = useRef(0)
  pullRef.current = pull
  const progress = Math.min(1, pull / THRESHOLD)
  const settling = !st.current

  return (
    <>
      <div
        aria-hidden={!busy}
        role="status"
        className="pointer-events-none fixed inset-x-0 z-20 flex justify-center"
        style={{ top: 'calc(env(safe-area-inset-top) + 52px)' }}
      >
        <span
          className={cn(
            'mt-2 grid h-9 w-9 place-items-center rounded-full bg-surface text-gold shadow-card',
            settling && 'transition-[transform,opacity] duration-300',
          )}
          style={{
            opacity: busy ? 1 : progress,
            transform: `translateY(${pull * 0.55 - 40}px) scale(${0.6 + progress * 0.4})`,
          }}
        >
          <Horn
            className={cn('h-4 w-7', busy && 'animate-[spin_0.9s_linear_infinite]')}
            strokeWidth={4}
            style={busy ? undefined : { transform: `rotate(${progress * 270}deg)` }}
          />
          <span className="sr-only">{busy ? 'Обновляем данные' : ''}</span>
        </span>
      </div>
      <div
        className={cn(
          settling &&
            'transition-transform duration-300 [transition-timing-function:cubic-bezier(0.32,0.72,0,1)]',
        )}
        style={{ transform: pull ? `translateY(${pull * 0.55}px)` : undefined }}
      >
        {children}
      </div>
    </>
  )
}
