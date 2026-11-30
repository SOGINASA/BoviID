# BoviID для Android

Нативное приложение на Kotlin и Jetpack Compose. Работает с тем же Go API, что веб и iOS, и использует его cookie-сессию (`boviid_sid`). Android 8.0 и новее (minSdk 26).

## Установить готовое

[`BoviID-android.apk`](https://github.com/SOGINASA/BoviID/releases/latest) из релиза на GitHub: открыть файл на телефоне и разрешить установку из этого источника. Приложение сразу подключается к рабочему серверу `https://foodtrack.beast-inside.kz/bovi/api/v1/`; вход — «Демо-доступ» на экране входа.

## Что умеет

- Вход, восстановление сессии и выход; демо-учётки приходят с сервера (`GET auth/demo-accounts`), пароль в приложении не хранится.
- «Сегодня», список животных с поиском и фильтрами, паспорт и его вкладки.
- Сканирование бирки и QR (CameraX + ML Kit) и ручной ввод кода.
- Записи: лечение, осеменение, УЗИ, отёл, перевод и выбытие (руководитель); отмена недавней записи. В формах нет значений по умолчанию — «Сохранить» включается после явного выбора.
- Голосовой черновик в лечении, УЗИ и переводе: речь распознаёт системный сервис Android, поля извлекают те же правила, что в вебе (`voice/VoiceDraft.kt`); перенос в форму — только после проверки человеком.
- QR-ссылка на публичную выписку, профиль, русский и казахский язык.

Работа без сети пока только в iOS-приложении; для Android это следующий шаг. Данные животных не подменяются локальными примерами — нужен доступ к API.

## Сборка

**Android Studio** (Ladybug или новее, встроенный JDK 17, Android SDK 35):

1. **Open** → папка `android/`, дождаться Gradle Sync.
2. Запустить конфигурацию `app` на устройстве или эмуляторе.
3. APK: **Build → Build App Bundle(s) / APK(s) → Build APK(s)** → `app/build/outputs/apk/debug/app-debug.apk`.

**Командная строка.** В репозитории есть только `gradle/wrapper/gradle-wrapper.properties` (Gradle 8.11.1), без `gradlew` и `gradle-wrapper.jar`. Создайте wrapper (`gradle wrapper --gradle-version 8.11.1`) или вызовите установленный Gradle 8.11.1 напрямую, с JDK из Android Studio:

```sh
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
cd android && gradle assembleDebug
```

## Адрес сервера

Рабочий адрес задан в `app/build.gradle.kts` (`API_BASE_URL`). Для локального Go API из эмулятора используйте `http://10.0.2.2:8080/api/v1/` — в debug-настройке адреса в профиле. Маршруты Retrofit пишутся без начального `/`, чтобы сохранялся префикс `/bovi/api/v1/`.

Строки интерфейса — `res/values` (русский) и `res/values-kk` (казахский).
