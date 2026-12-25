# APIForge

Приложение для отправки и проверки HTTP-запросов: коллекции, окружения с секретами, проверки ответа без кода, прогоны коллекций с отчётом, история и сравнение ответов, GraphQL, импорт из cURL, OpenAPI и Postman, резервные копии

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
