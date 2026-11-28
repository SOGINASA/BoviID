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
const DURATION = 6000

const ICON_BG = { ok: 'bg-[#3f9a5c]', danger: 'bg-danger', info: 'bg-accent' } as const

/**
 * Notifications drop in from the top centre (iOS banner feel): dark capsule,
 * spring entrance, swipe up to dismiss, a thin line shows the time left
 * (paused while hovered/focused — Radix pauses its timer too).
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const push = useCallback(
    (t: Omit<ToastItem, 'id'>) => setItems((xs) => [...xs, { ...t, id: ++n }].slice(-3)),
    [],
  )
  const drop = (id: number) => setItems((xs) => xs.filter((x) => x.id !== id))
  return (
    <Ctx.Provider value={push}>
      <RT.Provider swipeDirection="up" duration={DURATION} label="Уведомление">
        {children}
        {items.map((t) => (
          <RT.Root
            key={t.id}
            onOpenChange={(o) => !o && drop(t.id)}
            className={cn(
              'group/toast pointer-events-auto relative flex w-full items-center gap-3 overflow-hidden rounded-[22px] py-2.5 pl-2.5 pr-2 text-[15px] text-white',
              'bg-[rgba(24,30,27,0.94)] shadow-[0_14px_40px_-10px_rgba(12,18,15,0.55),0_2px_8px_rgba(12,18,15,0.2)] ring-1 ring-[rgba(255,255,255,0.06)] backdrop-blur-xl',
              'data-[state=open]:animate-[toast-in_520ms_cubic-bezier(0.34,1.4,0.64,1)]',
              'data-[state=closed]:animate-[toast-out_260ms_cubic-bezier(0.4,0,1,1)_forwards]',
              'data-[swipe=move]:translate-y-[var(--radix-toast-swipe-move-y)]',
              'data-[swipe=cancel]:translate-y-0 data-[swipe=cancel]:transition-transform data-[swipe=cancel]:duration-200',
              'data-[swipe=end]:animate-[toast-swipe-out_200ms_ease-out_forwards]',
            )}
          >
            <span
              aria-hidden
              className={cn(
                'grid h-8 w-8 shrink-0 place-items-center rounded-full animate-[toast-icon_480ms_cubic-bezier(0.34,1.56,0.64,1)_120ms_backwards]',
                ICON_BG[t.tone],
              )}
            >
              {t.tone === 'danger' ? (
                <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none">
                  <path d="M8 4v5M8 11.5v.5" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
                </svg>
              ) : (
                <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none">
                  <path
                    d="M3.5 8.5l3 3 6-7"
                    stroke="#fff"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="animate-[toast-check_360ms_ease-out_260ms_forwards] [stroke-dasharray:16] [stroke-dashoffset:16]"
                  />
                </svg>
              )}
            </span>
            <RT.Description className="min-w-0 flex-1 leading-[20px]">{t.text}</RT.Description>
            {t.action && (
              <RT.Action altText={t.action.label} asChild>
                <button
                  className="shrink-0 rounded-full bg-[rgba(255,255,255,0.12)] px-3.5 py-1.5 text-[14px] font-semibold text-white transition-[background-color,transform] hover:bg-[rgba(255,255,255,0.2)] active:scale-95"
                  onClick={t.action.onClick}
                >
                  {t.action.label}
                </button>
              </RT.Action>
            )}
            <RT.Close
              aria-label="Закрыть"
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[rgba(255,255,255,0.6)] transition-colors hover:bg-[rgba(255,255,255,0.1)] hover:text-white"
            >
              <X size={15} />
            </RT.Close>
            {/* time left */}
            <span
              aria-hidden
              className="absolute inset-x-5 bottom-[3px] h-[2px] origin-left animate-[toast-timer_linear_forwards] rounded-full bg-[rgba(255,255,255,0.28)] group-focus-within/toast:[animation-play-state:paused] group-hover/toast:[animation-play-state:paused]"
              style={{ animationDuration: `${DURATION}ms` }}
            />
          </RT.Root>
        ))}
        <RT.Viewport
          className={cn(
            'pointer-events-none fixed left-1/2 z-[70] flex w-[min(460px,calc(100vw-24px))] -translate-x-1/2 flex-col gap-2 outline-none',
            'top-[calc(env(safe-area-inset-top)+10px)] sm:top-4',
          )}
        />
      </RT.Provider>
    </Ctx.Provider>
  )
}
