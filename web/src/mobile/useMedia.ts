import { useEffect, useState } from 'react'

/** Subscribe to a CSS media query. */
export function useMedia(query: string): boolean {
  const [match, setMatch] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const m = window.matchMedia(query)
    const on = () => setMatch(m.matches)
    on()
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return match
}

/** Phone layout (< 640 px) — matches the Tailwind `phone:` screen. */
export const usePhone = () => useMedia('(max-width: 639px)')
/** Touch-first layout (< 1024 px) — matches the Tailwind `tablet:` screen. */
export const useCompact = () => useMedia('(max-width: 1023px)')
/** Launched from the Home Screen as a web app. */
export const useStandalone = () => useMedia('(display-mode: standalone)')
