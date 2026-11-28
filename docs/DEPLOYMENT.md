# GitHub Actions и запуск через Docker Compose

Workflow `.github/workflows/ci.yml` проверяет web, API и Python-пакет на pull request в `main`, затем собирает образы web и API. Push в `main` или тег `v*` публикует их в GitHub Container Registry (GHCR) с тегами `main`/релиза и `sha-...`.

## Порты и соединение компонентов

- Web: `127.0.0.1:3000` на хосте → порт `8080` в контейнере.
- API: `127.0.0.1:8080` на хосте → порт `8080` в контейнере.
- PostgreSQL: порт не опубликован, доступен только внутри Compose-сети.
- Web-контейнер раздаёт статический фронтенд. Браузер обращается к API напрямую по `REACT_APP_API_URL` из серверного `.env`; приложение добавляет к этому адресу `/v1`.

Хостовая маршрутизация должна направлять сайт на `http://127.0.0.1:3000`, а запросы к публичному URL API — на API-сервис. Web-контейнер не проксирует API: браузер вызывает `REACT_APP_API_URL` напрямую. Настройка маршрутизации хоста в проект не входит.

Если `REACT_APP_API_URL=https://foodtrack.beast-inside.kz/bovi/api`, приложение вызывает `https://foodtrack.beast-inside.kz/bovi/api/v1/...`. Этот адрес должен вести к Go API, который обслуживает `/api/v1/...`.

Оба опубликованных порта по умолчанию привязаны к localhost, чтобы доступ к ним шёл через хостовый reverse proxy. Для локальной проверки `docker compose up --build -d` откройте `http://localhost:3000`; прямой health endpoint API — `http://localhost:8080/api/v1/health`.

## Включить публикацию образов

1. Отправьте Compose, два Dockerfile, `.dockerignore` и `.github/workflows/ci.yml` в GitHub.
2. В репозитории откройте **Actions** и разрешите workflow, если GitHub покажет кнопку активации.
3. Проверьте **Settings → Actions → General → Workflow permissions**. Публикация использует `GITHUB_TOKEN` с `packages: write`; отдельный токен для push образов не нужен.
4. После успешного push в `main` в Packages появятся `ghcr.io/<владелец>/<репозиторий>-api` и `ghcr.io/<владелец>/<репозиторий>-web`.
5. Для приватных образов добавьте на сервер GHCR токен с `read:packages` либо сделайте пакеты публичными в их настройках.

Pull request только проверяет и собирает образы, но не публикует их. Публикация и автозапуск на сервере выполняются для push в `main`.

## Подготовить хост для Actions deploy

Сначала один раз создайте каталог для Compose и `.env` на хосте. GitHub Actions будет копировать туда `docker-compose.yml`, скачивать опубликованные образы и выполнять `docker compose up`; существующий `.env` и том PostgreSQL останутся на месте. Задайте `.env` минимум такие значения, а секреты замените собственными:

```dotenv
POSTGRES_DB=boviid
POSTGRES_USER=boviid
POSTGRES_PASSWORD=<url-safe-long-password>
JWT_SECRET=<random-string-at-least-32-characters>
BIND_ADDRESS=127.0.0.1
WEB_PORT=3000
API_PORT=8080
REACT_APP_API_URL=https://foodtrack.beast-inside.kz/bovi/api
COOKIE_SECURE=true
```

Каталог должен быть доступен пользователю SSH, который имеет право запускать `docker compose`. Установите его абсолютный путь в `DEPLOY_PATH`.

В **Settings → Secrets and variables → Actions** задайте repository variable:

```text
DEPLOY_ENABLED=true
```

Добавьте repository secrets:

| Имя | Значение |
|---|---|
| `DEPLOY_HOST` | IP-адрес или hostname хоста |
| `DEPLOY_USER` | SSH-пользователь с доступом к Docker |
| `DEPLOY_PORT` | SSH-порт; необязателен, по умолчанию `22` |
| `DEPLOY_SSH_KEY` | Приватный SSH-ключ для Actions runner |
| `DEPLOY_KNOWN_HOSTS` | Проверенный host key в формате `known_hosts` |
| `DEPLOY_PATH` | Абсолютный путь к каталогу с `.env` |

Для приватных GHCR packages добавьте ещё `GHCR_USERNAME` и `GHCR_READ_TOKEN` (только `read:packages`). Если пакеты публичные, эти два секрета не нужны. Workflow не запускает команды настройки Nginx и не меняет его конфигурацию.

После включения `DEPLOY_ENABLED` каждый успешный push в `main` опубликует оба образа, подключится по SSH и перезапустит Compose на хосте. Deploy ожидает прохождения healthcheck API и web. Проверить результат можно в **Actions → последний workflow run → Deploy**.

## Ручной запуск локально

В PowerShell из корня репозитория:

```powershell
Copy-Item .env.example .env
```

В `.env` замените `POSTGRES_PASSWORD` длинным паролем из URL-безопасных символов, а `JWT_SECRET` — случайной строкой не короче 32 символов. Затем:

```powershell
docker compose config --quiet
docker compose up --build -d
docker compose ps
```

Для остановки без удаления данных выполните `docker compose down`. Команда `docker compose down -v` удалит именованный том PostgreSQL.

Для ручного отката укажите прежние теги `sha-...` в переменных `BOVIID_API_IMAGE` и `BOVIID_WEB_IMAGE` при запуске `docker compose pull api web` и `docker compose up -d --no-build`. Не меняйте `POSTGRES_PASSWORD` и `JWT_SECRET`: смена последнего делает уже выпущенные публичные ссылки нечитаемыми.

## Демо-данные из Excel заказчика

Excel и производные файлы в git не попадают, поэтому база на сервере после деплоя пустая. Загрузка — один раз (и повторно с `--replace` после обновления Excel):

```powershell
# локально: Excel в data/
cd web; npm run fixtures            # → web/mock/.data/db.json
scp web/mock/.data/db.json <user>@<host>:<DEPLOY_PATH>/db.json
```

На хосте в `DEPLOY_PATH` (образ API должен содержать новую команду `load-fixtures`, т. е. после деплоя этого коммита):

```sh
docker compose run --rm --no-deps --entrypoint boviid-cli -v "$PWD/db.json:/seed/db.json:ro" api load-fixtures /seed/db.json
docker compose run --rm --no-deps --entrypoint boviid-cli api seed-users --demo   # если демо-входов ещё нет; нужен DEMO_PASSWORD в .env
docker compose restart api                                            # дата «на сегодня» берётся из данных при старте
rm db.json
```

Для входов на странице `/login` в `.env` должны быть `DEMO_MODE=true` и `DEMO_PASSWORD` (не короче 12 символов).
