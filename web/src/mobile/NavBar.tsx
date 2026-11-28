import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ChevronLeft, ScanLine, Search } from 'lucide-react'
import { cn } from '@/lib/cn'
import { LogoMark } from '@/ui/brand'
import { useNavTitle } from './TitleContext'

/** Parent screen for the «‹ Назад» button, by route. */
function parentOf(path: string): { to: string; label: string } | null {
  if (/^\/animals\/[^/]+$/.test(path)) return { to: '/animals', label: 'Животные' }
  if (path.startsWith('/herd/')) return { to: '/herd', label: 'Стадо' }
  if (path === '/imports/review' || /^\/imports\/[^/]+$/.test(path))
    return { to: '/imports', label: 'Импорт' }
  if (path.startsWith('/events/new')) return { to: '/today', label: 'Назад' }
  if (path.startsWith('/admin/')) return { to: '/today', label: 'Сегодня' }
  return null
}

interface Props {
  onSearch: () => void
  onScan: () => void
  onAccount: () => void
  initials: string
}

/**
 * iOS navigation bar: translucent material, hairline only once content scrolls under it,
 * back button with the parent's name, compact title that fades in after the large title.
 */
export function NavBar({ onSearch, onScan, onAccount, initials }: Props) {
  const { title, collapsed } = useNavTitle()
  const loc = useLocation()
  const nav = useNavigate()
  const parent = parentOf(loc.pathname)
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 2)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [loc.pathname])

  const back = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0
    if (idx > 0) nav(-1)
    else if (parent) nav(parent.to)
  }

  const iconBtn =
    'grid h-11 w-11 place-items-center rounded-full text-accent transition-[background-color,transform] duration-150 active:scale-90 active:bg-[rgba(11,110,117,0.1)]'

  return (
    <header
      className={cn(
        'fixed inset-x-0 top-0 z-30 pt-[env(safe-area-inset-top)] transition-[background-color,box-shadow] duration-300',
        scrolled
          ? 'bg-[rgba(245,241,232,0.78)] shadow-[0_0.5px_0_rgba(28,36,32,0.18)] backdrop-blur-xl backdrop-saturate-150'
          : 'bg-bg',
      )}
    >
      <div className="relative flex h-[52px] items-center px-1.5">
        {/* left */}
        <div className="flex min-w-0 flex-1 items-center">
          {parent ? (
            <button
              onClick={back}
              className="flex h-11 items-center gap-0.5 rounded-full pl-1 pr-3 text-[17px] text-accent transition-opacity active:opacity-50"
            >
              <ChevronLeft size={28} strokeWidth={2.2} aria-hidden className="-ml-1" />
              <span className="max-w-[110px] truncate">{parent.label}</span>
            </button>
          ) : (
            <Link to="/" className="flex h-11 items-center pl-2.5" aria-label="BoviID — на главную">
              <LogoMark size={30} />
            </Link>
          )}
        </div>

        {/* centre: compact title fades in when the large title is gone */}
        <div
          aria-hidden={!collapsed}
          className={cn(
            'pointer-events-none absolute left-1/2 max-w-[46%] -translate-x-1/2 truncate text-center text-[17px] font-semibold text-ink transition-[opacity,transform] duration-300',
            collapsed && title ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0',
          )}
        >
          {title}
        </div>

        {/* right */}
        <div className="flex flex-1 items-center justify-end">
          <button onClick={onSearch} className={iconBtn} aria-label="Поиск животного">
            <Search size={22} strokeWidth={2.1} />
          </button>
          <button onClick={onScan} className={iconBtn} aria-label="Сканировать бирку камерой">
            <ScanLine size={22} strokeWidth={2.1} />
          </button>
          <button
            onClick={onAccount}
            aria-label="Учётная запись"
            className="ml-0.5 mr-1 grid h-9 w-9 place-items-center rounded-full bg-gold-soft font-display text-[13px] font-semibold text-gold-ink transition-transform duration-150 active:scale-90"
          >
            {initials}
          </button>
        </div>
      </div>
    </header>
  )
}
