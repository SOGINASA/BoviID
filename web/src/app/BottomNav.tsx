import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import * as DM from '@radix-ui/react-dropdown-menu'
import {
  ArrowRightLeft,
  Baby,
  ClipboardCheck,
  Heart,
  LogOut,
  Pill,
  Plus,
  Syringe,
  type LucideIcon,
} from 'lucide-react'
import { ActionSheet } from '@/mobile/ActionSheet'
import { haptic } from '@/mobile/haptics'
import { usePhone } from '@/mobile/useMedia'
import { useAuth } from './auth'
import { EVENT_KINDS } from '@/features/events/catalog'
import { cn } from '@/lib/cn'

export interface BarItem {
  to: string
  label: string
  icon: LucideIcon
  count?: number | null
}

/**
 * Floating «drop» tab bar for tablets and phones.
 * A turquoise drop flows under the active tab (springy stretch on change);
 * the «+» button sits in the centre, slightly raised above the capsule.
 */
export function BottomNav({ items }: { items: BarItem[] }) {
  const loc = useLocation()
  const bar = useRef<HTMLDivElement>(null)
  const [drop, setDrop] = useState<{ x: number; w: number } | null>(null)
  const [stretch, setStretch] = useState(0)
  const prevX = useRef<number | null>(null)

  const half = Math.ceil(items.length / 2)
  const left = items.slice(0, half)
  const right = items.slice(half)
  const activeIdx = items.findIndex((i) => loc.pathname === i.to || loc.pathname.startsWith(i.to + '/'))

  useLayoutEffect(() => {
    const measure = () => {
      const el = bar.current?.querySelector<HTMLElement>('[data-active="true"]')
      if (!el || !bar.current) return setDrop(null)
      const x = el.offsetLeft + el.offsetWidth / 2
      const w = Math.min(64, el.offsetWidth - 8)
      if (prevX.current != null && prevX.current !== x) setStretch((s) => s + 1)
      prevX.current = x
      setDrop({ x, w })
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [activeIdx, items.length])

  const renderItem = (i: BarItem, idx: number) => {
    const Icon = i.icon
    const active = idx === activeIdx
    return (
      <NavLink
        key={i.to}
        to={i.to}
        data-active={active}
        aria-current={active ? 'page' : undefined}
        onClick={() => !active && haptic.tick()}
        className="group relative z-10 flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-[3px] outline-none"
      >
        <span className="relative grid h-8 w-8 place-items-center">
          <Icon
            size={21}
            strokeWidth={active ? 2.3 : 1.9}
            aria-hidden
            className={cn(
              'transition-[transform,color] duration-300 [transition-timing-function:var(--ease-spring)] group-active:scale-90',
              active ? '-translate-y-[1px] scale-110 text-white' : 'text-muted group-hover:text-ink',
            )}
          />
          {i.count != null && i.count > 0 && (
            <span
              title={`${i.count}`}
              className={cn(
                'absolute right-0 top-0.5 h-2 w-2 rounded-full ring-2 transition-colors duration-300',
                active ? 'bg-gold ring-accent' : 'bg-gold ring-surface',
              )}
            >
              <span className="sr-only">{i.count} в работе</span>
            </span>
          )}
        </span>
        <span
          className={cn(
            'max-w-full truncate px-1 text-[11px] leading-none transition-[color,font-weight] duration-200',
            active ? 'font-semibold text-accent-ink' : 'text-muted',
          )}
        >
          {i.label}
        </span>
      </NavLink>
    )
  }

  return (
    <nav
      aria-label="Основное"
      className={cn(
        'pointer-events-none fixed inset-x-0 bottom-0 z-30 hidden px-3 pb-[max(12px,env(safe-area-inset-bottom))] tablet:block',
      )}
    >
      <div
        ref={bar}
        className="pointer-events-auto relative mx-auto flex h-[64px] max-w-[520px] items-stretch rounded-full border border-[rgba(28,36,32,0.08)] bg-[rgba(255,255,255,0.88)] px-2 shadow-[0_10px_30px_-8px_rgba(28,36,32,0.28),0_2px_6px_rgba(28,36,32,0.06)] backdrop-blur-xl backdrop-saturate-150"
      >
        {/* the drop: sits behind the icon of the active tab */}
        {drop && (
          <span
            aria-hidden
            className="pointer-events-none absolute top-[9px] h-[30px] rounded-full bg-accent shadow-[0_6px_14px_-4px_rgba(11,110,117,0.6)] transition-[left,width] duration-500 [transition-timing-function:var(--ease-spring)]"
            style={{ left: drop.x - drop.w / 2, width: drop.w } as CSSProperties}
          >
            <span
              key={stretch}
              className="absolute inset-0 rounded-full bg-accent animate-[drop-stretch_520ms_var(--ease-out)]"
            />
          </span>
        )}

        {left.map((i, k) => renderItem(i, k))}
        <AddButton />
        {right.map((i, k) => renderItem(i, half + k))}
      </div>
    </nav>
  )
}

const KIND_ICON: Record<string, LucideIcon> = {
  treatment: Pill,
  insemination: Heart,
  'pregnancy-check': ClipboardCheck,
  calving: Baby,
  movement: ArrowRightLeft,
  'vet-bulk': Syringe,
  disposal: LogOut,
}

function AddButton() {
  const { can } = useAuth()
  const nav = useNavigate()
  const phone = usePhone()
  const [sheet, setSheet] = useState(false)
  const kinds = EVENT_KINDS.filter((k) => can(k.permission))
  if (!kinds.length) return null
  const btnCls = cn(
    'group relative -mt-5 grid h-[52px] w-[52px] place-items-center rounded-full bg-accent text-white outline-none',
    'shadow-[0_0_0_4px_#fff,0_10px_20px_-6px_rgba(11,110,117,0.65)]',
    'transition-[transform,background-color] duration-300 [transition-timing-function:var(--ease-spring)]',
    'active:scale-90 data-[state=open]:bg-accent-hover focus-visible:shadow-[0_0_0_4px_#fff,0_0_0_7px_var(--accent)]',
  )
  const plus = (
    <Plus
      size={24}
      strokeWidth={2.4}
      aria-hidden
      className="relative transition-transform duration-300 [transition-timing-function:var(--ease-spring)] group-data-[state=open]:rotate-[135deg]"
    />
  )

  if (phone)
    return (
      <div className="relative z-10 flex w-[64px] shrink-0 items-center justify-center">
        <button
          type="button"
          aria-label="Внести событие"
          data-state={sheet ? 'open' : 'closed'}
          onClick={() => {
            haptic.tick()
            setSheet(true)
          }}
          className={btnCls}
        >
          {plus}
        </button>
        <ActionSheet
          open={sheet}
          onOpenChange={setSheet}
          title="Внести событие"
          actions={kinds.map((k) => ({
            label: k.title,
            icon: KIND_ICON[k.type],
            destructive: k.type === 'disposal',
            onSelect: () => nav(`/events/new/${k.type}`),
          }))}
        />
      </div>
    )

  return (
    <div className="relative z-10 flex w-[64px] shrink-0 items-center justify-center">
      <DM.Root>
        <DM.Trigger
          aria-label="Внести событие"
          className={cn(
            'group relative -mt-5 grid h-[52px] w-[52px] place-items-center rounded-full bg-accent text-white outline-none',
            'shadow-[0_0_0_4px_#fff,0_10px_20px_-6px_rgba(11,110,117,0.65)]',
            'transition-[transform,background-color] duration-300 [transition-timing-function:var(--ease-spring)]',
            'active:scale-90 data-[state=open]:bg-accent-hover focus-visible:shadow-[0_0_0_4px_#fff,0_0_0_7px_var(--accent)]',
          )}
        >
          <Plus
            size={24}
            strokeWidth={2.4}
            aria-hidden
            className="relative transition-transform duration-300 [transition-timing-function:var(--ease-spring)] group-data-[state=open]:rotate-[135deg]"
          />
        </DM.Trigger>
        <DM.Portal>
          <DM.Content
            side="top"
            align="center"
            sideOffset={14}
            collisionPadding={12}
            className="z-50 w-[min(300px,calc(100vw-24px))] origin-bottom rounded-xl border border-border bg-surface p-1.5 shadow-pop data-[state=open]:animate-[sheet-up_320ms_var(--ease-spring)]"
          >
            <div className="eyebrow px-3 pb-1 pt-2">Внести событие</div>
            {kinds.map((k, i) => (
              <DM.Item
                key={k.type}
                onSelect={() => nav(`/events/new/${k.type}`)}
                className="enter flex h-12 cursor-pointer items-center rounded-lg px-3 text-md outline-none transition-colors data-[highlighted]:bg-accent-soft data-[highlighted]:text-accent-ink"
                style={{ '--i': i } as CSSProperties}
              >
                {k.title}
              </DM.Item>
            ))}
          </DM.Content>
        </DM.Portal>
      </DM.Root>
    </div>
  )
}
