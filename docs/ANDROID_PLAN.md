# BoviID Android — план для агента

Задача: нативное Android-приложение BoviID на Kotlin + Jetpack Compose в каталоге `android/` этого репозитория. Приложение — полевой клиент существующего Go API: вход, «Сегодня», поиск животных, сканер бирки/QR, паспорт, внесение событий.

Срок сдачи хакатона — **01.12.2026 12:00 (Астана)**. Объём ниже рассчитан на это; всё, что помечено «если останется время», делать только после этапа 6.

---

## 0. Главное ограничение: собрать нельзя

На машине нет Android Studio, JDK, Gradle и Docker. Собирать будет другой человек. Ты **не можешь** запустить компиляцию, поэтому:

- Пиши консервативно: никаких annotation processors (KAPT/KSP), никакого Hilt/Room/Dagger, никаких экспериментальных API без `@OptIn` и необходимости.
- Только версии из таблицы в разделе 3 — они проверенно совместимы между собой. Не повышай и не добавляй библиотеки сверх списка.
- После каждого файла перечитывай его: импорты на месте, имена классов/функций совпадают с объявлениями в других файлах, `when` по sealed/enum исчерпывающий, нет опечаток в пакетах.
- В конце каждого этапа прогоняй самопроверку (раздел 7).
- Gradle wrapper: создай `gradle/wrapper/gradle-wrapper.properties`; `gradle-wrapper.jar` и `gradlew` не генерируй — Android Studio восстановит их при импорте (указать это в `android/README.md`).

## 1. Правила проекта (из `CLAUDE.md`)

- Интерфейс двуязычный: русский (исходный) и казахский. Переводы брать из `web/src/i18n/kk.ts` (ключ — русская фраза, значение — казахская). Код, идентификаторы, поля — по-английски.
- Не выдумывать данные: все цифры приходят с API. Никаких заглушек с фейковыми коровами в релизной сборке.
- Нельзя: эмодзи, слова «ИИ/умный», круговые диаграммы.
- Статус всегда цвет + слово (не только цвет).
- Язык фермы: «дни доения», «сом. клетки, тыс./мл», «стельная», «яловая», «молоко не сдавать до …».
- Коммиты маленькие, по-английски: `feat(android): …`, `fix(android): …`, `chore(android): …`. Один этап = минимум один коммит. **Не пушить** без явной просьбы пользователя.
- Неоднозначное требование → простой вариант + строка в `docs/decisions.md`.
- Не трогать `web/`, `api/`, `ml/` — приложение работает с API как есть.

## 2. Что уже есть на сервере (изучено)

**Базовый адрес API:** `https://foodtrack.beast-inside.kz/bovi/api/v1/`
Локально (эмулятор): `http://10.0.2.2:8080/api/v1/`.

**Аутентификация — cookie, не Bearer.**
- `POST auth/login` `{login, password}` → 200 + `Set-Cookie: boviid_sid=…` (HttpOnly, SameSite=Lax, path `/`), тело = `Me`.
- Все защищённые запросы требуют cookie `boviid_sid`. Сессия живёт 12 ч. Любой 401 → очистить cookie, перейти на экран входа.
- `GET auth/me` → `Me { user: User, permissions: string[], as_of_date: "YYYY-MM-DD" }`.
- `POST auth/logout`.
- `GET auth/demo-accounts` (публичный) — демо-логины `zootech`, `vet`, `operator`, `manager` с паролем, если на сервере включён демо-режим; иначе пустой список.
- Логин ограничен 10 запросами в минуту (ответ 429).

**Ошибки:** тело `{ code, message, details?: {field: text} }`. `message` уже на русском — показывать как есть. Сетевая ошибка → «Нет связи с сервером. Проверьте подключение и повторите.»

**Пагинация:** `?limit=50&offset=0` (limit ≤ 200), ответ `{ items, total, limit, offset }`.

**Роли и права:** матрица — `api/internal/auth/permissions.go`. UI скрывает действия по `Me.permissions`, сервер всё равно проверяет. Если нет права — показать «Доступно: <роли>», а не пустоту.

**Эндпоинты, нужные приложению** (полный список — `api/internal/http/handler/routes.go`, схемы — `api/cmd/api/openapi.json`, типы — `web/src/api/types.ts`):

