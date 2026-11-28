/**
 * Light haptic feedback where the platform supports it (Android Chrome).
 * iOS Safari has no Vibration API — the visual press states carry the feedback there.
 */
const can = () => typeof navigator !== 'undefined' && 'vibrate' in navigator

export const haptic = {
  /** selection change: tab, segment, toggle */
  tick: () => can() && navigator.vibrate(6),
  /** confirmed action: saved, scanned */
  success: () => can() && navigator.vibrate([10, 40, 14]),
  /** blocked / error */
  warn: () => can() && navigator.vibrate([18, 50, 18]),
}
