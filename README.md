<h1>
  <img src=".github/readme/cover.webp" width="100%" alt="APIForge. Отправляйте HTTP-запросы, проверяйте ответы и храните коллекции у себя на компьютере">
</h1>

<p align="center">
  <a href="https://github.com/Masterofowls/APIForge/releases/latest"><b>Скачать для Windows</b></a>
  &nbsp;&nbsp; <a href="#что-умеет">Что умеет</a>
  &nbsp;&nbsp; <a href="#разработка">Разработка</a>
</p>

![Импорт OpenAPI по ссылке, отправка запроса, сравнение двух ответов и запрос GraphQL с подсказками](.github/readme/demo.gif)

## Установка

В [последнем релизе](https://github.com/Masterofowls/APIForge/releases/latest) два файла для Windows x64:

- `APIForge_0.1.0_x64-setup.exe` ставит программу для текущего пользователя, права администратора не нужны.
- `APIForge_0.1.0_x64-portable.zip` работает без установки: распакуйте архив целиком и запустите `apiforge.exe`.

Файлы не подписаны, поэтому Windows может показать предупреждение SmartScreen. Для окна нужен WebView2, в Windows 11 он уже есть. Данные обеих версий лежат в `%APPDATA%\app.apiforge.desktop`.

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

Коллекции и окружения Postman, OpenAPI 3, Swagger 2. Все проекты сохраняются в один архив ZIP. Интерфейс на русском и английском, темы светлая и тёмная.

## Устройство

| Папка    | Что внутри                                                                  |
| ------------- | ------------------------------------------------------------------------------------ |
| `backend/`  | Python: FastAPI, HTTPX, SQLAlchemy, SQLite. Вся логика приложения |
| `frontend/` | React, TypeScript, MUI, Redux Toolkit                                                |
| `desktop/`  | Tauri 2: окно, запуск и остановка backend, установщик  |

Tauri запускает backend на свободном порту `127.0.0.1` и передаёт интерфейсу адрес и одноразовый токен. Backend от Tauri не зависит.

## Требования

Python 3.14, [uv](https://docs.astral.sh/uv/), Node.js 24, Rust 1.99 и Visual Studio Build Tools (C++).

```powershell
cd backend; uv sync
cd ../frontend; npm ci
cd ../desktop; npm ci
```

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

Обычные тесты в сеть не ходят. Настоящие запросы к postman-echo.com и httpbin.org проверяет отдельная команда; если сервис недоступен, его тест пропускается:

```powershell
cd backend; uv run pytest -m network
```

Те же запросы запускаются в приложении: «Прогоны» → «Запустить тестовые запросы». Кнопка добавит в проект коллекцию и окружение Sample requests и откроет отчёт. Если Postman Echo не отвечает, запросы пойдут в httpbin.

## Резервная копия

«Настройки» → «Резервная копия» сохраняет коллекции, окружения и файлы для отправки в архив ZIP. Секреты попадают туда только по отдельной галочке и без шифрования. Восстановление добавляет проекты и не заменяет существующие.

## Установщик для Windows

```powershell
cd desktop
npm run build:backend
npm run build
```
