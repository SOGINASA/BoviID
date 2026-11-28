import { useEffect, useRef, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { useNavTitle } from './TitleContext'

/**
 * iOS «Large Title»: big bold title at the top of the scroll view.
 * Once it slides under the navigation bar, the bar fades in a compact copy.
 */
export function LargeTitle({
  children,
  text,
  sub,
  className,
  titleClassName,
}: {
  children: ReactNode
  text: string | null
  sub?: ReactNode
  className?: string
  titleClassName?: string
}) {
  const { setTitle, setCollapsed } = useNavTitle()
  const ref = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    setTitle(text)
    setCollapsed(false)
    return () => {
      setTitle(null)
      setCollapsed(false)
    }
  }, [text, setTitle, setCollapsed])

  useEffect(() => {
    const el = ref.current
    if (!el || !('IntersectionObserver' in window)) return
    // the nav bar is ~52px + safe area; treat the title as gone when its baseline passes it
    const io = new IntersectionObserver(([e]) => setCollapsed(!e.isIntersecting), {
      rootMargin: '-60px 0px 0px 0px',
      threshold: 0,
    })
    io.observe(el)
    return () => io.disconnect()
  }, [setCollapsed])

  return (
    <div className={cn('pb-1 pt-1', className)}>
      <h1
        ref={ref}
        className={cn(
          'font-display text-[34px] font-bold leading-[41px] tracking-[-0.02em] text-ink',
          titleClassName,
        )}
      >
        {children}
      </h1>
      {sub && <p className="mt-1 text-[15px] leading-[20px] text-muted">{sub}</p>}
    </div>
  )
}
