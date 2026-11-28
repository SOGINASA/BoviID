import * as RT from '@radix-ui/react-tabs'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/cn'

export const Tabs = RT.Root
export const TabPanel = ({
  value,
  children,
  className,
}: {
  value: string
  children: ReactNode
  className?: string
}) => (
  <RT.Content
    value={value}
    className={cn(
      'pt-6 focus-visible:shadow-none data-[state=active]:animate-[enter_360ms_var(--ease-out)_backwards]',
      className,
    )}
  >
    {children}
  </RT.Content>
)

/** Underline tabs with a sliding indicator that follows the active tab. */
export function TabList({
  tabs,
  value,
}: {
  tabs: { value: string; label: string; count?: number | null }[]
  value?: string
}) {
  const list = useRef<HTMLDivElement>(null)
  const [ind, setInd] = useState<{ left: number; width: number } | null>(null)

  useLayoutEffect(() => {
    const el = list.current?.querySelector<HTMLElement>('[data-state="active"]')
    if (!el || !list.current) return
    setInd({ left: el.offsetLeft, width: el.offsetWidth })
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [value, tabs.length])

  return (
    <div className="-mx-1 overflow-x-auto px-1 [scrollbar-width:none]">
      <RT.List
        ref={list}
        className="relative flex min-w-max gap-1 border-b border-[rgba(51,51,51,0.14)]"
        aria-label="Разделы паспорта"
      >
        {tabs.map((t) => (
          <RT.Trigger
            key={t.value}
            value={t.value}
            className={cn(
              'relative -mb-px flex h-11 items-center gap-1.5 whitespace-nowrap rounded-t-sm px-3 text-md text-muted transition-colors tablet:h-12',
              'hover:text-ed-graphite data-[state=active]:font-medium data-[state=active]:text-ed-graphite',
            )}
          >
            {t.label}
            {t.count != null && (
              <span className="rounded-full bg-[rgba(51,51,51,0.07)] px-1.5 text-xs text-ed-graphite">
                {t.count}
              </span>
            )}
          </RT.Trigger>
        ))}
        {ind && (
          <span
            aria-hidden
            className="pointer-events-none absolute bottom-[-1px] h-[3px] rounded-full bg-ed-graphite transition-[left,width] duration-300 ease-out"
            style={{ left: ind.left + 8, width: ind.width - 16 }}
          />
        )}
      </RT.List>
    </div>
  )
}
