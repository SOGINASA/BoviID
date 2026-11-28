import { useCallback, useState } from 'react'
import { RouterProvider } from 'react-router-dom'
import { Providers } from './providers'
import { router } from './router'
import { setUnauthorizedHandler } from '@/api/client'
import { IntroAnimation } from '@/features/landing/IntroAnimation'
import { useLang } from '@/i18n'

const INTRO_SEEN_KEY = 'boviid-intro-seen'

// Session expired mid-work → back to login, then return to the same page.
setUnauthorizedHandler(() => {
  const from = window.location.pathname + window.location.search
  router.navigate('/login', { replace: true, state: { from } })
})

export function App() {
  const [introVisible, setIntroVisible] = useState(() => {
    if (typeof window === 'undefined') return false
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    return !reducedMotion && window.sessionStorage.getItem(INTRO_SEEN_KEY) !== '1'
  })
  const finishIntro = useCallback(() => {
    window.sessionStorage.setItem(INTRO_SEEN_KEY, '1')
    setIntroVisible(false)
  }, [])

  // a language switch re-renders the whole tree so strings built in code (t(), count()) follow it
  const [lang] = useLang()
  return (
    <Providers>
      {introVisible && <IntroAnimation onFinish={finishIntro} />}
      <div aria-hidden={introVisible} key={lang}>
        <RouterProvider router={router} />
      </div>
    </Providers>
  )
}
