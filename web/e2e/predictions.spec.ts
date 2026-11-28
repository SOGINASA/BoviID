import { expect, test, type Page } from '@playwright/test'

test.use({ reducedMotion: 'reduce' })

// Values belong only to these intercepted test responses, never to mock/live data.
const prediction = {
  score: 0.31,
  herd_avg: 0.38,
  model: 'test-only',
  model_version: 'test-1',
  computed_at: '2026-10-31T10:00:00Z',
  factors: [
    { text: 'Небольшой тестовый вклад', delta_pp: -0.5 },
    { text: 'Основной тестовый фактор', delta_pp: -8 },
    { text: 'Второй тестовый фактор', delta_pp: 3 },
    { text: 'Третий тестовый фактор', delta_pp: -2 },
  ],
}

async function login(page: Page, role = 'зоотехник') {
  await page.goto('/login')
  await page.getByRole('button', { name: `Войти как ${role}` }).click()
  await expect(page.getByRole('heading', { name: 'Сегодня', exact: true })).toBeVisible()
}

async function animal(page: Page) {
  const response = await page.request.get('/api/v1/search?q=1034')
  const rows = (await response.json()) as { id: string; inv: number }[]
  const row = rows.find((r) => r.inv === 1034)
  expect(row).toBeTruthy()
  return row!.id
}

function group(page: Page) {
  return page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Группа риска выбраковки', exact: true }) })
}

test('untrained models show no fabricated probabilities in passport or herd', async ({ page }) => {
  await login(page)
  const id = await animal(page)
  await page.goto(`/animals/${id}?tab=repro`)
  const card = page.getByRole('region', { name: 'Прогноз оплодотворения' })
  await expect(card).toContainText('после подключения обученной модели')
  await expect(card).not.toContainText('%')
  await page.goto('/herd')
  await expect(group(page)).toContainText('после подключения обученной модели')
  await expect(group(page)).not.toContainText('животных выше порога риска нет')
})

test('passport renders probability, herd comparison and three strongest factors', async ({ page }) => {
  await login(page)
  const id = await animal(page)
  await page.route('**/api/v1/animals/*/predictions', (route) =>
    route.fulfill({ json: { models_ready: true, conception: prediction, cull_risk_90d: null } }),
  )
  await page.goto(`/animals/${id}?tab=repro`)
  const card = page.getByRole('region', { name: 'Прогноз оплодотворения' })
  await expect(card).toContainText('31%')
  await expect(card).toContainText('по стаду 38%')
  await expect(card.locator('li')).toHaveCount(3)
  await expect(card.locator('li').first()).toContainText('Основной тестовый фактор')
  await expect(card).not.toContainText('Небольшой тестовый вклад')
  await expect(card).toContainText('test-1')
  await card.scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'e2e/.shots/prediction-passport-desktop.png' })
})

test('choosing a different bull requests a new hint without saving an event', async ({ page }) => {
  await login(page)
  const id = await animal(page)
  const requests: string[] = []
  await page.route('**/api/v1/predict/insemination', (route) => {
    requests.push(route.request().postDataJSON().bull_id)
    return route.fulfill({ json: { ...prediction, score: requests.length === 1 ? 0.31 : 0.45 } })
  })
  let writes = 0
  await page.route('**/api/v1/animals/*/inseminations', (route) => {
    writes++
    return route.abort()
  })
  await page.goto(`/events/new/insemination?animal=${id}`)
  const bull = page.getByRole('combobox', { name: 'Бык', exact: true })
  await expect.poll(() => bull.locator('option').count()).toBeGreaterThan(2)
  const values = await bull
    .locator('option')
    .evaluateAll((options) => options.map((o) => (o as HTMLOptionElement).value).filter(Boolean))
  expect(values.length).toBeGreaterThan(1)
  await bull.selectOption(values[0])
  await expect(page.getByText('Шанс с этим быком', { exact: true })).toBeVisible()
  await expect(page.getByText('31%', { exact: true })).toBeVisible()
  await bull.selectOption(values[1])
  await expect(page.getByText('45%', { exact: true })).toBeVisible()
  expect(requests).toEqual([values[0], values[1]])
  expect(writes).toBe(0)
})

test('server failure offers retry instead of an untrained-model message', async ({ page }) => {
  await login(page)
  const id = await animal(page)
  let calls = 0
  await page.route('**/api/v1/animals/*/predictions', (route) => {
    calls++
    return calls === 1
      ? route.fulfill({
          status: 503,
          json: { code: 'service_unavailable', message: 'Тест: сервис временно недоступен' },
        })
      : route.fulfill({ json: { models_ready: true, conception: prediction, cull_risk_90d: null } })
  })
  await page.goto(`/animals/${id}?tab=repro`)
  const card = page.getByRole('region', { name: 'Прогноз оплодотворения' })
  await expect(card.getByRole('alert')).toContainText('сервис временно недоступен')
  await expect(card).not.toContainText('после подключения обученной модели')
  await card.getByRole('button', { name: 'Повторить' }).click()
  await expect(card).toContainText('31%')
})

test('malformed prediction is rejected before a percent appears', async ({ page }) => {
  await login(page)
  const id = await animal(page)
  await page.route('**/api/v1/animals/*/predictions', (route) =>
    route.fulfill({
      json: { models_ready: true, conception: { ...prediction, score: 31 }, cull_risk_90d: null },
    }),
  )
  await page.goto(`/animals/${id}?tab=repro`)
  const card = page.getByRole('region', { name: 'Прогноз оплодотворения' })
  await expect(card.getByRole('alert')).toContainText('некорректный прогноз')
  await expect(card).not.toContainText('3100%')
})

test('risk group renders model threshold and factors on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await login(page)
  const id = await animal(page)
  await page.route('**/api/v1/herd/predictions?*', (route) =>
    route.fulfill({
      json: {
        models_ready: true,
        as_of: '2026-10-31',
        threshold: 0.4,
        total: 1,
        limit: 10,
        offset: 0,
        items: [
          {
            animal_id: id,
            inv: 1034,
            name: null,
            group: null,
            prediction: { ...prediction, score: 0.57, herd_avg: 0.2 },
          },
        ],
      },
    }),
  )
  await page.goto('/herd')
  const panel = group(page)
  await expect(panel).toContainText('Порог включения от модели: 40%')
  await expect(panel).toContainText('57%')
  await expect(panel.locator('li li')).toHaveCount(3)
  await expect(panel.getByRole('link', { name: /1034/ })).toHaveAttribute('href', `/animals/${id}`)
  await panel.scrollIntoViewIfNeeded()
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.screenshot({ path: 'e2e/.shots/prediction-risk-phone.png', fullPage: true })
})

test('an available model with no risk animals is distinct from an unavailable model', async ({ page }) => {
  await login(page)
  await page.route('**/api/v1/herd/predictions?*', (route) =>
    route.fulfill({
      json: {
        models_ready: true,
        as_of: '2026-10-31',
        threshold: 0.4,
        total: 0,
        limit: 10,
        offset: 0,
        items: [],
      },
    }),
  )
  await page.goto('/herd')
  await expect(group(page)).toContainText('животных выше порога риска нет')
  await expect(group(page)).not.toContainText('после подключения обученной модели')
})

test('operator does not request or see the culling prediction group', async ({ page }) => {
  let calls = 0
  page.on('request', (request) => {
    if (request.url().includes('/herd/predictions')) calls++
  })
  await login(page, 'оператор')
  await page.goto('/herd')
  await expect(page.getByRole('heading', { name: 'Картина стада', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Группа риска выбраковки', exact: true })).toHaveCount(0)
  expect(calls).toBe(0)
})
