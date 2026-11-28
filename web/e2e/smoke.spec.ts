import { expect, test, type Page } from '@playwright/test'

/**
 * Jury scenario from the spec («План и сдача → Сценарий проверки для жюри»).
 * Runs against the dev mock (VITE_MOCK=1) or a deployed build (BASE_URL).
 */

async function loginAs(page: Page, role: 'зоотехник' | 'ветврач' | 'оператор' | 'руководитель') {
  await page.goto('/login')
  await page.getByRole('button', { name: `Войти как ${role}` }).click()
  // the manager starts on the herd picture, everyone else on today's lists
  await expect(page.getByRole('heading', { name: role === 'руководитель' ? 'Картина стада' : 'Сегодня' })).toBeVisible()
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
  await page.getByRole('combobox', { name: 'Животные', exact: true }).fill('1034')
  await page.getByRole('option', { name: /1034/ }).click()
  await page.getByLabel('Диагноз').fill('Мастит (з/л четв.)')
  await page.getByRole('combobox', { name: 'Препарат' }).fill('Мастиет')
  await page.getByRole('option', { name: /Мастиет форте/ }).first().click()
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

test('one pregnancy check for several cows, each with her own result', async ({ page }) => {
  await loginAs(page, 'зоотехник')
  await page.goto('/events/new/pregnancy-check')
  const field = page.getByRole('combobox', { name: 'Животные', exact: true })
  for (const n of ['1010', '1019']) {
    await field.fill(n)
    await page.getByRole('option', { name: new RegExp(n) }).first().click()
  }
  await page.getByRole('button', { name: 'Записать УЗИ' }).click()
  await expect(page.getByText('Результат для каждой коровы — в строке выше')).toBeVisible()
  await page.getByRole('radio', { name: 'Стельная' }).first().click()
  await page.getByRole('radio', { name: 'Яловая' }).nth(1).click()
  await page.getByRole('button', { name: 'Записать УЗИ' }).click()
  await expect(page).toHaveURL(/\/today/)
  await expect(page.getByText('УЗИ: записано на 2 гол.').first()).toBeVisible()
})

test('interface switches to Kazakh and back', async ({ page }) => {
  await loginAs(page, 'зоотехник')
  await page.getByRole('button', { name: 'ҚАЗ' }).first().click()
  await expect(page.getByRole('heading', { name: 'Бүгін' })).toBeVisible()
  await expect(page.getByRole('link', { name: /Табын/ }).first()).toBeVisible()
  await page.getByRole('button', { name: 'РУС' }).first().click()
  await expect(page.getByRole('heading', { name: 'Сегодня' })).toBeVisible()
})

test('manager starts on the herd, adds an animal to a new group, archives it with «Другое»', async ({ page }) => {
  await loginAs(page, 'руководитель')
  await expect(page).toHaveURL(/\/herd$/)
  // the mock keeps state between runs: unique names
  const tag = String(Date.now()).slice(-5)
  const groupName = `Карантин ${tag}`
  const invNo = `9${tag}`

  await page.goto('/herd/groups')
  await page.getByPlaceholder('Например, Дойное 3').fill(groupName)
  await page.getByRole('button', { name: 'Добавить группу' }).click()
  await expect(page.getByRole('link', { name: groupName })).toBeVisible()

  await page.goto('/events/new/animal')
  await page.getByText('Тёлка / корова').click()
  await page.getByText('Покупка').click()
  await page.getByLabel('Дата поступления').fill('2026-10-20')
  await page.getByLabel('Инв. №', { exact: true }).fill(invNo)
  const group = page.getByRole('combobox', { name: 'Группа' })
  await group.fill(groupName)
  await page.getByRole('option', { name: groupName }).click()
  await page.getByRole('button', { name: 'Добавить в реестр' }).click()
  await expect(page.getByRole('heading', { level: 1, name: invNo })).toBeVisible()

  await page.goto('/events/new/disposal')
  await page.getByRole('combobox', { name: 'Животное' }).fill(invNo)
  await page.getByRole('option', { name: new RegExp(invNo) }).first().click()
  await page.getByLabel('Вид выбытия').selectOption('other')
  await page.getByLabel('Причина').fill('передана в другое хозяйство')
  await page.getByRole('button', { name: 'Оформить выбытие' }).click()
  await page.goto('/animals?status=disposed')
  await expect(page.getByText(/в архиве/)).toBeVisible()
})

test('a drug that is not in the dictionary can be typed in', async ({ page }) => {
  await loginAs(page, 'ветврач')
  await page.goto('/events/new/treatment')
  await page.getByRole('combobox', { name: 'Животные', exact: true }).fill('1001')
  await page.getByRole('option', { name: /1001/ }).first().click()
  await page.getByLabel('Диагноз').fill('Мастит')
  const drug = `Препарат-тест ${Date.now()}`
  await page.getByRole('combobox', { name: 'Препарат' }).fill(drug)
  await page.getByRole('option', { name: `Добавить «${drug}»` }).click()
  await page.getByLabel('Курс, дн.').fill('3')
  await page.getByLabel('Ожидание по молоку, дн.').fill('4')
  await page.getByRole('button', { name: 'Записать лечение' }).click()
  await expect(page).toHaveURL(/\/today/)
})

test('calving names the calf; a zootechnician corrects the card after a warning', async ({ page }) => {
  const tag = String(Date.now()).slice(-4)
  await loginAs(page, 'зоотехник')
  await page.goto('/events/new/calving')
  await page.getByRole('combobox', { name: 'Коровы', exact: true }).fill('1033')
  await page.getByRole('option', { name: /1033/ }).first().click()
  await page.getByText('Тёлочка').click()
  await page.getByLabel('Кличка телёнка').fill(`Айсулу ${tag}`)
  await page.getByRole('button', { name: 'Записать отёл' }).click()
  await expect(page).toHaveURL(/\/today/)

  await page.goto(`/animals?q=Айсулу`)
  await page.getByRole('combobox', { name: 'Поиск животного' }).first().fill(`Айсулу ${tag}`)
  await page.getByRole('option', { name: new RegExp(`Айсулу ${tag}`) }).first().click()
  await expect(page.getByText(`Айсулу ${tag}`).first()).toBeVisible()

  await page.getByRole('button', { name: 'Изменить данные' }).click()
  await page.getByLabel('Инв. №', { exact: true }).fill(`8${tag}`)
  await page.getByRole('button', { name: 'Сохранить' }).click()
  await expect(page.getByText('Вы меняете данные паспорта')).toBeVisible()
  await page.getByRole('button', { name: 'Подтвердить изменение' }).click()
  await expect(page.getByRole('heading', { level: 1, name: `8${tag}` })).toBeVisible()
})

test('a veterinarian does not see «Изменить данные»', async ({ page }) => {
  await loginAs(page, 'ветврач')
  await page.goto('/animals/a00034')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Изменить данные' })).toHaveCount(0)
})
