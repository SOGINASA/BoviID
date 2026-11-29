# Картинки для README и презентации

Иллюстрации 1, 3–6 и график модели уже вставлены в README. В README используются сжатые JPEG-копии (`docs/img/*.jpg`, 200–300 КБ), PNG-оригиналы лежат рядом — для презентации и Figma. Обложка 2 и фон 7 — для презентации и соцсетей. График модели (`model-chart.png`) построен скриптом из `models.json`, числа не вписывались вручную.

Картинки бывают трёх видов, и делаются они по-разному:

| Вид | Как делать | Почему |
|---|---|---|
| **Иллюстрации** (атмосфера, люди, ферма) | генерация по промптам ниже | передают ощущение продукта |
| **Схемы и графики** (поток данных, архитектура, метрики модели) | Mermaid уже в README; графики — по числам в Figma или Recharts | генератор искажает текст и цифры, а жюри цифры проверит |
| **Скриншоты** | снимать с прототипа, список ниже | лучше всего продают реальный продукт |

## Общие правила для генерации

- **Никакого текста и цифр в сгенерированной картинке.** Генераторы пишут кириллицу с ошибками и придумывают числа. Подписи добавлять потом в Figma шрифтами проекта: Rubik — заголовки, Golos Text — текст.
- **Экраны телефонов и ноутбуков — пустые или однотонные.** Потом в них вставляется реальный скриншот (Figma: прямоугольник экрана → вставить скриншот → маска). Сгенерированный интерфейс с выдуманными цифрами показывать нельзя.
- Без роботов, «мозгов», нейросетей, голограмм, неона и прочих клише про «ИИ». Продукт — про ферму и людей.
- Без эмодзи и круговых диаграмм.
- Люди — казахстанские фермеры и специалисты: современная рабочая одежда, без карнавальных национальных костюмов.
- Коровы — голштинская порода (чёрно-пёстрая), жёлтые ушные бирки **без надписей**.
- Место действия — Северный Казахстан: ровная степь, широкое небо, современный молочный комплекс.

**Стиль (добавлять в каждый промпт):**
```
flat editorial illustration, soft grain texture, calm composition, generous negative space,
limited palette: warm milk background #F5F1E8, deep turquoise #0B6E75, muted gold #C9A227,
graphite #333333, sage green #91A88D, soft mint #B9DDB6, a touch of peach #FFBDB0,
subtle Kazakh "koshkar muiz" ram-horn ornament as thin gold line accents,
no text, no letters, no numbers, no logos, no watermark
```

**Негативный промпт (где поддерживается):**
```
text, letters, numbers, captions, logos, watermark, UI with data, charts with numbers, robots,
brain, neural network, hologram, neon, glowing circuits, emoji, pie chart, cartoonish exaggeration,
national costume, distorted hands, extra fingers, distorted cow anatomy, five-legged cow, readable ear tag
```

Сгенерировать 4–8 вариантов, выбрать один, затем доработать: подписи, вставка скриншотов, кадрирование.

---

## 1. Обложка README и превью репозитория — `docs/img/hero.png`

**Размер:** 1280×640 (2:1). Этот же файл загрузить в GitHub → Settings → Social preview.
**Задача:** с первого взгляда показать «ферма + телефон + паспорт», оставить левую треть под название.

```
Wide hero banner, 2:1. Right two thirds: a modern dairy barn at the edge of the endless North Kazakhstan
steppe at golden hour, a few Holstein black-and-white cows calmly standing, yellow blank ear tags.
In the foreground a hand of a farm specialist in a dark work jacket holds a smartphone with a plain
turquoise blank screen (screen will be replaced later), angled toward the viewer.
A thin gold ram-horn ornament band runs horizontally across the lower edge of the image.
Left third: calm empty warm-milk background area for the title, with very faint gold ornament pattern.
[стиль]
```

**В Figma:** слева заголовок «BoviID» (Rubik Bold), под ним «Цифровой паспорт КРС» и строка «От журналов фермы — к паспорту каждой коровы». В экран телефона вставить скриншот «Сегодня» с iOS.

---

## 2. Обложка для презентации и соцсетей — `docs/img/cover-square.png`

