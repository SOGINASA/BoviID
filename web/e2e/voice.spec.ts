import { expect, test, type Page } from '@playwright/test'

test.use({ reducedMotion: 'reduce' })

async function login(page: Page, role: 'ветврач' | 'зоотехник') {
  await page.goto('/login')
  await page.getByRole('button', { name: `Войти как ${role}` }).click()
  await expect(page.getByRole('heading', { name: 'Сегодня', exact: true })).toBeVisible()
}

async function chooseAnimal(page: Page, type: string) {
  await page.goto(`/events/new/${type}`)
  await page.getByRole('combobox', { name: 'Животные', exact: true }).fill('1034')
  await page.getByRole('option', { name: /1034/ }).first().click()
  await expect(page.getByRole('region', { name: 'Голосовой черновик' })).toBeVisible()
}

async function blockEventWrites(page: Page) {
  const writes: string[] = []
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    if (request.method() === 'POST' && !request.url().includes('/auth/')) {
      writes.push(request.url())
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: '{"message":"Test blocks all event writes"}',
      })
    } else await route.continue()
  })
  return writes
}

async function reviewAndApply(page: Page, text: string) {
  const voice = page.getByRole('region', { name: 'Голосовой черновик' })
  await voice.getByLabel('Текст записи').fill(text)
  await voice.getByRole('button', { name: 'Разобрать черновик' }).click()
  await expect(voice.getByRole('button', { name: 'Перенести в форму' })).toBeDisabled()
  await voice.getByText('Поля и пропуски проверены', { exact: true }).click()
  await voice.getByRole('button', { name: 'Перенести в форму' }).click()
  return voice
}

test('voice treatment preview requires review and never saves an event', async ({ page }) => {
  await login(page, 'ветврач')
  const writes = await blockEventWrites(page)
  await chooseAnimal(page, 'treatment')
  await expect
    .poll(() =>
      page.evaluate(() => performance.getEntriesByType('resource').some((e) => e.name.includes('/dictionaries'))),
    )
    .toBe(true)
  const voice = page.getByRole('region', { name: 'Голосовой черновик' })
  await voice
    .getByLabel('Текст записи')
    .fill(
      '29.10.2026. Диагноз: мастит клинический. Мастиет форте. Доза один шприц. Курс четыре дня. Ожидание по молоку пять дней.',
    )
  await voice.getByRole('button', { name: 'Разобрать черновик' }).click()
  await expect(page.getByLabel('Препарат', { exact: true })).toHaveValue('')
  await expect(voice.getByRole('button', { name: 'Перенести в форму' })).toBeDisabled()
  await voice.getByText('Поля и пропуски проверены', { exact: true }).click()
  await voice.getByRole('button', { name: 'Перенести в форму' }).click()
  await expect(page.getByLabel('Препарат', { exact: true })).toHaveValue('Мастиет форте')
  await expect(page.getByLabel('Курс, дн.', { exact: true })).toHaveValue('4')
  await expect(page.getByLabel('Ожидание по молоку, дн.', { exact: true })).toHaveValue('5')
  await expect(page.getByLabel('Дата', { exact: true })).toHaveValue('2026-10-29')
  expect(writes).toEqual([])
  await page.screenshot({ path: 'e2e/.shots/voice-treatment-desktop.png', fullPage: true })
})

test('a spoken drug cannot silently use dictionary durations', async ({ page }) => {
  await login(page, 'ветврач')
  const writes = await blockEventWrites(page)
  await chooseAnimal(page, 'treatment')
  await expect
    .poll(() =>
      page.evaluate(() => performance.getEntriesByType('resource').some((e) => e.name.includes('/dictionaries'))),
    )
    .toBe(true)
  await reviewAndApply(page, 'Мастиет форте.')
  await expect(page.getByLabel('Курс, дн.', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('Ожидание по молоку, дн.', { exact: true })).toHaveValue('')
  await page.getByRole('button', { name: 'Записать лечение', exact: true }).click()
  await expect(page.getByText('Укажите курс явно', { exact: true })).toBeVisible()
  expect(writes).toEqual([])
})

test('a browser speech result prefills a negative ultrasound draft only after confirmation', async ({
  page,
}) => {
  await page.addInitScript(() => {
    class FakeRecognition {
      lang = ''
      continuous = false
      interimResults = false
      maxAlternatives = 1
      onstart: (() => void) | null = null
      onend: (() => void) | null = null
      onerror: ((event: { error: string }) => void) | null = null
      onresult: ((event: unknown) => void) | null = null
      start() {
        this.onstart?.()
        setTimeout(() => {
          this.onresult?.({
            results: [{ isFinal: true, 0: { transcript: '29.10.2026. УЗИ: не стельная.' } }],
          })
          this.onend?.()
        }, 10)
      }
      stop() {
        this.onend?.()
      }
      abort() {
        this.onend?.()
      }
    }
    Object.assign(window, { SpeechRecognition: FakeRecognition })
  })
  await login(page, 'зоотехник')
  const writes = await blockEventWrites(page)
  await chooseAnimal(page, 'pregnancy-check')
  const voice = page.getByRole('region', { name: 'Голосовой черновик' })
  await voice.getByRole('button', { name: 'Начать диктовку' }).click()
  await expect(voice.getByLabel('Текст записи')).toHaveValue('29.10.2026. УЗИ: не стельная.')
  await voice.getByRole('button', { name: 'Разобрать черновик' }).click()
  await voice.getByText('Поля и пропуски проверены', { exact: true }).click()
  await voice.getByRole('button', { name: 'Перенести в форму' }).click()
  await expect(page.getByRole('radio', { name: 'Яловая', exact: true })).toBeChecked()
  expect(writes).toEqual([])
})

test('microphone fallback and a group movement draft work on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    Object.assign(window, { SpeechRecognition: undefined, webkitSpeechRecognition: undefined })
  })
  await login(page, 'зоотехник')
  const writes = await blockEventWrites(page)
  await chooseAnimal(page, 'movement')
  const voice = page.getByRole('region', { name: 'Голосовой черновик' })
  await expect(voice.getByRole('button', { name: 'Начать диктовку' })).toBeDisabled()
  await expect(voice.getByText(/Введите или вставьте текст ниже/)).toBeVisible()
  await reviewAndApply(page, '29.10.2026. Перевести в сухостой. Основание: запуск.')
  await expect(page.getByLabel(/Куда/)).toHaveValue('Сухостой')
  expect(writes).toEqual([])
  await page.screenshot({ path: 'e2e/.shots/voice-movement-phone.png', fullPage: true })
})

test('a different animal number blocks moving fields into the selected passport', async ({ page }) => {
  await login(page, 'зоотехник')
  await chooseAnimal(page, 'pregnancy-check')
  const voice = page.getByRole('region', { name: 'Голосовой черновик' })
  await voice.getByLabel('Текст записи').fill('Корова 999. УЗИ стельная.')
  await voice.getByRole('button', { name: 'Разобрать черновик' }).click()
  await voice.getByText('Поля и пропуски проверены', { exact: true }).click()
  await expect(voice.getByRole('button', { name: 'Перенести в форму' })).toBeDisabled()
  await expect(voice.getByText(/номер не совпадает/)).toBeVisible()
})
