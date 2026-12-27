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

Все функции, клавиши и команды описаны в [руководстве](GUIDE.md).

- WebSocket, подписки GraphQL и gRPC (reflection или файлы `.proto`).
- OAuth 2.0, переменные из ответа, скрипты до и после запроса, папки и cookie.
- Прокси, клиентские сертификаты и проверка доступности сервера.
- Прогоны по файлам CSV и JSON, команда `apiforge` во встроенном терминале.
- Синхронизация между компьютерами через GitHub.
- Подсказки об ошибках в запросе ещё до отправки.

### Запросы

Параметры, переменные пути `/orders/:id`, заголовки, авторизация запроса или всей коллекции. Тело: JSON, GraphQL с загрузкой схемы, XML, YAML, форма и файлы. Переменные `{{base_url}}` берутся из окружения, секреты скрыты.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/request-dark.webp">
  <img src=".github/readme/request-light.webp" width="100%" alt="Запрос с переменной пути и ответ сервера в JSON">
</picture>

### Код и cURL

Команду cURL можно вставить прямо в поле адреса. 

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/preview-dark.webp">
  <img src=".github/readme/preview-light.webp" width="100%" alt="Предпросмотр запроса в виде кода на Python со скрытым секретом">
</picture>

### Сравнение ответов

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/compare-dark.webp">
  <img src=".github/readme/compare-light.webp" width="100%" alt="Сравнение двух ответов, отличается статус заказа">
</picture>

### Проверки и прогоны


<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/run-dark.webp">
  <img src=".github/readme/run-light.webp" width="100%" alt="Отчёт прогона коллекции, все четыре запроса успешны">
</picture>

### Импорт и резервные копии

Коллекции и окружения Postman, OpenAPI 3, Swagger 2.

## Разработка

Оболочка на [Tauri 2](https://tauri.app) в `desktop/`, интерфейс на React в `frontend/`, логика и данные в backend на FastAPI. Всё о программе (имя, версия, окно, обновления) задано в `app.toml`.

```powershell
npm run setup  # один раз: зависимости оболочки, интерфейса и backend
npm run dev    # окно с интерфейсом и backend из исходников
npm run build  # установщики в desktop/target/release/bundle
```

Нужны Node 24, Rust и [uv](https://docs.astral.sh/uv/). Журналы открываются из папки данных программы, `%APPDATA%\app.apiforge.desktop`.

При первом запуске программа забирает данные версии 0.3.0. Их файлы остаются на месте, а прежняя база версии 0.2.0 сохраняется рядом как `apiforge-before-0.4.db`.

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
npm run check  # оболочка, интерфейс и backend
npm run size   # размеры после сборки
```
