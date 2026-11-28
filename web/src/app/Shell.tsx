import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import * as DM from '@radix-ui/react-dropdown-menu'
import {
  Sigma,
  CalendarCheck,
  HeartPulse,
  ChevronDown,
  ClipboardList,
  FileUp,
  LogOut,
  Plus,
  ScrollText,
  Table2,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { useIssueCounts, useToday } from '@/api/queries'
import { cn } from '@/lib/cn'
import { date, ROLE_TITLE } from '@/lib/format'
import { Logo, OrnamentBand } from '@/ui/brand'
import { useAuth } from './auth'
import { GlobalSearch } from './GlobalSearch'
import { BottomNav } from './BottomNav'
import { EVENT_KINDS } from '@/features/events/catalog'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  count?: number | null
}

function useNav(): { main: NavItem[]; admin: NavItem[] } {
  const { can } = useAuth()
  const today = useToday()
  const issues = useIssueCounts(can('imports:read'))
  const todayCount = today.data?.lists.reduce((s, l) => s + l.total, 0) ?? null
  const main: NavItem[] = [
    { to: '/today', label: 'Сегодня', icon: CalendarCheck, count: todayCount },
    { to: '/herd', label: 'Стадо', icon: ClipboardList },
    { to: '/animals', label: 'Животные', icon: Table2 },
  ]
  if (can('imports:read'))
    main.push({ to: '/imports', label: 'Импорт', icon: FileUp, count: issues.data?.total_open ?? null })
  if (can('repro:read')) main.push({ to: '/herd/reproduction', label: 'Быки и техники', icon: HeartPulse })
  if (can('repro:read')) main.push({ to: '/herd/model', label: 'Модель прогноза', icon: Sigma })
  const admin: NavItem[] = []
  if (can('users:write')) admin.push({ to: '/admin/users', label: 'Пользователи', icon: Users })
  if (can('audit:read')) admin.push({ to: '/admin/audit', label: 'Журнал изменений', icon: ScrollText })
  return { main, admin }
}

function SideLink({ item }: { item: NavItem }) {
  const Icon = item.icon
  return (
    <NavLink
      to={item.to}
      className={({ isActive }) =>
        cn(
          'group relative flex h-10 items-center gap-3 rounded-lg px-3 text-md transition-[background-color,color,box-shadow] duration-200',
          isActive
            ? 'bg-surface font-medium text-accent-ink shadow-card'
            : 'text-ink hover:bg-[rgba(28,36,32,0.045)]',
        )
      }
    >
      {({ isActive }) => (
        <>
          <span
            aria-hidden
            className={cn(
              'absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-accent transition-[opacity,transform] duration-300',
              isActive ? 'scale-y-100 opacity-100' : 'scale-y-0 opacity-0',
            )}
          />
          <Icon
            size={18}
            aria-hidden
            className={cn(
              'transition-transform duration-200 group-hover:scale-110',
              isActive ? 'text-accent' : 'text-muted',
            )}
          />
          <span className="flex-1">{item.label}</span>
          {item.count != null && item.count > 0 && (
            <span
              className={cn(
                'rounded-full px-2 text-xs leading-5',
                isActive ? 'bg-accent-soft text-accent-ink' : 'bg-[rgba(28,36,32,0.06)] text-muted',
              )}
            >
              {item.count}
            </span>
          )}
        </>
      )}
    </NavLink>
  )
}

function AddMenu({ variant }: { variant: 'side' | 'bar' }) {
  const { can } = useAuth()
  const nav = useNavigate()
  const kinds = EVENT_KINDS.filter((k) => can(k.permission))
  if (!kinds.length) return null
  return (
    <DM.Root>
      <DM.Trigger
        className={cn(
          'group flex items-center justify-center gap-2 rounded-lg bg-accent font-medium text-white shadow-[0_4px_14px_-6px_rgba(11,110,117,.7)]',
          'transition-[background-color,transform,box-shadow] duration-150 hover:bg-accent-hover active:scale-[0.97] data-[state=open]:bg-accent-hover',
          variant === 'side' ? 'h-11 w-full px-3 text-md' : 'h-12 w-12 shrink-0 rounded-full',
        )}
        aria-label="Внести событие"
      >
        <Plus
          size={18}
          aria-hidden
          className="transition-transform duration-300 group-data-[state=open]:rotate-45"
        />
        {variant === 'side' && 'Внести'}
      </DM.Trigger>
      <DM.Portal>
        <DM.Content
          side={variant === 'side' ? 'right' : 'top'}
          align={variant === 'side' ? 'start' : 'end'}
          sideOffset={10}
          className="z-50 min-w-[250px] origin-[var(--radix-dropdown-menu-content-transform-origin)] rounded-lg border border-border bg-surface p-1.5 shadow-pop data-[state=open]:animate-[pop_220ms_var(--ease-spring)]"
        >
          <div className="eyebrow px-3 pb-1 pt-1.5">Внести событие</div>
          {kinds.map((k) => (
            <DM.Item
              key={k.type}
              onSelect={() => nav(`/events/new/${k.type}`)}
              className="flex h-10 cursor-pointer items-center rounded-sm px-3 text-md outline-none transition-colors data-[highlighted]:bg-accent-soft data-[highlighted]:text-accent-ink tablet:h-12"
            >
              {k.title}
            </DM.Item>
          ))}
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  )
}

