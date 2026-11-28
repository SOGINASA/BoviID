import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import * as DM from '@radix-ui/react-dropdown-menu'
import {
  Sigma,
  CalendarCheck,
  HeartPulse,
  Layers,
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
import { LangSwitch } from '@/ui/LangSwitch'
import { useAuth } from './auth'
import { GlobalSearch } from './GlobalSearch'
import { BottomNav } from './BottomNav'
import { usePhone } from '@/mobile/useMedia'
import { TitleProvider } from '@/mobile/TitleContext'
import { MobileChrome } from '@/mobile/MobileChrome'
import { PullToRefresh } from '@/mobile/PullToRefresh'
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
  if (can('groups:write')) admin.push({ to: '/herd/groups', label: 'Группы', icon: Layers })
  if (can('users:write')) admin.push({ to: '/admin/users', label: 'Пользователи', icon: Users })
  if (can('audit:read')) admin.push({ to: '/admin/audit', label: 'Журнал изменений', icon: ScrollText })
  return { main, admin }
}

function SideLink({ item }: { item: NavItem }) {
  const Icon = item.icon
  const { pathname } = useLocation()
  // «Стадо» owns /herd/*, except the analytics page that has its own item
  const own =
    item.to === '/herd' && /^\/herd\/(reproduction|groups)/.test(pathname) ? false : undefined
  return (
    <NavLink
      to={item.to}
      className={({ isActive: hit }) => {
        const isActive = own ?? hit
        return cn(
          'group relative flex h-11 items-center gap-3 rounded-[14px] pl-1.5 pr-3 text-md transition-[background-color,color] duration-200 active:scale-[0.98]',
          isActive
            ? 'bg-ed-graphite font-medium text-ed-milk'
            : 'text-ed-graphite hover:bg-[rgba(51,51,51,0.06)]',
        )
      }}
    >
      {({ isActive: hit }) => {
        const isActive = own ?? hit
        return (
          <>
            <span
              aria-hidden
              className={cn(
                'grid h-8 w-8 shrink-0 place-items-center rounded-full transition-colors duration-200',
                isActive ? 'bg-ed-mint text-ed-graphite' : 'text-[#5e5e5e] group-hover:text-ed-graphite',
              )}
            >
              <Icon size={17} className="transition-transform duration-200 group-hover:scale-110" />
            </span>
            <span className="flex-1 truncate">{item.label}</span>
            {item.count != null && item.count > 0 && (
              <span
                className={cn(
                  'rounded-full px-2 text-xs font-medium leading-5 tabular-nums',
                  isActive ? 'bg-ed-milk text-ed-graphite' : 'bg-[rgba(51,51,51,0.07)] text-ed-graphite',
                )}
              >
                {item.count}
              </span>
            )}
          </>
        )
      }}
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
  const phone = usePhone()
  const onForm = loc.pathname.startsWith('/events/new')

  return (
    <TitleProvider>
      <div className="min-h-screen">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[70] focus:rounded focus:bg-surface focus:px-3 focus:py-2"
        >
          К содержимому
        </a>

        {/* Sidebar ≥1024 */}
        <aside className="fixed inset-y-0 left-0 z-30 flex w-[var(--sidebar-w)] flex-col border-r border-[rgba(51,51,51,0.12)] bg-ed-milk px-3 pb-3 tablet:hidden">
          <NavLink
            to="/"
            className="flex h-[var(--topbar-h)] items-center px-2"
            aria-label="BoviID — на главную"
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
              <div className="ed-eyebrow px-2 pb-2 text-[11px]">Управление</div>
              {admin.map((i) => (
                <SideLink key={i.to} item={i} />
              ))}
            </nav>
          )}
          <div className="mt-auto">
            <div className="mb-3 flex justify-center">
              <LangSwitch />
            </div>
            <OrnamentBand className="mb-3 text-gold" opacity={0.55} height={14} />
            <div className="flex items-center gap-1 rounded-[18px] border border-[rgba(51,51,51,0.12)] bg-surface p-1.5">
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

        {phone && <MobileChrome />}

        {/* Top bar (tablet / desktop) */}
        <header
          hidden={phone}
          className="sticky top-0 z-20 border-b border-[rgba(51,51,51,0.12)] bg-[rgba(245,241,232,0.86)] pl-[var(--sidebar-w)] backdrop-blur-md tablet:pl-0"
        >
          <div className="mx-auto flex h-[var(--topbar-h)] max-w-[1360px] items-center gap-4 px-8 tablet:gap-3 tablet:px-4">
            <NavLink to="/" className="hidden shrink-0 tablet:block" aria-label="BoviID — на главную">
              <Logo compact />
            </NavLink>
            <GlobalSearch />
            <div className="ml-auto flex items-center gap-3">
              <span
                className="hidden items-center gap-2 whitespace-nowrap rounded-full border border-[rgba(51,51,51,0.18)] bg-surface px-3 py-1.5 text-sm text-[#4d4d4d] md:flex"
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

        <main
          id="main"
          className={cn(
            'pl-[var(--sidebar-w)] tablet:pb-[calc(var(--bottombar-h)+20px)] tablet:pl-0',
            phone && 'pt-[calc(env(safe-area-inset-top)+52px)]',
            phone && onForm && 'pb-[calc(env(safe-area-inset-bottom)+96px)]',
          )}
        >
          {phone ? (
            <PullToRefresh disabled={onForm}>
              <div key={loc.pathname} className="page-enter mx-auto px-4 pb-4 pt-1">
                <Outlet />
              </div>
            </PullToRefresh>
          ) : (
            <div
              key={loc.pathname}
              className="page-enter mx-auto max-w-[1360px] px-8 py-8 tablet:px-4 tablet:py-5"
            >
              <Outlet />
            </div>
          )}
        </main>

        {!(phone && onForm) && <BottomNav items={bar} />}
      </div>
    </TitleProvider>
  )
}
