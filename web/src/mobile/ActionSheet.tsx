import type { ReactNode } from 'react'
import * as RD from '@radix-ui/react-dialog'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/cn'
import { haptic } from './haptics'

export interface SheetAction {
  label: string
  icon?: LucideIcon
  onSelect: () => void
  destructive?: boolean
  hint?: string
}

interface Props {
  open: boolean
  onOpenChange: (v: boolean) => void
  title?: string
  message?: ReactNode
  actions: SheetAction[]
  cancelLabel?: string
}

/**
 * iOS Action Sheet: a grouped card of actions + a separate bold «Отмена».
 * Big 57px rows, pressed state, destructive actions in red.
 */
export function ActionSheet({ open, onOpenChange, title, message, actions, cancelLabel = 'Отмена' }: Props) {
  const pick = (a: SheetAction) => {
    haptic.tick()
    onOpenChange(false)
    // let the sheet start closing before navigating — feels native
    setTimeout(a.onSelect, 120)
  }
  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      <RD.Portal>
        <RD.Overlay className="fixed inset-0 z-50 bg-[rgba(12,18,15,0.38)] data-[state=closed]:animate-[fade_200ms_ease-in_reverse_both] data-[state=open]:animate-[fade_240ms_ease-out]" />
        <RD.Content
          aria-describedby={undefined}
          className={cn(
            'fixed inset-x-0 bottom-0 z-50 mx-auto max-w-[480px] px-2 pb-[max(8px,env(safe-area-inset-bottom))] outline-none',
            'data-[state=open]:animate-[sheet-in_420ms_cubic-bezier(0.32,0.72,0,1)] data-[state=closed]:animate-[sheet-out_220ms_cubic-bezier(0.4,0,1,1)_both]',
          )}
        >
          <div className="overflow-hidden rounded-[14px] bg-[rgba(255,255,255,0.94)] backdrop-blur-xl">
            {(title || message) && (
              <div className="border-b border-[rgba(60,60,67,0.18)] px-4 py-3.5 text-center">
                {title ? (
                  <RD.Title className="text-[13px] font-semibold text-muted">{title}</RD.Title>
                ) : (
                  <RD.Title className="sr-only">Действия</RD.Title>
                )}
                {message && <div className="mt-0.5 text-[13px] text-muted">{message}</div>}
              </div>
            )}
            {!title && !message && <RD.Title className="sr-only">Действия</RD.Title>}
            {actions.map((a, i) => {
              const Icon = a.icon
              return (
                <button
                  key={a.label}
                  onClick={() => pick(a)}
                  className={cn(
                    'enter flex min-h-[57px] w-full items-center justify-center gap-2.5 px-4 text-[19px] transition-colors active:bg-[rgba(60,60,67,0.12)]',
                    i > 0 && 'border-t border-[rgba(60,60,67,0.18)]',
                    a.destructive ? 'text-danger' : 'text-accent',
                  )}
                  style={{ '--i': i } as React.CSSProperties}
                >
                  {Icon && <Icon size={21} aria-hidden />}
                  <span>{a.label}</span>
                  {a.hint && <span className="text-[13px] text-faint">{a.hint}</span>}
                </button>
              )
            })}
          </div>
          <RD.Close className="mt-2 flex min-h-[57px] w-full items-center justify-center rounded-[14px] bg-surface text-[19px] font-semibold text-accent transition-colors active:bg-sunken">
            {cancelLabel}
          </RD.Close>
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  )
}
