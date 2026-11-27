// Dev helper: screenshots of key screens at 1440 / 1024 / 768 for visual review.
// Usage: node e2e/shots.mjs [outDir]   (dev server with VITE_MOCK=1 must be running)
import { chromium } from '@playwright/test'
import fs from 'node:fs'

const out = process.argv[2] ?? 'e2e/.shots'
fs.mkdirSync(out, { recursive: true })
const BASE = process.env.BASE ?? 'http://localhost:5173'
const role = process.env.ROLE ?? 'zootech'
const pages = (process.env.PAGES ?? 'login,/,/herd,/herd/gaps,/animals,/animals/a00034,/animals/a00034?tab=lactations,/animals/a00034?tab=log,/imports/imp-1,/imports/review,/events/new/treatment').split(',')
const widths = (process.env.WIDTHS ?? '1440').split(',').map(Number)

const browser = await chromium.launch({ channel: 'chrome' })
for (const w of widths) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, locale: 'ru-RU' })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  for (const p of pages) {
    if (p === 'login') {
      await page.goto(BASE + '/login')
      await page.waitForSelector('text=Демо-доступ в один клик')
      await page.waitForTimeout(600)
      await page.screenshot({ path: `${out}/${w}-login.png`, fullPage: true })
      await page.getByRole('button', { name: new RegExp(`Войти как ${{ zootech: 'зоотехник', vet: 'ветврач', operator: 'оператор', manager: 'руководитель' }[role]}`) }).click()
      await page.waitForURL(BASE + '/today')
      continue
    }
    await page.goto(BASE + p)
    await page.waitForLoadState('networkidle')
    // trigger scroll-reveal sections, then return to top
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 300) {
        window.scrollTo(0, y)
        await new Promise((r) => setTimeout(r, 140))
      }
      window.scrollTo(0, 0)
    })
    await page.waitForTimeout(1600)
    const name = p.replace(/[/?=&]+/g, '_').replace(/^_/, '') || 'today'
    await page.screenshot({ path: `${out}/${w}-${name}.png`, fullPage: process.env.FULL !== '0' })
  }
  if (errors.length) console.log(`[${w}] errors:\n` + errors.join('\n'))
  await ctx.close()
}
await browser.close()
console.log('done', out)
