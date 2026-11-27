import { useEffect, useRef, useState } from 'react'

const reduced = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Adds `is-visible` to `.reveal` children of the returned ref once they scroll into view. */
export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useEffect(() => {
    const root = ref.current
    if (!root) return
    const els = Array.from(root.querySelectorAll<HTMLElement>('.reveal'))
    if (reduced() || !('IntersectionObserver' in window)) {
      els.forEach((e) => e.classList.add('is-visible'))
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        // visible now, or already scrolled past (fast scroll / anchor jump) — never leave a hole
        for (const e of entries)
          if (e.isIntersecting || e.boundingClientRect.top < 0) {
            e.target.classList.add('is-visible')
            io.unobserve(e.target)
          }
      },
      { rootMargin: '0px 0px -6% 0px', threshold: 0.08 },
    )
    const watch = (scope: ParentNode) =>
      scope.querySelectorAll<HTMLElement>('.reveal:not(.is-visible)').forEach((e) => io.observe(e))
    els.forEach((e) => io.observe(e))
    // sections that mount later (data arrives) are picked up too
    const mo = new MutationObserver(() => watch(root))
    mo.observe(root, { childList: true, subtree: true })
    return () => {
      io.disconnect()
      mo.disconnect()
    }
  }, [])
  return ref
}

/** Counts from 0 to `value` (ease-out) when the element becomes visible. */
export function useCountUp(value: number | null | undefined, ms = 1400) {
  const [n, setN] = useState(0)
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    if (value == null) return
    if (reduced()) return setN(value)
    let raf = 0
    let started = false
    const run = () => {
      started = true
      const t0 = performance.now()
      const tick = (t: number) => {
        const p = Math.min(1, (t - t0) / ms)
        setN(Math.round(value * (1 - Math.pow(1 - p, 3))))
        if (p < 1) raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    }
    const el = ref.current
    if (!el || !('IntersectionObserver' in window)) run()
    else {
      const io = new IntersectionObserver(
        (es) => es.some((e) => e.isIntersecting) && !started && (run(), io.disconnect()),
        { threshold: 0.4 },
      )
      io.observe(el)
      return () => {
        io.disconnect()
        cancelAnimationFrame(raf)
      }
    }
    return () => cancelAnimationFrame(raf)
  }, [value, ms])
  return { n, ref }
}
