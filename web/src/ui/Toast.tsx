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
              'flex items-center gap-3 rounded-lg bg-ink py-3 pl-4 pr-2 text-md text-white shadow-pop',
              'data-[state=open]:animate-[slide-in_320ms_var(--ease-spring)] data-[state=closed]:animate-[fade_160ms_reverse] data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)]',
            )}
          >
            <span
              aria-hidden
              className={cn(
                'grid h-6 w-6 shrink-0 place-items-center rounded-full',
                { ok: 'bg-[#2f6b3f]', danger: 'bg-danger', info: 'bg-accent' }[t.tone],
              )}
            >
              {t.tone === 'danger' ? (
                <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none">
                  <path d="M8 4v5M8 11.5v.5" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
                </svg>
              ) : (
                <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none">
                  <path
                    d="M3.5 8.5l3 3 6-7"
                    stroke="#fff"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
            </span>
            <RT.Description className="flex-1">{t.text}</RT.Description>
            {t.action && (
              <RT.Action altText={t.action.label} asChild>
                <button
                  className="rounded-full bg-white/0 px-3 py-1 text-sm font-medium text-[#9fd8d3] transition-colors hover:bg-[rgba(255,255,255,.1)]"
                  onClick={t.action.onClick}
                >
                  {t.action.label}
                </button>
              </RT.Action>
            )}
            <RT.Close
              aria-label="Закрыть"
              className="rounded-full p-1.5 opacity-60 transition-opacity hover:opacity-100"
            >
              <X size={14} />
            </RT.Close>
          </RT.Root>
        ))}
        <RT.Viewport className="fixed bottom-4 right-4 z-[60] flex w-[min(440px,calc(100vw-32px))] flex-col gap-2 outline-none tablet:bottom-[calc(var(--bottombar-h)+12px)]" />
      </RT.Provider>
    </Ctx.Provider>
  )
}
