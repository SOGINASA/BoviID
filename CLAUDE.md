# BoviID — цифровой паспорт КРС

AI Industry Hackathon by SKO Hub, кейс № 1. Сдача 01.12.2026 12:00 (Астана). Жюри смотрит только прототип по ссылке и GitHub. Полное ТЗ — у команды (Notion «BoviID — техническое задание для Claude Code»); решения — `docs/decisions.md`.

## Общие правила
- Интерфейс двуязычный: русский (исходный) и казахский — словарь `web/src/i18n/kk.ts`, ключи — русские фразы; новый текст интерфейса добавлять в словарь. Код, таблицы, поля — на английском.
- Не выдумывать данные: все цифры — из Excel заказчика. Excel и производные от него файлы в git не коммитим (`data/`, `web/mock/.data/`).
- Секреты только через `.env`, в git — `.env.example`.
- Коммиты маленькие, по-английски: `feat: …`, `fix: …`, `chore: …`.
- Неоднозначное требование → простой вариант + строка в `docs/decisions.md`.

## Фронтенд (`web/`)
Стек: React 18 + TS strict + Vite, Tailwind 3 (палитра только из `src/styles/tokens.css`), Radix (меню, вкладки, диалоги, тосты), TanStack Query, react-hook-form + zod, Recharts, qrcode, lucide-react, IBM Plex через `@fontsource`.

Команды:
```sh
cd web
npm install
npm run fixtures   # data/*.xlsx → web/mock/.data/db.json (нужен Excel в data/)
npm run dev:mock   # http://localhost:5173 с мок-API /api/v1; демо-входы на /login, пароль demo2026
npm run dev        # прокси /api → Go API (VITE_API_URL, по умолчанию :8080)
npm run typecheck && npm run lint
npm run e2e        # сценарий жюри (Playwright, нужен запущенный dev:mock)
node e2e/shots.mjs # скриншоты экранов (WIDTHS=1440,768 FULL=0 PAGES=…)
```

Структура: `src/api` (контракт `types.ts`, `client.ts`, хуки `queries.ts`), `src/app` (роутинг, каркас, авторизация), `src/ui` (кит), `src/features/*` (экраны), `src/lib/format.ts` — единственное место форматирования. Мок: `web/mock/server.ts` повторяет контракт и матрицу прав сервера.

Правила дизайна (v2, см. `docs/decisions.md`, `docs/design-notes.md`):
- Идентичность: орнамент «қошқар мүйіз» из `src/ui/brand.tsx` (Logo, Horn, OrnamentBand, Rosette, CowIllustration); бирюза «көк» — действия, золото «алтын» — орнамент и бренд. Смысловые цвета (зелёный — стельная, красный — молоко не сдавать / положительный тест, охра — внимание) с брендом не смешивать; статус всегда цвет + слово.
- Шрифты: Rubik — заголовки (`font-display`), Golos Text — текст, IBM Plex Mono — ИНЖ, инв. №, коды, серии, акты. Числа `tabular-nums`, в таблицах вправо.
- Форма: карточки `.card` (радиус 20, тонкая тень), поля и кнопки 12, теги-пилюли; интерактивные карточки — `.card-hover`.
- Движение: `.enter` (+ `--i` для ступенчатости), `.reveal` + `useReveal`, `useCountUp`; только transform/opacity, всё уважает `prefers-reduced-motion`.
- Плотные таблицы для данных; на телефоне (< 640) — карточки/строки. Проверять 390 / 768 / 1440 и печать.
- Источник данных виден: «Ветжурнал, стр. 412», «привязано по кличке».
- Состояния: скелетоны с мерцанием, пусто одной строкой + действие, ошибка + «Повторить», нет прав — кому доступно.
- Нельзя: выдуманные цифры, эмодзи, «ИИ/умный», круговые диаграммы.
- Язык фермы: «дни доения», «сом. клетки, тыс./мл», «стельная», «яловая».
- Маршруты: `/` — главная (публичная), `/today` — рабочий экран.

Мобильная версия (телефон < 640 px, стиль iOS):
- Компоненты — `web/src/mobile/`: NavBar, LargeTitle (через TitleContext), Sheet, ActionSheet, SegmentedControl, InsetList/ListRow, SearchScreen, PullToRefresh, StickyActionBar, haptics, useMedia (`usePhone`).
- Экраны с отдельной мобильной разметкой: `TodayMobile`, `AnimalsMobile`, `PassportMobileHeader`, `HerdGroupsMobile`; `PageHeader` на телефоне сам рисует большой заголовок.
- Меню и выбор — шторки/action sheet, не выпадающие списки; поля ≥ 17 px; цели нажатия ≥ 44 px.
- Анимации появления только с `fill-mode: backwards` (иначе ломается `position: fixed`).
- Проверка: `node e2e/.shots/ios.mjs` (эмуляция iPhone 13) — скрипт локальный, в .gitignore.

## Android (`android/`)
- Нативный клиент Kotlin + Jetpack Compose, один модуль `app`, MVVM и ручной `AppContainer`.
- Версии Android Gradle Plugin, Kotlin, Compose и сетевых библиотек зафиксированы в `android/gradle/libs.versions.toml` и `android/app/build.gradle.kts`.
- `app/src/main/java/kz/boviid/app/data` содержит API DTO, cookie-сессию и репозитории; `ui` — Compose экраны/ViewModel; строки — `res/values` и `res/values-kk`.
- Авторизация использует `boviid_sid`; API маршруты Retrofit задаются без начального `/`, чтобы сохранялся префикс `/bovi/api/v1/`.
- Инструкция для импорта и сборки APK: `android/README.md`.

## iOS (`ios/`)
SwiftUI, iOS 17+, офлайн-первое приложение к тому же Go API (`/api/v1`, по умолчанию прод `…/bovi/api/v1`, меняется в «Ещё»).
```sh
cd ios
xcodegen generate        # после добавления файлов; BoviID.xcodeproj в git
open BoviID.xcodeproj
cd ../web && npx vite-node ../ios/scripts/export-l10n.ts   # после правки kk.ts
```
- `Core/AppStore.swift` — кэш, очередь записей (`Outbox.swift`), синхронизация; каждая запись несёт `client_id`.
- Новые фразы — через `t("…")` и в `web/src/i18n/kk.ts`, затем выгрузить словарь.
- Интеграционный тест очереди — только против локального API, не прода (см. `ios/README.md`).
