import { fillProgress, revealRows, riseScreen, swapScreen } from './motion.js';
import { COMMANDS, detectOs, packagesFor } from './platform.js';

const RELEASE = 'https://api.github.com/repos/Masterofowls/APIForge/releases/latest';
const RELEASES_PAGE = 'https://github.com/Masterofowls/APIForge/releases/latest';
const SYSTEMS = { windows: 'Windows', linux: 'Linux', macos: 'macOS' };

const TEXT = {
  en: {
    other: 'Русский',
    releases: 'Open the latest release',
    primary: 'Download for {system}',
    loading: 'Asking GitHub for the newest version…',
    failed: 'GitHub did not send the list of files. Use the releases page.',
    version: 'Version {version}',
    download: 'Download',
    exe: 'Installer, recommended',
    msi: 'MSI package for administrators',
    appimage: 'AppImage, runs on most distributions',
    deb: 'Debian and Ubuntu',
    rpm: 'Fedora and openSUSE',
    dmg: 'Disk image',
    size: '{size} MB',
    started: 'The download has started. If nothing happened, press the button above.',
    helpWindows:
      'Windows may warn about an unknown publisher. Press “More info”, then “Run anyway”.',
    helpLinux: 'Make the AppImage executable before the first start: chmod +x APIForge_*.AppImage',
    altRequest: "A saved request and the server's JSON answer",
    altPreview: 'The same request as Python code with the secret hidden',
    altCompare: 'Two answers side by side, the status of the order differs',
    altRun: 'The report of a collection run, all four requests passed',
    ms: '{time} ms',
    macos: 'There is no macOS build yet.',
    choose: 'APIForge runs on desktop computers. Choose the system of the one you want.',
  },
  ru: {
    other: 'English',
    skip: 'К загрузке',
    navLabel: 'Проект',
    author: 'Автор',
    ask: 'Задать вопрос',
    title: 'Клиент API, который хранит коллекции на вашем компьютере',
    lead: 'Отправляйте запросы HTTP, GraphQL, WebSocket и gRPC, проверяйте ответы и прогоняйте коллекции целиком. Без учётной записи APIForge и без телеметрии.',
    releases: 'Открыть последний релиз',
    primary: 'Скачать для {system}',
    loading: 'Узнаём у GitHub свежую версию…',
    failed: 'GitHub не прислал список файлов. Откройте страницу релизов.',
    version: 'Версия {version}',
    download: 'Скачать',
    system: 'Операционная система',
    exe: 'Установщик, рекомендуется',
    msi: 'Пакет MSI для администраторов',
    appimage: 'AppImage, работает в большинстве дистрибутивов',
    deb: 'Debian и Ubuntu',
    rpm: 'Fedora и openSUSE',
    dmg: 'Образ диска',
    size: '{size} МБ',
    started: 'Загрузка началась. Если ничего не произошло, нажмите кнопку выше.',
    helpWindows:
      'Windows может предупредить о неизвестном издателе. Нажмите «Подробнее», затем «Выполнить в любом случае».',
    helpLinux: 'Перед первым запуском сделайте AppImage исполняемым: chmod +x APIForge_*.AppImage',
    terminal: 'Или установите одной командой в терминале:',
    altRequest: 'Сохранённый запрос и ответ сервера в JSON',
    altPreview: 'Тот же запрос в виде кода на Python со скрытым секретом',
    altCompare: 'Два ответа рядом, отличается статус заказа',
    altRun: 'Отчёт прогона коллекции, все четыре запроса успешны',
    tour: 'Программа',
    screenshot: 'Снимок экрана',
    request: 'Запрос',
    preview: 'Код',
    compare: 'Сравнение',
    run: 'Прогон',
    ms: '{time} мс',
    macos: 'Сборки для macOS пока нет.',
    choose: 'APIForge работает на компьютерах. Выберите систему того, на котором будете работать.',
    features: 'Что умеет',
    f1: 'Четыре протокола',
    f1text:
      'HTTP, GraphQL с подсказками по схеме и подписками, WebSocket и gRPC через reflection или ваши файлы .proto.',
    f2: 'Переменные и вход',
    f2text:
      'Окружения со скрытыми секретами, значения из ответа, OAuth 2.0, cookie и скрипты до и после запроса.',
    f3: 'Проверки и прогоны',
    f3text:
      'Прогон коллекции один раз или по строке файла CSV и JSON, из окна или командой apiforge.',
    f4: 'Ошибки до отправки',
    f4text:
      'Редакторы подчёркивают неверный JSON, XML и GraphQL и показывают незакрытые переменные.',
    f5: 'Ваша сеть',
    f5text:
      'Прокси, внутренние центры сертификации, клиентские сертификаты и пошаговая проверка пути до сервера.',
    f6: 'Переезд и синхронизация',
    f6text:
      'Импорт из Postman, OpenAPI, Swagger и cURL. Синхронизация компьютеров через секретный Gist на GitHub.',
    made: 'Автор:',
    issues: 'Вопросы и сообщения об ошибках',
  },
};

const query = new URLSearchParams(location.search);
const state = {
  language: query.get('lang') ?? (navigator.language.startsWith('ru') ? 'ru' : 'en'),
  os: query.get('os') ?? detectOs(navigator),
  release: null,
  answer: null,
  shot: 'request',
  autoDownload: query.has('download'),
  started: false,
};
if (!TEXT[state.language]) state.language = 'en';
if (!SYSTEMS[state.os]) state.os = null;

/** The English page is in the HTML itself; it is remembered to switch back to it. */
const english = new Map();

