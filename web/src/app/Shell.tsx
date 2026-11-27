import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import * as DM from '@radix-ui/react-dropdown-menu'
import { CalendarCheck, ClipboardList, FileUp, LogOut, Plus, ScrollText, Table2, Users, type LucideIcon } from 'lucide-react'
import { useIssueCounts, useToday } from '@/api/queries'
import { cn } from '@/lib/cn'
import { date, ROLE_TITLE } from '@/lib/format'
import { useAuth } from './auth'
import { GlobalSearch } from './GlobalSearch'
import { EVENT_KINDS } from '@/features/events/catalog'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  count?: number | null
  end?: boolean
}

function useNav(): { main: NavItem[]; admin: NavItem[] } {
  const { can } = useAuth()
  const today = useToday()
  const issues = useIssueCounts(can('imports:read'))
  const todayCount = today.data?.lists.reduce((s, l) => s + l.total, 0) ?? null
  const main: NavItem[] = [
    { to: '/', label: 'Сегодня', icon: CalendarCheck, count: todayCount, end: true },
    { to: '/herd', label: 'Стадо', icon: ClipboardList },
    { to: '/animals', label: 'Животные', icon: Table2 },
  ]
  if (can('imports:read')) main.push({ to: '/imports', label: 'Импорт', icon: FileUp, count: issues.data?.total_open ?? null })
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
      end={item.end}
      className={({ isActive }) =>
        cn(
          'flex h-9 items-center gap-3 rounded px-3 text-base transition-colors',
          isActive ? 'bg-accent-soft font-medium text-accent' : 'text-ink hover:bg-sunken',
        )
      }
    >
      <Icon size={16} aria-hidden />
      <span className="flex-1">{item.label}</span>
      {item.count != null && item.count > 0 && <span className="text-sm text-faint">{item.count}</span>}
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
          'flex items-center gap-2 rounded bg-accent font-medium text-white hover:bg-accent-hover',
          variant === 'side' ? 'h-10 w-full px-3 text-base' : 'h-12 px-4 text-base',
        )}
      >
        <Plus size={16} aria-hidden /> Внести
      </DM.Trigger>
      <DM.Portal>
        <DM.Content
          side={variant === 'side' ? 'right' : 'top'}
          align="start"
          sideOffset={6}
          className="z-50 min-w-[240px] rounded border border-border bg-surface py-1 shadow-pop data-[state=open]:animate-[pop_140ms_ease-out]"
        >
          {kinds.map((k) => (
            <DM.Item
              key={k.type}
              onSelect={() => nav(`/events/new/${k.type}`)}
              className="flex h-10 cursor-pointer items-center px-3 text-base outline-none data-[highlighted]:bg-sunken tablet:h-12"
            >
              {k.title}
            </DM.Item>
          ))}
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  )
}

export function Shell() {
  const { me, logout } = useAuth()
  const nav = useNavigate()
  const { main, admin } = useNav()
  const bar = [...main, ...admin].slice(0, 4)

  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[70] focus:rounded focus:bg-surface focus:px-3 focus:py-2">
        К содержимому
      </a>

      {/* Sidebar ≥1024 */}
      <aside className="fixed inset-y-0 left-0 z-30 flex w-[var(--sidebar-w)] flex-col border-r border-border bg-bg px-3 pb-4 tablet:hidden">
        <NavLink to="/" className="flex h-[var(--topbar-h)] items-center gap-2 px-3 text-lg font-semibold tracking-tight">
          <span aria-hidden className="grid h-6 w-6 place-items-center rounded-sm bg-accent font-mono text-xs font-medium text-white">
            B
          </span>
          BoviID
        </NavLink>
        <nav aria-label="Основное" className="mt-2 flex flex-col gap-0.5">
          {main.map((i) => (
            <SideLink key={i.to} item={i} />
          ))}
        </nav>
        <div className="my-4 border-t border-border" />
        <AddMenu variant="side" />
        {admin.length > 0 && (
          <nav aria-label="Администрирование" className="mt-4 flex flex-col gap-0.5">
            {admin.map((i) => (
              <SideLink key={i.to} item={i} />
            ))}
          </nav>
        )}
        <div className="mt-auto px-3 text-xs text-faint">Цифровой паспорт КРС</div>
      </aside>

      {/* Top bar */}
      <header className="sticky top-0 z-20 border-b border-border bg-bg pl-[var(--sidebar-w)] tablet:pl-0">
        <div className="mx-auto flex h-[var(--topbar-h)] max-w-[1328px] items-center gap-4 px-6 tablet:px-4">
          <NavLink to="/" className="hidden items-center text-lg font-semibold tablet:flex" aria-label="BoviID — на главную">
            <span aria-hidden className="grid h-7 w-7 place-items-center rounded-sm bg-accent font-mono text-xs font-medium text-white">B</span>
          </NavLink>
          <GlobalSearch />
          <div className="ml-auto flex items-center gap-5 text-sm">
            <span className="whitespace-nowrap text-muted tablet:hidden" title="Последняя дата событий в загруженных данных; «сегодня» для списков">
              Данные на <span className="font-medium text-ink">{date(me.as_of_date)}</span>
            </span>
            <DM.Root>
              <DM.Trigger className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-sunken">
                <span className="leading-tight">
                  <span className="block whitespace-nowrap font-medium text-ink">{me.user.full_name}</span>
                  <span className="block text-xs text-muted">{ROLE_TITLE[me.user.role]}</span>
                </span>
              </DM.Trigger>
              <DM.Portal>
                <DM.Content align="end" sideOffset={6} className="z-50 min-w-[220px] rounded border border-border bg-surface py-1 shadow-pop">
                  <div className="px-3 py-2 text-sm text-muted">
                    Данные на {date(me.as_of_date)}
                    <br />
                    Вход: {me.user.login}
                  </div>
                  <DM.Separator className="my-1 border-t border-border" />
                  <DM.Item
                    onSelect={async () => {
                      await logout()
                      nav('/login')
                    }}
                    className="flex h-10 cursor-pointer items-center gap-2 px-3 text-base outline-none data-[highlighted]:bg-sunken"
                  >
                    <LogOut size={16} aria-hidden /> Выйти
                  </DM.Item>
                </DM.Content>
              </DM.Portal>
            </DM.Root>
          </div>
        </div>
      </header>

      <main id="main" className="pl-[var(--sidebar-w)] tablet:pb-[calc(var(--bottombar-h)+16px)] tablet:pl-0">
        <div className="mx-auto max-w-[1328px] px-6 py-6 tablet:px-4 tablet:py-4">
          <Outlet />
        </div>
      </main>

      {/* Bottom bar <1024 */}
      <nav
        aria-label="Основное"
        className="fixed inset-x-0 bottom-0 z-30 hidden h-[var(--bottombar-h)] items-center gap-1 border-t border-border bg-surface px-2 tablet:flex"
      >
        {bar.map((i) => {
          const Icon = i.icon
          return (
            <NavLink
              key={i.to}
              to={i.to}
              end={i.end}
              className={({ isActive }) =>
                cn('flex h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded text-xs', isActive ? 'font-medium text-accent' : 'text-muted')
              }
            >
              <Icon size={20} aria-hidden />
              {i.label}
            </NavLink>
          )
        })}
        <AddMenu variant="bar" />
      </nav>
    </div>
  )
}
