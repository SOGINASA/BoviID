import * as RT from '@radix-ui/react-tabs'
import { cn } from '@/lib/cn'
import type { ReactNode } from 'react'

export const Tabs = RT.Root
export const TabPanel = ({ value, children, className }: { value: string; children: ReactNode; className?: string }) => (
  <RT.Content value={value} className={cn('pt-5 focus-visible:shadow-none', className)}>
    {children}
  </RT.Content>
)

export function TabList({ tabs }: { tabs: { value: string; label: string; count?: number | null }[] }) {
  return (
    <div className="-mx-1 overflow-x-auto px-1">
      <RT.List className="flex min-w-max gap-6 border-b border-border" aria-label="Разделы паспорта">
        {tabs.map((t) => (
          <RT.Trigger
            key={t.value}
            value={t.value}
            className={cn(
              'relative -mb-px flex h-10 items-center gap-1.5 whitespace-nowrap border-b-2 border-transparent text-base text-muted transition-colors tablet:h-12',
              'hover:text-ink data-[state=active]:border-accent data-[state=active]:font-medium data-[state=active]:text-ink',
            )}
          >
            {t.label}
            {t.count != null && <span className="text-sm text-faint">{t.count}</span>}
          </RT.Trigger>
        ))}
      </RT.List>
    </div>
  )
}