const t = (key, values = {}) =>
  (TEXT[state.language][key] ?? TEXT.en[key]).replace(/\{(\w+)\}/g, (_, name) => values[name]);

const byId = (id) => document.getElementById(id);

function translate(selector, read, write) {
  for (const node of document.querySelectorAll(selector)) {
    const key = read.key(node);
    const id = `${selector} ${key}`;
    if (!english.has(id)) english.set(id, write.get(node));
    write.set(node, TEXT[state.language][key] ?? english.get(id));
  }
}

function element(tag, properties, ...children) {
  const node = Object.assign(document.createElement(tag), properties);
  node.append(...children);
  return node;
}

function showFiles() {
  const assets = state.release?.assets ?? [];
  const files = packagesFor(state.os, assets);
  byId('files').replaceChildren(
    ...files.map((file) =>
      element(
        'li',
        {},
        element(
          'a',
          { href: file.browser_download_url },
          element('span', { className: 'name' }, file.name),
          element('span', { className: 'kind' }, t(file.kind)),
          element('span', { className: 'size' }, t('size', { size: (file.size / 1e6).toFixed(0) })),
        ),
      ),
    ),
  );
  byId('help').textContent =
    files.length && state.os !== 'macos' ? t(`help${SYSTEMS[state.os]}`) : '';
  let note = state.started ? t('started') : '';
  if (!state.os) note = t('choose');
  else if (state.os === 'macos' && !files.length) note = t('macos');
  byId('note').textContent = note;

  const commands = COMMANDS[state.os] ?? [];
  byId('terminal').hidden = commands.length === 0;
  byId('commands').textContent = commands.join('\n');

  const primary = byId('primary');
  primary.href = files[0]?.browser_download_url ?? RELEASES_PAGE;
  primary.textContent = files.length ? t('primary', { system: SYSTEMS[state.os] }) : t('releases');
}

function showStatus() {
  const { answer, release } = state;
  const status = byId('status');
  if (!answer) {
    status.textContent = t('loading');
    return;
  }
  const code = element('b', { className: answer.ok ? 'code' : 'code bad' }, answer.status);
  const facts = release
    ? [
        t('version', { version: release.tag_name.replace(/^v/, '') }),
        t('ms', { time: answer.time }),
      ]
    : [t('failed')];
  status.replaceChildren(code, ...facts.map((fact) => element('span', {}, fact)));
}

function showShot() {
  const name = `${state.shot}${state.language === 'ru' ? '-ru' : ''}`;
  const image = byId('shot');
  image.src = `img/${name}-dark.webp`;
  image.alt = t(`alt${state.shot[0].toUpperCase()}${state.shot.slice(1)}`);
  byId('shot-light').srcset = `img/${name}-light.webp`;
  for (const button of document.querySelectorAll('[data-shot]')) {
    button.ariaPressed = String(button.dataset.shot === state.shot);
  }
}

function render() {
  document.documentElement.lang = state.language;
  translate(
    '[data-t]',
    { key: (node) => node.dataset.t },
    { get: (node) => node.textContent, set: (node, value) => (node.textContent = value) },
  );
  translate(
    '[data-t-label]',
    { key: (node) => node.dataset.tLabel },
    { get: (node) => node.ariaLabel, set: (node, value) => (node.ariaLabel = value) },
  );
  showShot();

  const language = document.querySelector('.language');
  language.textContent = t('other');
  language.lang = state.language === 'ru' ? 'en' : 'ru';

  for (const button of document.querySelectorAll('[data-os]')) {
    button.ariaPressed = String(button.dataset.os === state.os);
  }
  showStatus();
  showFiles();
}

/** The list saved when the site was published, shown until GitHub answers. */
async function loadSavedRelease() {
  try {
    const response = await fetch('release.json');
    if (!response.ok) return;
    const saved = await response.json();
    if (state.release) return;
    state.release = saved;
    render();
    revealRows();
  } catch (error) {
    console.debug('[download] there is no saved release', error);
  }
}

async function loadRelease() {
  const started = performance.now();
  const progress = fillProgress();
  try {
    const response = await fetch(RELEASE, { headers: { Accept: 'application/vnd.github+json' } });
    const release = response.ok ? await response.json() : null;
    const isNew = release !== null && release.tag_name !== state.release?.tag_name;
    state.release = release ?? state.release;
    state.answer = {
      ok: response.ok,
      status: `${response.status} ${response.ok ? 'OK' : ''}`.trim(),
      time: Math.round(performance.now() - started),
    };
    render();
    if (isNew) revealRows();
  } catch (error) {
    console.warn('[download] the release is not available', error);
    state.answer = { ok: false, status: 'ERR', time: 0 };
    render();
  }
  progress.finish();
}

/** `?download` in the address starts the file for this system without another click. */
function startDownload() {
  const [file] = packagesFor(state.os, state.release?.assets ?? []);
  if (!state.autoDownload || !file) return;
  state.started = true;
  render();
  location.assign(file.browser_download_url);
}

document.querySelector('.language').addEventListener('click', () => {
  state.language = state.language === 'ru' ? 'en' : 'ru';
  render();
});
for (const button of document.querySelectorAll('[data-os]')) {
  button.addEventListener('click', () => {
    state.os = button.dataset.os;
    state.started = false;
    render();
    revealRows();
  });
}
for (const button of document.querySelectorAll('[data-shot]')) {
  button.addEventListener('click', () => {
    if (state.shot === button.dataset.shot) return;
    state.shot = button.dataset.shot;
    swapScreen(showShot);
  });
}

render();
riseScreen();
await Promise.all([loadSavedRelease(), loadRelease()]);
startDownload();