| Экран | Метод и путь | Право |
|---|---|---|
| Сегодня | `GET today` → `Today { as_of, lists: TodayList[] }` | — |
| Поиск | `GET search?q=` → `SearchHit[]` | — |
| Список | `GET animals?status=in_herd&sex=&group=&milk_withhold=1&gaps=1&alarm=1&sort=inv&dir=asc&limit&offset` → `Page<AnimalListItem>` | — |
| Сканер | `GET scan/resolve?code=<сырая строка>` → `{animal_id, matched: qr\|inzh\|inv}`; 404 — не найдено | — |
| Паспорт | `GET animals/{id}` → `AnimalDetail` | — |
| Хронология | `GET animals/{id}/timeline` | — |
| Лактации | `GET animals/{id}/lactations` | — |
| Воспроизводство | `GET animals/{id}/reproduction` | `repro:read` |
| Прогноз | `GET animals/{id}/predictions` | `repro:read` |
| Здоровье | `GET animals/{id}/health` | `vet:read` |
| Перемещения | `GET animals/{id}/movements` | — |
| Потомство | `GET animals/{id}/offspring` | — |
| QR выписки | `GET animals/{id}/certificate`, `POST`/`DELETE animals/{id}/public-link` | — |
| Справочники | `GET dictionaries` → `Dictionaries` | — |
| Лечение | `POST animals/{id}/treatments` | `vet:write` |
| Осеменение | `POST animals/{id}/inseminations` | `repro:write` |
| УЗИ | `POST animals/{id}/pregnancy-checks` | `repro:write` |
| Отёл | `POST animals/{id}/calvings` | `calvings:write` |
| Перевод | `POST animals/{id}/movements` | `movements:write` |
| Отмена события | `DELETE events/{id}` (только автор, в коротком окне — см. `events_undo.go`) | — |

**Тела событий** (валидация — `validateEvent` в `api/internal/http/handler/events.go`; полный набор полей каждой формы — в `web/src/features/events/NewEventPage.tsx`, повторить их):
- Общее: `date` — `YYYY-MM-DD`, обязательно, не позже сегодняшнего дня сервера. **По умолчанию подставлять `Me.as_of_date`**, а не дату устройства (данные — снимок на дату).
- Осеменение: `bull_id` (из `dictionaries.bulls`), `technician`, `heat_detection` = `observation` | `synchronization`.
- УЗИ: `result` = `pregnant` | `open`.
- Отёл: `ease` = `easy` | `assisted` | `difficult`, `calf_alive: bool`, `calf_sex` = `female` | `male` (если жив).
- Лечение: `diagnosis`, `drug`, `course_days`, `milk_withdrawal_days` (0–60; подставлять из `dictionaries.drugs`). `milk_ok_from` считает сервер — показать из ответа.
- Перевод: `to_group` (из `dictionaries.groups`).
- Ответ 201: `{ id, animal_id, message, milk_ok_from?, calf_id? }` → снекбар с `message` и кнопкой «Отменить» (`DELETE events/{id}`).
- 409 `invalid_state` — животное выбыло; 422 `validation` — подсветить поля из `details`.

**Формат QR выписки:** `https://<домен>/verify/<token>`. Сканер не разбирает его сам — любую считанную строку отдаёт в `scan/resolve`, сервер понимает QR, ИНЖ в любом написании (`KZT…`, `T…`, 9 цифр) и инвентарный номер.

## 3. Стек и версии (фиксированные)

| Что | Версия |
|---|---|
| Gradle (wrapper) | 8.11.1 |
| Android Gradle Plugin | 8.7.3 |
| Kotlin + `kotlin.plugin.compose` + `kotlin.plugin.serialization` | 2.0.21 |
| compileSdk / targetSdk / minSdk | 35 / 35 / 26 |
| JVM target | 17 |
| Compose BOM | 2024.12.01 (material3, ui, ui-tooling-preview, material-icons-extended) |
| androidx.core:core-ktx | 1.15.0 |
| androidx.appcompat:appcompat | 1.7.0 (только для смены языка приложения) |
| androidx.activity:activity-compose | 1.9.3 |
| androidx.lifecycle: runtime-ktx, viewmodel-compose, runtime-compose | 2.8.7 |
| androidx.navigation:navigation-compose | 2.8.5 |
| com.squareup.retrofit2: retrofit, converter-kotlinx-serialization | 2.11.0 |
| com.squareup.okhttp3: okhttp, logging-interceptor | 4.12.0 |
| org.jetbrains.kotlinx:kotlinx-serialization-json | 1.7.3 |
| org.jetbrains.kotlinx:kotlinx-coroutines-android | 1.9.0 |
| androidx.camera: camera-camera2, camera-lifecycle, camera-view | 1.4.1 |
| com.google.mlkit:barcode-scanning | 17.3.0 |
| com.google.zxing:core (рисовать QR выписки) | 3.5.3 |