**Размер:** 1080×1080.

```
Square composition, centered: a single Holstein cow portrait in three-quarter view, calm and dignified,
standing in the steppe under a wide sky. Behind the cow, a large soft rounded rectangle "card" shape in
warm white floats like a document, with a thin gold ram-horn ornament border and an empty square area
where a QR code will be placed later. Muted, premium, editorial.
[стиль]
```

**В Figma:** вставить настоящий QR с выписки прототипа и подпись «Паспорт, которому можно верить».

---

## 3. «Журналы → паспорт» — `docs/img/before-after.png`

**Размер:** 1600×700. **Где:** раздел «На реальных данных фермы».
**Задача:** показать суть продукта: разрозненные таблицы превращаются в одну историю животного.

```
Horizontal before-and-after illustration, left to right flow.
Left side: a messy pile of nine overlapping paper ledgers and spreadsheet sheets, slightly tilted,
coffee stain, sticky notes, abstract grid lines with no readable content, muted grey tones.
A flowing ribbon of thin gold ram-horn ornament comes out of the pile and moves to the right,
gradually organizing into clean lines.
Right side: one clean vertical "passport" card in warm white with a small cow silhouette at the top
and a neat vertical timeline of evenly spaced turquoise dots connected by a line (birth, insemination,
calving, treatment), no text.
Clear contrast: chaos on the left, calm order on the right.
[стиль]
```

**В Figma:** над левой частью — «9 листов Excel, 82 620 строк», над правой — «один паспорт · источник у каждой записи». Цифры брать только из README.

---

## 4. Работа без сети в коровнике — `docs/img/offline-barn.png`

**Размер:** 1200×800. **Где:** раздел «Работает в коровнике без сети».

```
Inside a modern, clean free-stall dairy barn, soft daylight through high windows.
A young Kazakh woman zootechnician in a dark green work jacket and rubber boots stands next to a
Holstein cow, scanning the cow's blank yellow ear tag with her smartphone held in one hand.
The phone screen is a plain turquoise blank rectangle.
Subtle visual hint of no connectivity: a small faded signal-bars symbol crossed out, drawn as a thin
graphite line icon floating near the phone, no text.
Calm, focused, competent mood.
[стиль]
```

**В Figma:** в телефон вставить скриншот iOS «Записи» с плашкой «Нет сети · 3» или очередью «Ждут отправки». Подпись: «Записи сохраняются на телефоне и уходят на сервер сами».

---

## 5. Четыре роли — `docs/img/roles.png`

**Размер:** 1600×600, четыре равные колонки. **Где:** раздел «Возможности по ролям».

```
Four equal vertical panels side by side, same flat editorial style, each a half-length portrait of
one farm professional, all Kazakh, modern workwear, friendly and confident:
1) zootechnician woman with a tablet, a Holstein cow behind her;
2) veterinarian man in a light blue coat with a stethoscope and a small medicine vial;
3) milking parlor operator woman in a white apron next to stainless milking equipment;
4) farm manager man in a quilted vest looking at a laptop, barns visible through a window.
Each panel has a thin gold ram-horn ornament line at the bottom. Consistent lighting and palette.
[стиль]
```

**В Figma:** подписи под колонками: «Зоотехник — воспроизводство», «Ветврач — здоровье», «Оператор — молоко», «Руководитель — решения».

---

## 6. Проверка выписки по QR — `docs/img/qr-check.png`

**Размер:** 1200×800. **Где:** раздел «Покупатель, инспектор, ветслужба».

```
At an outdoor livestock sale yard in the steppe, a buyer man in a winter jacket holds a printed
one-page document with an empty square area (QR will be added later) and scans it with his smartphone.
Beside him the farm specialist woman holds the halter of a Holstein heifer. Trust and a handshake
atmosphere, wooden fences, wide sky. Phone screen plain blank. No text on the paper, only abstract lines.
[стиль]
```

**В Figma:** на лист — настоящий QR выписки, в телефон — скриншот страницы проверки `/verify/…`.

---

## 7. Фон для экранов приложений — `docs/img/apps-bg.png`

**Размер:** 1600×900. Под коллаж из реальных скриншотов: iPhone, Android, ноутбук.

