// Local check of the document intake flow (not committed).
import { chromium } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const out = process.argv[2]
const docs = process.argv[3]
const BASE = process.env.BASE ?? 'http://localhost:5180'
const W = Number(process.env.W ?? 1440)
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const ctx = await browser.newContext({ viewport: { width: W, height: 900 }, locale: 'ru-RU', deviceScaleFactor: W < 600 ? 2 : 1 })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('response', (r) => r.status() >= 400 && errors.push(r.status() + ' ' + r.url()))
const shot = async (name, full = true) => {
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${out}/${W}-${name}.png`, fullPage: full })
}

await page.goto(BASE + '/login')
await page.waitForSelector('text=Демо-доступ в один клик')
await page.getByRole('button', { name: /Войти как зоотехник/ }).click()
await page.waitForURL(BASE + '/today')

await page.goto(BASE + '/imports')
await page.waitForLoadState('networkidle')
await shot('imports')

const files = fs.readdirSync(docs).filter((f) => !f.startsWith('.')).map((f) => path.join(docs, f))
await page.locator('input[type=file][multiple]').first().setInputFiles(files)
await page.waitForURL(/\/imports\/documents\//, { timeout: 20000 })
await page.waitForLoadState('networkidle')
await shot('batch')

if (process.env.STEPS !== '0') {
  await page.getByRole('button', { name: 'Исправить' }).first().click()
  await page.waitForSelector('role=dialog')
  await shot('edit', false)
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Запись по фото' }).first().click()
  await page.waitForSelector('role=dialog')
  await shot('photo', false)
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: /Внести готовые/ }).click()
  await page.waitForTimeout(2500)
  await shot('applied')
}
console.log(page.url())
if (errors.length) console.log('errors:\n' + errors.join('\n'))
await browser.close()