Всё через `gradle/libs.versions.toml`. Репозитории: `google()`, `mavenCentral()`.

Архитектура: один модуль `app`, MVVM — `ViewModel` + `StateFlow<UiState>`, корутины. DI вручную: объект `AppContainer` в `BoviApp : Application` создаёт `OkHttpClient`, `Retrofit`, репозитории; ViewModel получают его через `viewModelFactory { initializer { … } }`.

## 4. Структура `android/`

```
android/
  settings.gradle.kts
  build.gradle.kts
  gradle.properties                 # android.useAndroidX=true, kotlin.code.style=official, org.gradle.jvmargs=-Xmx2g
  gradle/libs.versions.toml
  gradle/wrapper/gradle-wrapper.properties
  README.md                         # инструкция для сборщика
  app/
    build.gradle.kts
    proguard-rules.pro              # правила для kotlinx.serialization и Retrofit (release с minify=false — допустимо)
    src/main/
      AndroidManifest.xml
      res/
        values/strings.xml          # русский
        values-kk/strings.xml       # казахский
        values/themes.xml           # Theme.BoviID (parent Theme.AppCompat.DayNight.NoActionBar — нужен для AppCompat-локалей)
        xml/locales_config.xml      # ru, kk
        xml/network_security_config.xml   # cleartext только для 10.0.2.2 и localhost
        font/                       # rubik_*.ttf, golos_text_*.ttf, ibm_plex_mono_*.ttf
        drawable/ic_launcher_foreground.xml   # векторная иконка (рог «қошқар мүйіз» из web/src/ui/brand.tsx)
        mipmap-anydpi-v26/ic_launcher.xml, ic_launcher_round.xml
      java/kz/boviid/app/
        BoviApp.kt                  # Application + AppContainer
        MainActivity.kt             # AppCompatActivity + setContent
        data/
          net/ApiService.kt         # Retrofit-интерфейс
          net/ApiClient.kt          # OkHttp, CookieJar, Json, обработка ошибок
          net/PersistentCookieJar.kt
          net/ApiResult.kt          # sealed: Ok / Err(code, message, details, httpStatus) / Network
          model/*.kt                # @Serializable DTO из web/src/api/types.ts
          repo/AuthRepository.kt, AnimalRepository.kt, EventRepository.kt, DictionaryRepository.kt
          prefs/Settings.kt         # SharedPreferences: cookie, язык, baseUrl (debug)
        ui/
          theme/Color.kt, Type.kt, Shape.kt, Theme.kt
          components/               # StatusPill, MonoText, ErrorState, EmptyState, Skeleton, SectionCard, PermissionNote
          nav/BoviNavHost.kt, Routes.kt, BottomBar.kt
          login/LoginScreen.kt, LoginViewModel.kt
          today/TodayScreen.kt, TodayViewModel.kt
          animals/AnimalsScreen.kt, AnimalsViewModel.kt
          scan/ScanScreen.kt, ScanViewModel.kt, BarcodeAnalyzer.kt
          passport/PassportScreen.kt, PassportViewModel.kt, tabs/*.kt, CertificateSheet.kt
          events/EventFormScreen.kt, EventViewModel.kt, forms/*.kt
          profile/ProfileScreen.kt
        util/Format.kt              # единственное место форматирования дат/чисел (как web/src/lib/format.ts)
```

Пакет приложения: `kz.boviid.app`. `namespace` = `applicationId` = `kz.boviid.app`.

## 5. Этапы

