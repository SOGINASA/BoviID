import { useEffect, useRef } from 'react'
import { LogoMark } from '@/ui/brand'
import './intro-animation.css'

export function IntroAnimation({ onFinish }: { onFinish: () => void }) {
  const skipRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    skipRef.current?.focus()
    const timer = window.setTimeout(onFinish, 3000)
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onFinish()
      if (event.key === 'Tab') {
        event.preventDefault()
        skipRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onFinish])

  return (
    <div className="intro-screen" role="dialog" aria-modal="true" aria-label="Заставка BoviID">
      <button ref={skipRef} type="button" className="intro-skip" onClick={onFinish}>
        Пропустить
      </button>

      <div className="intro-lockup intro-lockup-desktop" aria-hidden="true">
        <div className="intro-mark-wrap">
          <span className="intro-halo" />
          <LogoMark size={52} className="intro-mark" />
        </div>
        <div className="intro-word-block">
          <div className="intro-wordmark">
            Bovi<span>ID</span>
          </div>
          <div className="intro-caption">Цифровой паспорт КРС</div>
        </div>
      </div>

      <div className="intro-lockup intro-lockup-mobile" aria-hidden="true">
        <div className="intro-mark-wrap">
          <span className="intro-halo" />
          <LogoMark size={52} className="intro-mark" />
        </div>
        <div className="intro-wordmark">
          Bovi<span>ID</span>
        </div>
        <div className="intro-mobile-rule">
          <span />
        </div>
        <div className="intro-caption">Цифровой паспорт КРС</div>
      </div>

      <span className="sr-only" role="status">
        BoviID загружается
      </span>
    </div>
  )
}
