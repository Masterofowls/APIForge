<h1>
  <img src=".github/readme/cover-ru.webp" width="100%" alt="APIForge. Отправляйте запросы HTTP, GraphQL, WebSocket и gRPC и храните коллекции у себя на компьютере">
</h1>

<p align="center">
  <a href="https://masterofowls.github.io/APIForge/?os=windows&lang=ru&download"><img src=".github/readme/button-windows-ru.svg" height="44" alt="Скачать для Windows"></a>
  <a href="https://masterofowls.github.io/APIForge/?os=linux&lang=ru&download"><img src=".github/readme/button-linux-ru.svg" height="44" alt="Скачать для Linux"></a>
  <a href="https://masterofowls.github.io/APIForge/?os=macos&lang=ru"><img src=".github/readme/button-macos-ru.svg" height="44" alt="Скачать для macOS"></a>
</p>

<p align="center">
  <a href="README.md"><img src=".github/readme/button-english.svg" height="44" alt="Read in English"></a>
</p>

<p align="center">
  <a href="https://masterofowls.github.io/APIForge/">Сайт</a> ·
  <a href="https://github.com/Masterofowls/APIForge/wiki">Wiki</a> ·
  <a href="https://github.com/Masterofowls/APIForge/releases">Релизы</a> ·
  <a href="https://github.com/Masterofowls/APIForge/issues/new">Задать вопрос</a>
</p>

APIForge — клиент API для Windows и Linux. Сборки для macOS экспериментальные и идут в выпусках начиная с 0.6.0. Учётная запись APIForge не нужна, телеметрии нет.

![Отправка сохранённого запроса, код на Python, сравнение двух ответов и прогон коллекции](.github/readme/demo-ru.gif)

## Установка из терминала

Скрипт берёт последний релиз, сверяет SHA-256 и устанавливает программу.

Windows, для текущего пользователя:

```powershell
irm https://masterofowls.github.io/APIForge/install.ps1 | iex
```

macOS 11 и новее, Apple silicon и Intel (у программы нет сертификата Apple):

```sh
curl -fsSL https://masterofowls.github.io/APIForge/install.sh | sh
```

Linux x86_64 (`.deb` там, где есть apt, `.rpm` с dnf или zypper, иначе AppImage в `~/.local/bin`; пакеты запросят `sudo`):

```sh
curl -fsSL https://masterofowls.github.io/APIForge/install.sh | sh
```

```sh
wget -qO- https://masterofowls.github.io/APIForge/install.sh | sh
```

## Что умеет

- **Протоколы:** HTTP, GraphQL (подсказки по схеме и подписки), WebSocket и gRPC (reflection или файлы `.proto`).
- **Вход и данные:** окружения со скрытыми секретами, значения из ответа, OAuth 2.0, cookie, скрипты до и после запроса.
- **Проверки:** прогон всей коллекции, по строке файла CSV или JSON, в том числе командой `apiforge` во встроенном терминале.
- **Ошибки до отправки:** редакторы отмечают неверный JSON, XML и GraphQL и незакрытые переменные.
- **Сеть:** прокси, свой корневой сертификат, клиентские сертификаты, пошаговая проверка пути до сервера.
- **Переезд и синхронизация:** импорт из Postman, OpenAPI 3, Swagger 2 и cURL; синхронизация компьютеров через секретный Gist на GitHub.
- **Локальные инструменты:** сканирование портов этого компьютера и локальной сети, офлайн-режим только с локальными адресами, один запрос сразу на несколько адресов (до 100).
- **Помощник:** короткий чат о программе и тестировании API после входа через GitHub. Он знает руководство пользователя и работает с вашим ключом OpenAI, Claude, DeepSeek или Groq.
- **Передача результатов:** копирование адреса, ответа или отчёта об ошибках для чата; коды ответов объясняются при наведении и в справке.

## Запросы

<picture>
  <source media="(prefers-color-scheme: light)" srcset=".github/readme/request-ru-light.webp">
  <img src=".github/readme/request-ru-dark.webp" width="100%" alt="Запрос с переменной пути и ответ сервера в JSON">
</picture>

## Код запроса

<picture>
  <source media="(prefers-color-scheme: light)" srcset=".github/readme/preview-ru-light.webp">
  <img src=".github/readme/preview-ru-dark.webp" width="100%" alt="Запрос в виде кода на Python со скрытым секретом">
</picture>

## Сравнение ответов

<picture>
  <source media="(prefers-color-scheme: light)" srcset=".github/readme/compare-ru-light.webp">
  <img src=".github/readme/compare-ru-dark.webp" width="100%" alt="Два ответа рядом, отличается статус заказа">
</picture>

## Прогоны коллекций

<picture>
  <source media="(prefers-color-scheme: light)" srcset=".github/readme/run-ru-light.webp">
  <img src=".github/readme/run-ru-dark.webp" width="100%" alt="Отчёт прогона, все четыре запроса успешны">
</picture>

## Разработка

Оболочка на [Tauri 2](https://tauri.app) в `desktop/`, интерфейс на React в `frontend/`, логика и данные в backend на FastAPI в `backend/`. Имя, версия, окно и обновления заданы в `app.toml`. Нужны Node 24, Rust и [uv](https://docs.astral.sh/uv/).

```powershell
npm run setup  # один раз: зависимости оболочки, интерфейса и backend
npm run dev    # окно с интерфейсом и backend из исходников
npm run build  # установщики в desktop/target/release/bundle
```

Свой ключ для помощника вводят в окне чата. Чтобы при разработке было десять бесплатных сообщений, запишите `GROQ_API_KEY` в `.env.local` (пример в `.env.example`) и зашифруйте файл: `npx dotenvx encrypt -f .env.local --no-armor`. `npm run dev` расшифрует его приватным ключом из `.env.keys`. Оба файла не попадают в git, в установщиках ключа нет.

```powershell
npm run check  # оболочка, интерфейс и backend
npm run size   # размеры после сборки
```

Журналы лежат в папке данных программы: `%APPDATA%\app.apiforge.desktop` в Windows, `~/.local/share/app.apiforge.desktop` в Linux, `~/Library/Application Support/app.apiforge.desktop` в macOS. Все функции описаны в [руководстве](GUIDE.md).

### В браузере

`frontend/` работает и как веб-страница для того же backend. Нужны два терминала:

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

## Автор

[Shtarkman Daniil](https://github.com/Masterofowls)

## Лицензия

[MIT](LICENSE)