### Этап 0 — каркас
1. Gradle-файлы по разделу 3; `buildFeatures { compose = true; buildConfig = true }`.
2. `BuildConfig.API_BASE_URL`: в `debug` и `release` — `"https://foodtrack.beast-inside.kz/bovi/api/v1/"` (с завершающим `/`). В debug дать переопределение адреса на экране профиля (для локального сервера). Второе поле — `BuildConfig.WEB_BASE_URL` (публичный адрес веба для ссылок `/verify/<token>`); точное значение уточнить у пользователя, до ответа — `"https://foodtrack.beast-inside.kz"` + строка в `decisions.md`.
3. Манифест: `INTERNET`, `CAMERA` (+ `<uses-feature android:name="android.hardware.camera" android:required="false"/>`), `android:localeConfig`, `networkSecurityConfig`, сервис `androidx.appcompat.app.AppLocalesMetadataHolderService` с `autoStoreLocales=true` (смена языка на API < 33).
4. Тема из `web/src/styles/tokens.css`:
   - фон `#F5F1E8`, поверхность `#FFFFFF`, утопленная `#EFEADF`, граница `#E3DCCD`/`#CFC6B4`;
   - текст `#1C2420`, приглушённый `#5B635D`, бледный `#6B706A`;
   - primary (көк) `#0B6E75`, pressed `#095B61`, soft `#E0F0EF`, on-soft `#074A4F`;
   - золото (алтын) `#C9A227`, soft `#FBF3DC`, ink `#8A6A12` — только бренд/орнамент, не кнопки;
   - danger `#B3261E`/`#FBE6E3`, warning `#8F5B00`/`#F8ECD3`, ok `#2F6B3F`/`#E3F0E4`, info `#355C9A`/`#E6EDF7`.
   - Смысловые цвета (`ok` — стельная, `danger` — молоко не сдавать / положительный тест, `warning` — внимание) держать отдельным объектом `BoviColors.status`, не смешивать с брендом.
   - Скругления: карточки 20 dp, поля и кнопки 12 dp, теги — пилюли. Тени тонкие (elevation 1–2 dp).
   - Тёмная тема — не делать (решение записать в `docs/decisions.md`).
5. Шрифты: Rubik — заголовки, Golos Text — текст, IBM Plex Mono — ИНЖ, инв. №, коды, серии. Скачать статические TTF (Regular/Medium/SemiBold или вариативные) из `https://github.com/google/fonts` (`ofl/rubik`, `ofl/golostext`, `ofl/ibmplexmono`) через curl, имена файлов — `[a-z0-9_]`. Если скачать не удалось — системный шрифт + строка в `decisions.md`. Числа — `fontFeatureSettings = "tnum"`.
6. Иконка: адаптивная, векторная, фон `#0B6E75`, рог золотом. Путь SVG взять из `web/src/ui/brand.tsx` (`Horn`/`Logo`).

**Готово, когда:** проект открывается в Android Studio и запускается пустой экран в теме.

### Этап 1 — сеть и вход
1. `PersistentCookieJar`: хранит cookie `boviid_sid` в SharedPreferences (значение + expiresAt), отдаёт на тот же хост; `clear()` при выходе и 401.
2. `ApiClient`: `Json { ignoreUnknownKeys = true; explicitNulls = false; coerceInputValues = true }`; таймауты 20 с; logging только в debug (уровень BASIC, без тел — там cookie).
3. **Пути в Retrofit без ведущего `/`** (`@GET("animals")`, а не `@GET("/animals")`), иначе теряется префикс `/bovi/api/v1`.
4. Обёртка `suspend fun <T> call(block): ApiResult<T>`: разбирает `ApiErrorBody`, ловит `IOException` → `Network`, 401 → глобальный `SharedFlow<Unit>` «сессия истекла».
5. DTO: перенести из `web/src/api/types.ts` только используемые (`User`, `Me`, `Page<T>`, `AnimalListItem`, `SearchHit`, `AnimalDetail` и вложенные, `TimelineEvent`, `Lactation`, `MilkTestPoint`, `Insemination`, `Calving`, `Treatment`, `VetProcedure`, `Movement`, `Offspring`, `Certificate`, `Today`, `TodayList`, `TodayRow`, `Dictionaries`, `EventCreated`, `ScanResolved`, `Prediction`/`Predictions`, `ReproState`). Сверить имена полей с Go-DTO (`api/internal/http/handler/*.go`) и `openapi.json`. Все поля, которые в TS `| null` или `?`, — nullable со значением по умолчанию `null`. Строковые union-типы — `String` + функции-маппинги в `Format.kt` (не enum: новое значение с сервера не должно ронять разбор). `TodayRow.cells: Map<String, JsonPrimitive?>`.
6. `LoginScreen`: логин, пароль (показать/скрыть), кнопка «Войти», ошибка под формой; ниже — чипы демо-учёток из `auth/demo-accounts` (по нажатию заполняют поля). Орнамент/логотип сверху.
7. Старт приложения: если есть cookie → `auth/me`; 200 → главный экран, 401 → вход. `Me` держать в `SessionStore` (StateFlow) — из него права и `as_of_date`.

**Готово, когда:** вход демо-учёткой ведёт на пустой главный экран, перезапуск приложения не требует повторного входа, «Выйти» возвращает на вход.

