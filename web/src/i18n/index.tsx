import { useSyncExternalStore } from 'react'
import { KK, KK_PATTERNS } from './kk'

/**
 * Two interface languages: Russian (source) and Kazakh.
 *
 * Russian strings are the keys: `t('Сегодня')` returns the Kazakh phrase from `kk.ts`, or the
 * Russian one when no translation exists yet. The same dictionary is applied to the rendered
 * page by `startDomTranslation` (text, placeholders, aria-labels, titles), so server texts —
 * list titles on «Сегодня», import problem titles — are translated too. Farm data (names,
 * groups, drugs, diagnoses) is never in the dictionary and stays as recorded.
 */
export type Lang = 'ru' | 'kk'

const KEY = 'boviid-lang'
const listeners = new Set<() => void>()

function initial(): Lang {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'ru' || saved === 'kk') return saved
  } catch {
    /* storage blocked */
  }
  return 'ru'
}

let current: Lang = typeof window === 'undefined' ? 'ru' : initial()

export const getLang = () => current

export function setLang(lang: Lang) {
  if (lang === current) return
  current = lang
  try {
    localStorage.setItem(KEY, lang)
  } catch {
    /* storage blocked */
  }
  document.documentElement.lang = lang === 'kk' ? 'kk' : 'ru'
  listeners.forEach((l) => l())
}

export function subscribeLang(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useLang(): [Lang, (l: Lang) => void] {
  const lang = useSyncExternalStore(subscribeLang, getLang, () => 'ru' as Lang)
  return [lang, setLang]
}

/** Translate one phrase (exact match after collapsing spaces, then patterns). */
export function translate(text: string, lang: Lang = current): string {
  if (lang === 'ru' || !text) return text
  const key = text.replace(/\s+/g, ' ').trim()
  if (!key || !/[А-Яа-яЁё]/.test(key)) return text
  const hit = KK[key]
  let out: string | undefined = hit
  if (out === undefined) {
    for (const [re, to] of KK_PATTERNS) {
      if (re.test(key)) {
        out = typeof to === 'string' ? key.replace(re, to) : key.replace(re, to as (...m: string[]) => string)
        break
      }
    }
  }
  if (out === undefined) return text
  // keep the spaces around the phrase (JSX splits «Данные на » + date into separate nodes)
  const lead = text.match(/^\s*/)?.[0] ?? ''
  const tail = text.match(/\s*$/)?.[0] ?? ''
  return lead + out + tail
}

/** `t('…')` for strings built in code (toasts, titles). */
export const t = (text: string) => translate(text)

/** Hook form: re-renders the component when the language changes. */
export function useT() {
  useLang()
  return t
}

if (typeof document !== 'undefined') document.documentElement.lang = current === 'kk' ? 'kk' : 'ru'
