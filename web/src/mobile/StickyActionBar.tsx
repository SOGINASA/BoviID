import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

/**
 * Primary action pinned to the bottom of a form on phones (iOS «Done» bar):
 * always reachable with the thumb, sits above the home indicator, translucent material.
 * Renders inline on wider screens.
 */
export function StickyActionBar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'phone:fixed phone:inset-x-0 phone:bottom-0 phone:z-30 phone:border-t phone:border-[rgba(60,60,67,0.14)] phone:bg-[rgba(245,241,232,0.86)] phone:px-4 phone:pb-[max(12px,env(safe-area-inset-bottom))] phone:pt-3 phone:backdrop-blur-xl phone:backdrop-saturate-150',
        'phone:animate-[sheet-in_420ms_cubic-bezier(0.32,0.72,0,1)]',
        className,
      )}
    >
      {children}
    </div>
  )
}