### Этап 2 — навигация и экраны чтения
1. Нижняя панель (Material 3 `NavigationBar`): «Сегодня», «Животные», «Сканер» (центральная), «Профиль». Маршруты в `Routes.kt`; паспорт — `animal/{id}`, форма — `event/{animalId}/{type}`.
2. **Сегодня** (`GET today`): заголовок с датой `as_of` («Данные на 12 марта 2025»); каждый `TodayList` — карточка: заголовок, счётчик `total`, строки из `rows`. Колонки рисовать универсально по `columns` (`mono` → IBM Plex Mono, `numeric` → выравнивание вправо + tnum). Пустой список — `empty` одной строкой. Тап по строке → паспорт. Pull-to-refresh (`PullToRefreshBox` из material3).
3. **Животные**: поле поиска сверху (debounce 300 мс → `GET search?q=`, при пустом запросе — `GET animals` с бесконечной прокруткой по 50). Фильтры чипами: «Молоко не сдавать» (`milk_withhold=1`), «Тревоги» (`alarm=1`), «Пробелы в данных» (`gaps=1`), пол. Строка: инв. № (mono), кличка, ИНЖ (mono, мелко), группа, пилюля состояния (`phys`: стельная/яловая/осеменена/сухостой/…, цвет + слово), дни доения, отметка «молоко не сдавать до …» красным.
4. **Паспорт** (`GET animals/{id}`): шапка — инв. №, кличка, ИНЖ, порода, дата рождения/возраст, группа, статус, лактация и дни доения; красная плашка при `milk_withhold`/тревоге (`alarms`); кнопка QR. Ниже — вкладки (`ScrollableTabRow`): «Хронология», «Воспроизводство», «Здоровье», «Лактации», «Перемещения», «Происхождение». Вкладку без права не скрывать молча — показывать «Нет доступа. Доступно: зоотехник, ветврач, …». Данные вкладки грузить лениво при первом открытии. Источник данных показывать, если есть (`SourceRef` → «Ветжурнал, стр. 412»).
   Повторить содержание вкладок по `web/src/features/passport/tabs/*.tsx` в упрощённом мобильном виде (списки карточек, не таблицы). Лактации — список лактаций + простой линейный график контрольных доек на Compose `Canvas` (если не успеваешь — таблица значений).
5. Кнопка «+ Событие» на паспорте (FAB) → bottom sheet со списком событий, доступных роли (порядок и названия — `web/src/features/events/catalog.ts`).
6. Состояния на всех экранах: скелетон (мерцание через `infiniteTransition` альфы), ошибка + «Повторить», пусто одной строкой + действие.

**Готово, когда:** под ролью `zootech` видны «Сегодня», список с поиском и паспорт со всеми вкладками; под `operator` вкладки «Воспроизводство» и «Здоровье» показывают «Нет доступа».

### Этап 3 — сканер
1. Запрос разрешения камеры (`rememberLauncherForActivityResult(RequestPermission)`); при отказе — объяснение + кнопка в настройки + ручной ввод.
2. CameraX `PreviewView` в `AndroidView` + `ImageAnalysis` (STRATEGY_KEEP_ONLY_LATEST) → ML Kit `BarcodeScanning.getClient(BarcodeScannerOptions` с форматами QR_CODE, CODE_128, CODE_39, EAN_13, DATA_MATRIX`)`. Не забывать `imageProxy.close()` в `addOnCompleteListener`.
3. Рамка-видоискатель, фонарик (`camera.cameraControl.enableTorch`), подпись «Наведите на бирку или QR выписки».
4. При первом распознанном коде — пауза анализа, вибрация, `GET scan/resolve?code=` → переход в паспорт. 404 → нижняя панель «Не найдено: <код>» + «Сканировать ещё».
5. Ручной ввод: поле «ИНЖ или инв. №» внизу экрана → тот же `scan/resolve`.

**Готово, когда:** скан QR со страницы печати выписки (`/animals/:id/print` в вебе) открывает паспорт этого животного.

### Этап 4 — внесение событий
1. `GET dictionaries` кэшировать в памяти на сессию.
2. Формы — по одной на тип: лечение, осеменение, УЗИ, отёл, перевод. Поля и подписи — как в `web/src/features/events/NewEventPage.tsx`. Выбор из справочника — bottom sheet со списком и поиском (не выпадающие меню). Дата — `DatePickerDialog` с ограничением максимумом `as_of_date`.
3. Лечение: при выборе препарата подставлять `course_days`, `milk_withdrawal_days`; показывать расчёт «Молоко не сдавать до …» (дата + курс + ожидание) до отправки; после ответа — значение из `milk_ok_from`.
4. Клиентская проверка обязательных полей перед отправкой; ошибки 422 — под соответствующими полями по `details`.
5. После 201 — вернуться в паспорт, снекбар с `message` и действием «Отменить» (`DELETE events/{id}`), обновить паспорт.
6. Кнопка отправки в нижней липкой панели; цели нажатия ≥ 48 dp.

