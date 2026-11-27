import * as RD from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

interface DialogProps {
  open: boolean
  onOpenChange: (v: boolean) => void
  title: string
  description?: ReactNode
  children: ReactNode
  footer?: ReactNode
  width?: 'sm' | 'md' | 'lg'
}

export function Dialog({ open, onOpenChange, title, description, children, footer, width = 'md' }: DialogProps) {
  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      <RD.Portal>
        <RD.Overlay className="fixed inset-0 z-40 bg-[rgba(31,36,33,0.32)] data-[state=open]:animate-[fade_140ms_ease-out]" />
        <RD.Content
          className={cn(
            'fixed left-1/2 top-[10vh] z-50 max-h-[80vh] w-[calc(100vw-32px)] -translate-x-1/2 overflow-y-auto rounded-lg border border-border bg-surface shadow-pop',
            'data-[state=open]:animate-[pop_160ms_ease-out]',
            { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl' }[width],
          )}
        >
          <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
            <div>
              <RD.Title className="text-lg font-semibold">{title}</RD.Title>
              {description && <RD.Description className="mt-0.5 text-sm text-muted">{description}</RD.Description>}
            </div>
            <RD.Close className="-m-2 rounded p-2 text-muted hover:bg-sunken hover:text-ink" aria-label="Закрыть">
              <X size={16} />
            </RD.Close>
          </div>
          <div className="px-5 py-4">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>}
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  )
}
