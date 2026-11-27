# GitHub Actions и Docker-образ

Workflow `.github/workflows/ci.yml` проверяет web, API и Python-пакет на pull request в `main`. После успешных проверок он собирает контейнер. При push в `main` или push тега `v*` workflow также публикует образ в GitHub Container Registry (GHCR).

## Включить Actions и опубликовать образ

1. Закоммитьте и отправьте файлы Compose, Dockerfile, `.dockerignore` и `.github/workflows/ci.yml` в GitHub.
2. В репозитории откройте **Actions** и разрешите выполнение workflow, если GitHub покажет такую кнопку.
3. Убедитесь, что в настройках репозитория **Settings → Actions → General → Workflow permissions** разрешено выполнение workflow с правами, указанными в самом файле. Публикация использует автоматически созданный `GITHUB_TOKEN`; отдельные секреты для GHCR не нужны.
4. После успешного push в `main` откройте страницу **Packages** владельца/организации GitHub. Появится образ `ghcr.io/<владелец>/<репозиторий>` с тегами `main` и `sha-<короткий-хеш>`. Для выпуска версии отправьте Git-тег, например `v1.0.0`.
5. Если сервер должен скачивать образ без входа в GHCR, в настройках пакета установите видимость **Public**. Для закрытого пакета настройте на сервере вход в GHCR с токеном, имеющим только `read:packages`.

На pull request выполняется сборка Docker-образа без публикации. Публикация происходит только для push-событий из доверенных веток/тегов.

## Первый запуск локально

Из корня репозитория в PowerShell:

```powershell
Copy-Item .env.example .env
```

Отредактируйте `.env`: замените `POSTGRES_PASSWORD` длинным паролем из URL-безопасных символов и `JWT_SECRET` случайной строкой не короче 32 символов. Затем выполните:

```powershell
docker compose config --quiet
docker compose up --build -d
docker compose ps
```

Откройте `http://localhost:8080`. API применяет миграции при запуске. В `.env` можно оставить `BOVIID_IMAGE=boviid:local`: локальная команда соберёт образ из этого checkout.

Остановка без удаления данных:

```powershell
docker compose down
```

`docker compose down -v` удалит том PostgreSQL и все данные в нём.

## Запуск образа на сервере

Серверу нужны Docker Compose plugin, доступ к репозиторию с Compose-файлом и заполненный `.env`. Оставьте приложение привязанным к `127.0.0.1`; настройте имеющийся на сервере HTTPS reverse proxy на `http://127.0.0.1:8080`. Не публикуйте PostgreSQL портом наружу.

В `.env` на сервере задайте образ из Packages, например:

```dotenv
BOVIID_IMAGE=ghcr.io/<владелец>/<репозиторий>:main
BIND_ADDRESS=127.0.0.1
APP_PORT=8080
COOKIE_SECURE=true
```

Замените `<владелец>/<репозиторий>` на фактический путь к GitHub package. После успешного Actions workflow скачайте новый `main` образ и перезапустите приложение:

```sh
docker compose pull api
docker compose up -d --no-build
docker compose ps
docker compose logs --tail=100 api
```

Для возврата к предыдущей версии укажите в `.env` её тег `sha-...`, затем повторите `pull` и `up`. Переменные `POSTGRES_PASSWORD` и `JWT_SECRET` при этом не меняйте: смена `JWT_SECRET` делает выпущенные публичные ссылки нечитаемыми.

У workflow нет автоматического SSH-deploy job: для него нужны адрес сервера, SSH-пользователь и согласованное управление ключом. GHCR-публикация уже работает независимо от этих данных.