```
Minimal background for a device mockup composition: warm milk color field with a very large, faint
gold ram-horn ornament pattern in one corner and a soft sage-green steppe horizon line at the bottom.
Lots of empty space in the center. No devices, no text.
[стиль]
```

**В Figma:** рамки устройств (Apple Design Resources, Android-рамки из Figma Community), внутри — реальные скриншоты из списка ниже.

---

## Графики — строить по числам, не генерировать

### `docs/img/model-chart.png` — риск выбраковки на 90 дней

Источник: `GET /api/v1/public/models` и `web/mock/.data/models.json` (отложенный период 01.07.2025–01.08.2026, 6 831 срез).

Предлагаемый вид — **две горизонтальные полосы** «доля выбывших в следующие 90 дней»:
- в среднем по стаду — 4,8 %;
- в группе риска модели — 23,8 % (в 4,9 раза выше).

Подпись под графиком: «В группу риска попадает 12 % коров — и 61 % тех, кто действительно выбыл».

Цвета: полоса модели — бирюза `#0B6E75`, ориентир — графит `#333333` с прозрачностью 40 %. Значения подписаны справа от полос. Ось начинается с нуля. Без круговой диаграммы.

### `docs/img/import-funnel.png` — что стало с 82 620 строками (по желанию; в README уже есть Mermaid)

Одна горизонтальная полоса, разбитая на части: принято как есть — 56 760, исправлено правилами — 25 527, на проверку человеку — 333, потеряно — 0. Цвета: графит, бирюза, охра `#8F5B00`.

---

## Скриншоты с прототипа

Сохранять в `docs/img/screens/`. Ширина — 1440 (десктоп), 390 (телефон). Язык — русский; один-два экрана снять на казахском, чтобы показать двуязычие.

| Файл | Экран | Роль | Что должно быть видно |
|---|---|---|---|
| `landing.png` | `/` главная | — | первый экран с числами фермы |
| `today.png` | `/today` | зоотехник | списки «Запуск», «УЗИ», «Отёлы» |
| `passport.png` | паспорт коровы с длинной историей | зоотехник | родословная, кривая лактации, источник записи |
| `treatment.png` | «Внести → Лечение» | ветврач | выбор препарата, «Молоко не сдавать до …» |
| `multi.png` | «Внести → УЗИ» на 3–4 коровы | зоотехник | у каждой коровы свой результат |
| `milk-list.png` | `/print/milk-list` | оператор | печатный лист |
| `herd.png` | `/herd` | руководитель | группы, причины выбытия |
| `repro.png` | `/herd/reproduction` | руководитель | по быкам и техникам с интервалами |
| `model.png` | `/herd/model` | руководитель | модель против ориентира, факторы |
| `import.png` | `/imports/<id>` | руководитель | отчёт с примерами «было → стало» |
| `review.png` | `/imports/review` | зоотехник | кандидаты с причинами |
| `print.png` | `/animals/<id>/print` | любая | выписка с QR |
| `verify.png` | `/verify/<token>` | без входа | страница проверки |
| `kk.png` | `/today` на казахском | зоотехник | переключатель ҚАЗ |
| `ios-today.png` | iOS «Сегодня» | зоотехник | iPhone, светлая тема |
| `ios-offline.png` | iOS «Записи» без сети | зоотехник | очередь «Ждут отправки» |
| `ios-passport.png` | iOS паспорт | зоотехник | шапка, теги, факты |
| `android.png` | Android «Сегодня» или паспорт | любая | для коллажа |

Подсказки:
- Десктопные скриншоты снимаются скриптом `cd web && WIDTHS=1440,390 ROLE=zootech PAGES=/today,/herd node e2e/shots.mjs` (по умолчанию снимает мок `npm run dev:mock`; для прототипа задать `BASE=` с его адресом — id животных там другие).
- iOS — симулятор iPhone, ⌘S в Simulator или `xcrun simctl io booted screenshot файл.png`.
- Перед съёмкой выбрать коров с полной историей: красивый паспорт продаёт лучше пустого.
- На скриншотах не должно быть паролей: экран входа снимать без раскрытого пароля.