function initials(name: string) {
  return name
    .replace(/\./g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
}

function UserMenu({ compact }: { compact?: boolean }) {
  const { me, logout } = useAuth()
  const nav = useNavigate()
  return (
    <DM.Root>
      <DM.Trigger className="group flex w-full items-center gap-2.5 rounded-full py-1 pl-1 pr-2.5 text-left transition-colors hover:bg-[rgba(28,36,32,0.05)] data-[state=open]:bg-[rgba(28,36,32,0.05)]">
        <span
          aria-hidden
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gold-soft font-display text-sm font-semibold text-gold-ink"
        >
          {initials(me.user.full_name)}
        </span>
        {!compact && (
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-sm font-medium text-ink">{me.user.full_name}</span>
            <span className="block text-xs text-muted">{ROLE_TITLE[me.user.role]}</span>
          </span>
        )}
        <ChevronDown
          size={14}
          aria-hidden
          className="shrink-0 text-muted transition-transform duration-200 group-data-[state=open]:rotate-180"
        />
        <span className="sr-only">Меню пользователя</span>
      </DM.Trigger>
      <DM.Portal>
        <DM.Content
          align="end"
          side={compact ? 'bottom' : 'top'}
          sideOffset={8}
          className="z-50 min-w-[240px] rounded-lg border border-border bg-surface p-1.5 shadow-pop data-[state=open]:animate-[pop_220ms_var(--ease-spring)]"
        >
          <div className="px-3 py-2">
            <div className="text-md font-medium">{me.user.full_name}</div>
            <div className="text-sm text-muted">
              {ROLE_TITLE[me.user.role]} · {me.user.login}
            </div>
            <div className="mt-2 text-xs text-faint">Данные на {date(me.as_of_date)}</div>
          </div>
          <DM.Separator className="my-1 h-px bg-border" />
          <DM.Item
            onSelect={() => nav('/')}
            className="flex h-10 cursor-pointer items-center gap-2 rounded-sm px-3 text-md outline-none data-[highlighted]:bg-sunken"
          >
            О сервисе
          </DM.Item>
          <DM.Item
            onSelect={async () => {
              await logout()
              nav('/login')
            }}
            className="flex h-10 cursor-pointer items-center gap-2 rounded-sm px-3 text-md text-danger outline-none data-[highlighted]:bg-danger-soft"
          >
            <LogOut size={16} aria-hidden /> Выйти
          </DM.Item>
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  )
}

export function Shell() {
  const { me, logout } = useAuth()
  const nav = useNavigate()
  const loc = useLocation()
  const { main, admin } = useNav()
  const bar = main.slice(0, 4)

  return (
    <div className="min-h-screen">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[70] focus:rounded focus:bg-surface focus:px-3 focus:py-2"
      >
        К содержимому
      </a>

      {/* Sidebar ≥1024 */}
      <aside className="fixed inset-y-0 left-0 z-30 flex w-[var(--sidebar-w)] flex-col border-r border-border bg-[#f2eee4] px-3 pb-3 tablet:hidden">
        <NavLink
          to="/today"
          className="flex h-[var(--topbar-h)] items-center px-2"
          aria-label="BoviID — Сегодня"
        >
          <Logo />
        </NavLink>
        <nav aria-label="Основное" className="mt-3 flex flex-col gap-1">
          {main.map((i) => (
            <SideLink key={i.to} item={i} />
          ))}
        </nav>
        <div className="my-5 px-1">
          <AddMenu variant="side" />
        </div>
        {admin.length > 0 && (
          <nav aria-label="Администрирование" className="flex flex-col gap-1">
            <div className="eyebrow px-3 pb-1">Управление</div>
            {admin.map((i) => (
              <SideLink key={i.to} item={i} />
            ))}
          </nav>
        )}
        <div className="mt-auto">
          <OrnamentBand className="mb-3 text-gold" opacity={0.55} height={14} />
          <div className="flex items-center gap-1 rounded-lg bg-surface p-1.5 shadow-card">
            <div className="min-w-0 flex-1">
              <UserMenu />
            </div>
            <button
              onClick={async () => {
                await logout()
                nav('/login')
              }}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-danger-soft hover:text-danger"
              aria-label="Выйти"
              title="Выйти"
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>

      {/* Top bar */}
      <header className="sticky top-0 z-20 border-b border-border bg-[rgba(247,244,236,0.86)] pl-[var(--sidebar-w)] backdrop-blur-md tablet:pl-0">
        <div className="mx-auto flex h-[var(--topbar-h)] max-w-[1360px] items-center gap-4 px-8 tablet:gap-3 tablet:px-4">
          <NavLink to="/today" className="hidden shrink-0 tablet:block" aria-label="BoviID — Сегодня">
            <Logo compact />
          </NavLink>
          <GlobalSearch />
          <div className="ml-auto flex items-center gap-3">
            <span
              className="hidden items-center gap-2 whitespace-nowrap rounded-full border border-border bg-surface px-3 py-1.5 text-sm text-muted md:flex"
              title="Последняя дата событий в загруженных данных — «сегодня» для всех списков"
            >
              <span aria-hidden className="pulse-dot h-1.5 w-1.5 rounded-full bg-ok text-ok" />
              Данные на <span className="font-medium text-ink">{date(me.as_of_date)}</span>
            </span>
            <span className="hidden tablet:block">
              <UserMenu compact />
            </span>
          </div>
        </div>
      </header>

      <main id="main" className="pl-[var(--sidebar-w)] tablet:pb-[calc(var(--bottombar-h)+20px)] tablet:pl-0">
        <div
          key={loc.pathname}
          className="page-enter mx-auto max-w-[1360px] px-8 py-8 tablet:px-4 tablet:py-5"
        >
          <Outlet />
        </div>
      </main>

      <BottomNav items={bar} />
    </div>
  )
}
