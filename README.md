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

Файл можно перетащить в окно или открыть через Ctrl+O. После установки в Windows работает и «Открыть с помощью» для `.json` и `.yaml`, а резервная копия `.apiforge` открывается двойным щелчком.

### Работа в фоне

В Windows закрытое окно остаётся в трее, поэтому прогон не прерывается. Полностью выйти можно через меню значка, а отключить трей — в настройках. Ход прогона виден на значке в панели задач.

## Разработка

Окно в `native/` рисует [GPUI](https://gpui-kit.com) на Rust, логика и данные — в backend на FastAPI. Окно само запускает backend из `backend/.venv` и закрывает его вместе с собой.

```powershell
cd backend; uv sync
cd ../native
./dev.ps1 setup  # один раз: нужная версия Rust
./dev.ps1 run
```

Подробный журнал: `$env:RUST_LOG="app=debug"`. Чтобы не трогать свои данные, задайте другую папку в `APP_DATA_ROOT`.

При первом запуске программа копирует данные версии 0.2.0 и более ранних. Их файлы остаются на месте.

### В браузере

В `frontend/` лежит веб-интерфейс для того же backend. Нужны два терминала:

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
cd native; ./dev.ps1 check; ./dev.ps1 test; ./dev.ps1 contract
cd ../backend; uv run ruff check; uv run ruff format --check; uv run pytest --cov
cd ../frontend; npx tsc -b; npx oxlint; npx prettier --check src; npx vitest run --coverage
```
