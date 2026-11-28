import { useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/lib/cn'
import { haptic } from './haptics'

interface Option<V extends string> {
  value: V
  label: string
  count?: number | null
}

/**
 * iOS segmented control: a white thumb slides between segments with a soft spring.
 * `scroll` mode is for many segments (passport tabs): chips scroll horizontally,
 * the thumb follows and the active chip is kept in view.
 */
export function SegmentedControl<V extends string>({
  value,
  onChange,
  options,
  label,
  scroll,
  className,
}: {
  value: V
  onChange: (v: V) => void
  options: Option<V>[]
  label: string
  scroll?: boolean
  className?: string
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null)

  useLayoutEffect(() => {
    const measure = () => {
      const el = wrap.current?.querySelector<HTMLElement>('[aria-checked="true"]')
      if (!el) return
      setThumb({ x: el.offsetLeft, w: el.offsetWidth })
      if (scroll) el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' })
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [value, scroll, options.length])

  return (
    <div
      className={cn(
        scroll && '-mx-4 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        className,
      )}
    >
      <div
        ref={wrap}
        role="radiogroup"
        aria-label={label}
        className={cn(
          'relative flex rounded-[10px] bg-[rgba(118,118,128,0.12)] p-[2px]',
          scroll ? 'w-max min-w-full' : 'w-full',
        )}
      >
        {thumb && (
          <span
            aria-hidden
            className="absolute bottom-[2px] top-[2px] rounded-[8px] bg-surface shadow-[0_3px_8px_rgba(0,0,0,0.12),0_3px_1px_rgba(0,0,0,0.04)] transition-[left,width] duration-[380ms] [transition-timing-function:cubic-bezier(0.32,0.72,0,1)]"
            style={{ left: thumb.x, width: thumb.w }}
          />
        )}
        {options.map((o) => {
          const on = o.value === value
          return (
            <button
              key={o.value}
              role="radio"
              aria-checked={on}
              onClick={() => {
                if (!on) haptic.tick()
                onChange(o.value)
              }}
              className={cn(
                'relative z-10 flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] px-3.5 text-[13px] transition-[color,transform] duration-200 active:scale-[0.96]',
                scroll ? 'shrink-0' : 'min-w-0 flex-1',
                on ? 'font-semibold text-ink' : 'font-medium text-muted',
              )}
            >
              {o.label}
              {o.count != null && o.count > 0 && (
                <span className="text-[11px] font-medium text-faint">{o.count}</span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