**Готово, когда:** под `vet` можно записать лечение и увидеть в паспорте плашку «молоко не сдавать до …»; под `zootech` — осеменение и УЗИ; отмена работает.

### Этап 5 — QR выписки, профиль, язык, полировка
1. QR выписки (bottom sheet из шапки паспорта): `GET animals/{id}/certificate`; если `public_token` есть — нарисовать QR (ZXing `QRCodeWriter` → `ImageBitmap`, чёрный на белом, с полями) для `${BuildConfig.WEB_BASE_URL}/verify/<token>` (так же формирует ссылку веб — `verifyUrl` в `QrBlock.tsx`), кнопки «Поделиться ссылкой» (`Intent.ACTION_SEND`) и «Отозвать»; иначе — «Выпустить» (`POST public-link`). Текст пояснения — как в `web/src/features/passport/QrBlock.tsx`.
2. Профиль: ФИО, роль по-русски, дата данных, переключатель «Русский / Қазақша» (`AppCompatDelegate.setApplicationLocales`), «Выйти». В debug — поле адреса API.
3. Казахский: все строки — в `strings.xml`, ни одной строки интерфейса в коде. `values-kk/strings.xml` заполнить по `web/src/i18n/kk.ts`; если фразы нет в словаре — перевести и отметить комментарием `<!-- TODO: проверить -->`. Сообщения от сервера остаются на русском — это нормально.
4. Прогнать все экраны на мелочи: длинные клички, отсутствующие поля (`null` → «—»), пустые списки.

### Этап 6 — передача на сборку
1. `android/README.md` для сборщика: Android Studio (Ladybug или новее), JDK 17 (встроенный), «Open» → папка `android/`, дождаться Gradle Sync, Run на устройстве/эмуляторе; APK — `Build → Build App Bundle(s)/APK(s) → Build APK(s)`, файл `app/build/outputs/apk/debug/app-debug.apk`. Что прислать при ошибке: полный текст из вкладки Build. Демо-входы — как в вебе.
2. `CLAUDE.md`: добавить короткий раздел «Android (`android/`)» — стек, где что лежит, правило «пути Retrofit без ведущего /».
3. `docs/decisions.md`: строки о решениях (cookie-сессия вместо Bearer, без тёмной темы, без офлайна, объём MVP).
4. `.gitignore`: `android/.gradle/`, `android/build/`, `android/app/build/`, `android/local.properties`, `android/.idea/`, `*.keystore`.

### Если останется время (по приоритету)
1. Сводка стада (`GET herd/summary`) — экран с группами и числами.
2. Ветмероприятие на группу (`POST vet-procedures/bulk`) и выбытие (`POST animals/{id}/disposal`).
3. Офлайн-очередь событий (без Room: JSON-файл + WorkManager) — только если этапы 0–6 собраны и проверены.
4. Сборка APK в GitHub Actions — **только с согласия пользователя**.

## 6. Чего не делать
- Импорт Excel, админка, аудит, страницы ML-моделей, печать — это веб.
- WebView-обёртка вместо нативных экранов.
- Выдуманные данные, демо-заглушки вместо API.
- Изменения в `api/` (например, Bearer-токен): cookie работает с OkHttp как есть.

## 7. Самопроверка в конце каждого этапа
- `grep` по `android/` на каждый новый класс/функцию: объявлен ровно один раз, все использования совпадают по имени и параметрам.
- Каждый `R.string.x`, `R.font.x`, `R.drawable.x` существует в `res/` (имена ресурсов — только `[a-z0-9_]`).
- Нет строк интерфейса в `.kt` (кроме форматов дат/чисел в `Format.kt`).
- Каждый `@Serializable` класс использует только сериализуемые типы; плагин сериализации подключён в `app/build.gradle.kts`.
- Все пути Retrofit — без ведущего `/`.
- Все `@Composable` с `remember`/`LaunchedEffect` — внутри composable-контекста; ViewModel не держат `Context` (кроме `AndroidViewModel` там, где нужно).
- Версии в `libs.versions.toml` не менялись относительно раздела 3.
- Коммит этапа: `feat(android): <этап>`.
