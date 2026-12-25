<h1>
  <img src=".github/readme/cover.webp" width="100%" alt="APIForge. Отправляйте HTTP-запросы, проверяйте ответы и храните коллекции у себя на компьютере">
</h1>

<p align="center">
  <a href="https://github.com/Masterofowls/APIForge/releases/latest"><b>Скачать для Windows</b></a>
     <a href="#что-умеет">Что умеет</a>
     <a href="#разработка">Разработка</a>
</p>

![Импорт OpenAPI по ссылке, отправка запроса, сравнение двух ответов и запрос GraphQL с подсказками](.github/readme/demo.gif)

## Что умеет

### Запросы

Параметры, переменные пути `/orders/:id`, заголовки, авторизация запроса или всей коллекции. Тело: JSON, GraphQL с загрузкой схемы, XML, YAML, форма и файлы. Переменные `{{base_url}}` берутся из окружения, секреты скрыты.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/request-dark.webp">
  <img src=".github/readme/request-light.webp" width="100%" alt="Запрос с переменной пути и ответ сервера в JSON">
</picture>

### Код и cURL

Команду cURL можно вставить прямо в поле адреса. Обратно запрос превращается в cURL, PowerShell, Python или JavaScript.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/preview-dark.webp">
  <img src=".github/readme/preview-light.webp" width="100%" alt="Предпросмотр запроса в виде кода на Python со скрытым секретом">
</picture>

### Сравнение ответов

Два ответа из истории рядом: статус, время, заголовки и построчная разница тела.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/compare-dark.webp">
  <img src=".github/readme/compare-light.webp" width="100%" alt="Сравнение двух ответов, отличается статус заказа">
</picture>

### Проверки и прогоны

Проверки статуса, времени, заголовков и полей JSON настраиваются без кода. Прогон отправляет всю коллекцию по порядку и сохраняет отчёт.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/run-dark.webp">
  <img src=".github/readme/run-light.webp" width="100%" alt="Отчёт прогона коллекции, все четыре запроса успешны">
</picture>

### Импорт и резервные копии

Коллекции и окружения Postman, OpenAPI 3, Swagger 2.

## Разработка

Приложение в окне: `npm run dev` в `desktop/`. Команда сама запускает Vite и backend из `backend/.venv`.

В браузере нужны два терминала:

```powershell
# backend/
$env:APIFORGE_DEV="1"; $env:APIFORGE_PORT="8000"; $env:APIFORGE_DATA_DIR="./.data"; $env:APIFORGE_TOKEN="local-development-token"
uv run python -m app.server
```

```powershell
# frontend/
npm run dev
```

Затем откройте `http://127.0.0.1:5173`.

## Проверки

```powershell
cd backend; uv run ruff check; uv run ruff format --check; uv run pytest --cov
cd ../frontend; npx tsc -b; npx oxlint; npx prettier --check src; npx vitest run --coverage
cd ../desktop/src-tauri; cargo fmt --check; cargo clippy -- -D warnings; cargo test
```

## Установщик для Windows

```powershell
cd desktop
npm run build:backend
npm run build
```

## Сборка для Linux

[Workflow Linux](.github/workflows/linux.yml) собирает AppImage и `.deb` для x64, устанавливает их на Ubuntu 22.04 и 24.04 и проверяет запуск. Готовые файлы лежат в артефакте `linux-packages`.

Для сборки на своём компьютере нужен Linux с [пакетами для Tauri](https://v2.tauri.app/start/prerequisites/#linux):

```bash
cd desktop
npm run build:backend
NO_STRIP=true npm run build
```

## Обновления и выпуск релиза

В приложении: «Настройки» → «Проверить обновления». Установщик Windows, AppImage и `.deb` обновляются сами, для ZIP-версии открывается страница релиза. Обновление ставится, только если его подпись совпадает с ключом `plugins.updater.pubkey` в `tauri.conf.json`.

Один раз создайте ключ подписи и сохраните его копию: без него установленные программы не примут новые версии.

```powershell
cd desktop
npx tauri signer generate -w "$HOME\.tauri\apiforge.key"
```

Содержимое `apiforge.key.pub` впишите в `pubkey`, а закрытый ключ и пароль — в секреты GitHub `TAURI_SIGNING_PRIVATE_KEY` и `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

Для нового релиза поменяйте `version` в `desktop/package.json` и отправьте `main`. Когда [Linux](.github/workflows/linux.yml) и [Windows](.github/workflows/windows.yml) пройдут, отправьте тег `v<версия>`: сборка релиза возьмёт кэш, сохранённый в `main`. [Workflow Release](.github/workflows/release.yml) проверит ключ подписи, соберёт файлы и создаст черновик. Пользователи увидят обновление после его публикации.
