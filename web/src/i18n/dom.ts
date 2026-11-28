import { getLang, subscribeLang, translate } from './index'

/**
 * Applies the dictionary to the rendered page while Kazakh is on. React keeps writing Russian
 * into its text nodes; every such write is caught and translated again, and the Russian
 * original is remembered so switching back restores it without a reload.
 */
const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'] as const
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE'])

const textOrig = new WeakMap<Text, string>()
const textSet = new WeakMap<Text, string>()
const attrOrig = new WeakMap<Element, Record<string, string>>()

function skipped(el: Element | null): boolean {
  for (let e = el; e; e = e.parentElement) {
    if (SKIP.has(e.tagName) || e.getAttribute('translate') === 'no' || (e as HTMLElement).isContentEditable) return true
  }
  return false
}

function doText(n: Text, kk: boolean) {
  const value = n.nodeValue ?? ''
  if (textSet.get(n) !== value) textOrig.set(n, value) // React wrote a new Russian text
  const orig = textOrig.get(n) ?? value
  const next = kk ? translate(orig, 'kk') : orig
  if (next !== value) {
    textSet.set(n, next)
    n.nodeValue = next
  } else textSet.set(n, value)
}

function doAttrs(el: Element, kk: boolean) {
  let saved = attrOrig.get(el)
  for (const a of ATTRS) {
    const v = el.getAttribute(a)
    if (v == null) continue
    if (!saved) attrOrig.set(el, (saved = {}))
    const mine = saved[`set:${a}`]
    if (mine !== v) saved[a] = v
    const next = kk ? translate(saved[a], 'kk') : saved[a]
    saved[`set:${a}`] = next
    if (next !== v) el.setAttribute(a, next)
  }
}

function walk(root: Node, kk: boolean) {
  if (root.nodeType === Node.TEXT_NODE) {
    if (!skipped(root.parentElement)) doText(root as Text, kk)
    return
  }
  if (!(root instanceof Element) || skipped(root)) return
  doAttrs(root, kk)
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (n) =>
      n.nodeType === Node.ELEMENT_NODE && SKIP.has((n as Element).tagName)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  })
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) {
      if (!skipped(n.parentElement)) doText(n as Text, kk)
    } else doAttrs(n as Element, kk)
  }
}

export function startDomTranslation() {
  const root = document.body
  let busy = false
  const observer = new MutationObserver((records) => {
    if (busy) return
    const kk = getLang() === 'kk'
    if (!kk) return // Russian is what React renders; nothing to do
    busy = true
    for (const r of records) {
      if (r.type === 'characterData') walk(r.target, kk)
      else if (r.type === 'attributes') {
        if (r.target instanceof Element && !skipped(r.target)) doAttrs(r.target, kk)
      } else r.addedNodes.forEach((n) => walk(n, kk))
    }
    observer.takeRecords()
    busy = false
  })
  const observe = () =>
    observer.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...ATTRS],
    })
  const apply = () => {
    observer.disconnect()
    walk(root, getLang() === 'kk')
    observe()
  }
  apply()
  subscribeLang(apply)
}
