import * as RT from '@radix-ui/react-toast'
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/cn'

interface ToastItem {
  id: number
  text: string
  tone: 'ok' | 'danger' | 'info'
  action?: { label: string; onClick: () => void }
}

const Ctx = createContext<(t: Omit<ToastItem, 'id'>) => void>(() => {})
export const useToast = () => useContext(Ctx)

let n = 0

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const push = useCallback((t: Omit<ToastItem, 'id'>) => setItems((xs) => [...xs, { ...t, id: ++n }]), [])
  const drop = (id: number) => setItems((xs) => xs.filter((x) => x.id !== id))
  return (
    <Ctx.Provider value={push}>
      <RT.Provider swipeDirection="right" duration={6000}>
        {children}
        {items.map((t) => (
          <RT.Root
            key={t.id}
            onOpenChange={(o) => !o && drop(t.id)}
            className={cn(
              'flex items-center gap-3 rounded border border-border bg-ink py-3 pl-4 pr-2 text-base text-white shadow-pop',
              'data-[state=open]:animate-[pop_160ms_ease-out]',
            )}
          >
            <span aria-hidden className={cn('h-2 w-2 shrink-0 rounded-full', { ok: 'bg-ok-soft', danger: 'bg-danger-soft', info: 'bg-info-soft' }[t.tone])} />
            <RT.Description className="flex-1">{t.text}</RT.Description>
            {t.action && (
              <RT.Action altText={t.action.label} asChild>
                <button className="rounded px-2 py-1 text-sm font-medium underline-offset-2 hover:underline" onClick={t.action.onClick}>
                  {t.action.label}
                </button>
              </RT.Action>
            )}
            <RT.Close aria-label="Закрыть" className="rounded p-1.5 opacity-70 hover:opacity-100">
              <X size={14} />
            </RT.Close>
          </RT.Root>
        ))}
        <RT.Viewport className="fixed bottom-4 right-4 z-[60] flex w-[min(440px,calc(100vw-32px))] flex-col gap-2 outline-none tablet:bottom-[calc(var(--bottombar-h)+12px)]" />
      </RT.Provider>
    </Ctx.Provider>
  )
}
