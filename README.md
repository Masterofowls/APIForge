<h1>
  <img src=".github/readme/cover.webp" width="100%" alt="APIForge. Send HTTP, GraphQL, WebSocket and gRPC requests and keep your collections on your own computer">
</h1>

<p align="center">
  <a href="https://masterofowls.github.io/APIForge/?os=windows&download"><img src=".github/readme/button-windows.svg" height="44" alt="Download for Windows"></a>
  <a href="https://masterofowls.github.io/APIForge/?os=linux&download"><img src=".github/readme/button-linux.svg" height="44" alt="Download for Linux"></a>
  <a href="https://masterofowls.github.io/APIForge/?os=macos"><img src=".github/readme/button-macos.svg" height="44" alt="Download for macOS"></a>
</p>

<p align="center">
  <a href="README.ru.md"><img src=".github/readme/button-russian.svg" height="44" alt="Читать на русском"></a>
</p>

<p align="center">
  <a href="https://masterofowls.github.io/APIForge/">Website</a> ·
  <a href="https://github.com/Masterofowls/APIForge/wiki">Wiki</a> ·
  <a href="https://github.com/Masterofowls/APIForge/releases">Releases</a> ·
  <a href="https://github.com/Masterofowls/APIForge/issues/new">Ask a question</a>
</p>

APIForge is a desktop API client for Windows and Linux. macOS builds are experimental and come with releases after 0.5.0. It needs no APIForge account and sends no telemetry.

![Sending a saved request, previewing it as Python code, comparing two answers and running the collection](.github/readme/demo.gif)

## Install from a terminal

The script takes the latest release, checks its SHA-256 and installs it.

Windows, for the current user:

```powershell
irm https://masterofowls.github.io/APIForge/install.ps1 | iex
```

macOS 11 or newer, Apple silicon and Intel (the app has no Apple certificate):

```sh
curl -fsSL https://masterofowls.github.io/APIForge/install.sh | sh
```

Linux x86_64 (`.deb` with apt, `.rpm` with dnf or zypper, otherwise AppImage in `~/.local/bin`; packages ask for `sudo`):

```sh
curl -fsSL https://masterofowls.github.io/APIForge/install.sh | sh
```

```sh
wget -qO- https://masterofowls.github.io/APIForge/install.sh | sh
```

## Features

- **Protocols:** HTTP, GraphQL (schema hints and subscriptions), WebSocket and gRPC (reflection or `.proto` files).
- **Sign-in and data:** environments with hidden secrets, values saved from a response, OAuth 2.0, cookies, scripts before and after a request.
- **Checks:** runs of a whole collection, once per row of a CSV or JSON file, also with the `apiforge` command in the built-in terminal.
- **Mistakes before sending:** the editors mark broken JSON, XML and GraphQL and unclosed variables.
- **Network:** proxy, own certificate authority, client certificates, a step by step check of the way to a server.
- **Moving in and syncing:** import from Postman, OpenAPI 3, Swagger 2 and cURL; sync between computers through a secret GitHub Gist.
- **Local tools:** a port scan of this computer and the local network, an offline mode that sends only to local addresses, one request to up to 100 addresses.
- **Assistant:** a short chat about the program and API testing, after a GitHub sign-in. It knows the user guide and works with your own key of OpenAI, Claude, DeepSeek or Groq.
- **Sharing results:** copy the address, the response or an error report for a chat; status codes are explained on hover and in the help.

## Requests

<picture>
  <source media="(prefers-color-scheme: light)" srcset=".github/readme/request-light.webp">
  <img src=".github/readme/request-dark.webp" width="100%" alt="A request with a path variable and the server's JSON answer">
</picture>

## Code for a request

<picture>
  <source media="(prefers-color-scheme: light)" srcset=".github/readme/preview-light.webp">
  <img src=".github/readme/preview-dark.webp" width="100%" alt="A request shown as Python code with the secret hidden">
</picture>

## Compare two answers

<picture>
  <source media="(prefers-color-scheme: light)" srcset=".github/readme/compare-light.webp">
  <img src=".github/readme/compare-dark.webp" width="100%" alt="Two answers side by side, the status of the order differs">
</picture>

## Collection runs

<picture>
  <source media="(prefers-color-scheme: light)" srcset=".github/readme/run-light.webp">
  <img src=".github/readme/run-dark.webp" width="100%" alt="The report of a run, all four requests passed">
</picture>

## Development

The shell is [Tauri 2](https://tauri.app) in `desktop/`, the interface is React in `frontend/`, the logic and the data are a FastAPI backend in `backend/`. The name, version, window and updates are set in `app.toml`. You need Node 24, Rust and [uv](https://docs.astral.sh/uv/).

```powershell
npm run setup  # once: dependencies of the shell, the interface and the backend
npm run dev    # the window with the interface and the backend from the sources
npm run build  # installers in desktop/target/release/bundle
```

The assistant takes the user's own key in the chat window. For ten free messages in development, put `GROQ_API_KEY` into `.env.local` (see `.env.example`) and encrypt it with `npx dotenvx encrypt -f .env.local --no-armor`; `npm run dev` decrypts it with the private key in `.env.keys`. Both files stay out of git, and installers carry no key.

```powershell
npm run check  # shell, interface and backend
npm run size   # sizes after a build
```

Logs are in the data folder of the program: `%APPDATA%\app.apiforge.desktop` on Windows, `~/.local/share/app.apiforge.desktop` on Linux, `~/Library/Application Support/app.apiforge.desktop` on macOS. The full manual is in Russian: [GUIDE.md](GUIDE.md).

### In a browser

`frontend/` also works as a web page for the same backend. It needs two terminals:

```powershell
# backend/
$env:APIFORGE_DEV="1"; $env:APIFORGE_PORT="8000"; $env:APIFORGE_DATA_DIR="./.data"; $env:APIFORGE_TOKEN="local-development-token"
uv run python -m app.server
```

```powershell
# frontend/
npm run dev
```

Then open `http://127.0.0.1:5173`.

## Author

[Shtarkman Daniil](https://github.com/Masterofowls)

## License

[MIT](LICENSE)
