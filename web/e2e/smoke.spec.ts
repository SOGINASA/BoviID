import { expect, test, type Page } from '@playwright/test'

/**
 * Jury scenario from the spec («План и сдача → Сценарий проверки для жюри»).
 * Runs against the dev mock (VITE_MOCK=1) or a deployed build (BASE_URL).
 */

async function loginAs(page: Page, role: 'зоотехник' | 'ветврач' | 'оператор' | 'руководитель') {
  await page.goto('/login')
  await page.getByRole('button', { name: `Войти как ${role}` }).click()
  await expect(page.getByRole('heading', { name: 'Сегодня' })).toBeVisible()
}

async function logout(page: Page) {
  await page.getByRole('button', { name: /Зоотехник|Ветврач|Оператор|Руководитель/ }).first().click()
  await page.getByRole('menuitem', { name: 'Выйти' }).click()
  await expect(page).toHaveURL(/\/login/)
}

test('1–5: zootech finds a cow by a crooked INZH, sees passport with sources, print, herd gaps', async ({ page }) => {
  await loginAs(page, 'зоотехник')
  await expect(page.getByRole('heading', { name: /Молоко не сдавать/ })).toBeVisible()

  const search = page.getByRole('combobox', { name: 'Поиск животного' })
  await search.fill('kz t1 49332680')
  await page.getByRole('option').first().click()
  await expect(page.getByRole('heading', { level: 1, name: '1034' })).toBeVisible()
  await expect(page.getByText('KZT149332680').first()).toBeVisible()
  await expect(page.getByText(/Осеменения, стр\. \d+/).first()).toBeVisible()

  await page.getByRole('tab', { name: 'Лактации' }).click()
  await expect(page.getByRole('heading', { name: 'Удой по дням доения' })).toBeVisible()
  await page.getByRole('tab', { name: 'Журнал изменений' }).click()
  await expect(page.getByRole('columnheader', { name: 'Кто внёс' })).toBeVisible()

  const [print] = await Promise.all([page.waitForEvent('popup'), page.getByRole('link', { name: 'Печать паспорта' }).click()])
  await expect(print.getByRole('heading', { name: 'Выписка из цифрового паспорта животного' })).toBeVisible()
  await print.close()

  await page.getByRole('link', { name: 'Стадо' }).first().click()
  await expect(page.getByRole('heading', { name: 'Группы и состояние' })).toBeVisible()
  await page.getByRole('link', { name: /с неполной историей/ }).click()
  await expect(page.getByRole('heading', { name: 'Неполная история' })).toBeVisible()
})

test('6: import report and resolving a «name only» vet-journal record', async ({ page }) => {
  await loginAs(page, 'зоотехник')
  await page.goto('/imports/imp-1')
  await expect(page.getByRole('heading', { name: 'По листам' })).toBeVisible()
  await page.goto('/imports/review?code=name_only_inferred')
  await expect(page.getByRole('heading', { name: /Только кличка/ })).toBeVisible()
  await page.getByRole('button', { name: /Это она/ }).click()
  await expect(page.getByText(/Привязано к инв\. №/).first()).toBeVisible()
})

test('7–8: vet records mastitis → operator sees «milk withhold», operator has no repro / disposal', async ({ page }) => {
  await loginAs(page, 'ветврач')
  await page.goto('/events/new/treatment')
  await page.getByRole('combobox', { name: 'Животное' }).fill('1034')
  await page.getByRole('option', { name: /1034/ }).click()
  await page.getByLabel('Диагноз').fill('Мастит (з/л четв.)')
  await page.getByLabel('Препарат').selectOption({ index: (await page.getByLabel('Препарат').locator('option').allTextContents()).findIndex((t) => t.startsWith('Мастиет форте')) })
  await expect(page.getByText(/Молоко не сдавать до/)).toBeVisible()
  await page.getByRole('button', { name: 'Записать лечение' }).click()
  await expect(page.getByText(/для 1034 молоко не сдавать до/).first()).toBeVisible()
  await logout(page)

  await loginAs(page, 'оператор')
  const milk = page.locator('#milk_withhold')
  await expect(milk.getByRole('link', { name: '1034' })).toBeVisible()

  await page.goto('/animals/a00035')
  await expect(page.getByText(/Молоко не сдавать до/)).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Воспроизводство' })).toHaveCount(0)
  await page.getByRole('button', { name: /Событие/ }).click()
  await expect(page.getByRole('menuitem', { name: 'Выбытие' })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: 'Осеменение' })).toHaveCount(0)
  await page.keyboard.press('Escape')

  await page.goto('/events/new/disposal')
  await expect(page.getByRole('heading', { name: 'Доступно руководителю' })).toBeVisible()
})

test('scanner: no camera → manual entry of an ear-tag INZH opens the passport', async ({ page }) => {
  await loginAs(page, 'зоотехник')
  await page.getByRole('button', { name: 'Сканировать бирку камерой' }).click()
  await expect(page.getByRole('dialog', { name: /Сканировать бирку/ })).toBeVisible()
  const manual = page.getByRole('button', { name: 'Ввести номер вручную' })
  if (await manual.isVisible()) await manual.click()
  await page.getByLabel('Номер с бирки').fill('kz t1 49332680')
  await page.getByRole('button', { name: 'Найти' }).click()
  await expect(page).toHaveURL(/\/animals\/a00035/)
  await expect(page.getByRole('heading', { level: 1, name: '1034' })).toBeVisible()
})

test('dry-off list and bulls analytics are on screen for the zootech', async ({ page }) => {
  await loginAs(page, 'зоотехник')
  await expect(page.getByRole('heading', { name: /Запуск — перевод в сухостой/ })).toBeVisible()
  await page.goto('/herd/reproduction')
  await expect(page.getByRole('heading', { name: 'Быки', exact: true })).toBeVisible()
  await expect(page.getByText('95% интервал')).toBeVisible()
})
