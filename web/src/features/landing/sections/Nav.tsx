import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Menu, X } from 'lucide-react'
import { ButtonLink } from '@/ui/Button'
import { Logo } from '@/ui/brand'
import { LangSwitch } from '@/ui/LangSwitch'
import { cn } from '@/lib/cn'
import { Container } from '../shared'

export const ANCHORS = [
  ['#how', 'Как работает'],
  ['#history', 'Паспорт'],
  ['#roles', 'Для команды'],
  ['#forecast', 'Прогнозы'],
  ['#milk', 'Контроль молока'],
] as const

/** Sticky top bar: logo, anchors to real sections, «Открыть демо» (→ /login or /today). */
export function Nav({ authed }: { authed: boolean }) {
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const cta = authed ? '/home' : '/login'

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])

  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        toggle.current?.focus()
      }
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [open])

  return (
    <header
      className={cn(
        'sticky top-0 z-40 pt-[env(safe-area-inset-top)] transition-[background-color,box-shadow] duration-300',
        scrolled || open
          ? 'bg-[rgba(245,241,232,0.9)] shadow-[0_1px_0_rgba(51,51,51,0.12)] backdrop-blur-xl'
          : 'bg-ed-milk',
      )}
    >
      <Container className="flex h-[72px] items-center gap-10 phone:h-16">
        <Link to="/" aria-label="BoviID — главная" className="shrink-0">
          <Logo />
        </Link>
        <nav aria-label="Разделы страницы" className="flex items-center gap-1 tablet:hidden">
          {ANCHORS.map(([href, label]) => (
            <a
              key={href}
              href={href}
              className="rounded-full px-3.5 py-2 text-[15px] text-[#4d4d4d] transition-colors hover:bg-[rgba(51,51,51,0.06)] hover:text-ed-graphite"
            >
              {label}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <LangSwitch className="phone:hidden" />
          <ButtonLink to={cta} variant="primary" size="md" className="phone:h-10 phone:px-3.5">
            {authed ? 'Рабочий экран' : 'Открыть демо'} <ArrowRight size={16} aria-hidden />
          </ButtonLink>
          <button
            ref={toggle}
            type="button"
            aria-expanded={open}
            aria-controls="landing-menu"
            aria-label={open ? 'Закрыть разделы' : 'Открыть разделы'}
            onClick={() => setOpen((v) => !v)}
            className="hidden h-11 w-11 place-items-center rounded-full text-ed-graphite transition-colors hover:bg-[rgba(51,51,51,0.06)] tablet:grid"
          >
            {open ? <X size={22} aria-hidden /> : <Menu size={22} aria-hidden />}
          </button>
        </div>
      </Container>
      {open && (
        <nav
          id="landing-menu"
          aria-label="Разделы страницы"
          className="hidden border-t border-[rgba(51,51,51,0.1)] tablet:block animate-[search-in_260ms_var(--ease-out)]"
        >
          <Container className="py-2">
            <div className="hidden py-2 phone:block">
              <LangSwitch />
            </div>
            {ANCHORS.map(([href, label], i) => (
              <a
                key={href}
                href={href}
                onClick={() => setOpen(false)}
                className="enter flex h-12 items-center border-b border-[rgba(51,51,51,0.08)] text-[17px] text-ed-graphite last:border-0"
                style={{ '--i': i } as React.CSSProperties}
              >
                {label}
              </a>
            ))}
          </Container>
        </nav>
      )}
    </header>
  )
}
