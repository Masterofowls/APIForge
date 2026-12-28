import { fillProgress, revealRows, riseScreen, swapScreen } from './motion.js';
import { COMMANDS, detectOs, packagesFor } from './platform.js';
import { TEXT } from './text.js';

const RELEASE = 'https://api.github.com/repos/Masterofowls/APIForge/releases/latest';
const RELEASES_PAGE = 'https://github.com/Masterofowls/APIForge/releases/latest';
const SYSTEMS = { windows: 'Windows', linux: 'Linux', macos: 'macOS' };
// The folder of the site: the Russian page is one level below it.
const ROOT = new URL('.', import.meta.url);
const RUSSIAN_PAGE = document.documentElement.lang === 'ru';

const query = new URLSearchParams(location.search);
const state = {
  language: RUSSIAN_PAGE
    ? 'ru'
    : (query.get('lang') ?? (navigator.language.startsWith('ru') ? 'ru' : 'en')),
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
  byId('help').textContent = files.length ? t(`help${SYSTEMS[state.os]}`) : '';
  let note = state.started ? t('started') : '';
  if (!state.os) note = t('choose');
  else if (state.os === 'macos' && !files.length) note = t('macos');
  byId('note').textContent = note;

  // Until a release has files for macOS, its command would only report that.
  const commands = state.os === 'macos' && !files.length ? [] : (COMMANDS[state.os] ?? []);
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
  image.src = new URL(`img/${name}-dark.webp`, ROOT).href;
  image.alt = t(`alt${state.shot[0].toUpperCase()}${state.shot.slice(1)}`);
  byId('shot-light').srcset = new URL(`img/${name}-light.webp`, ROOT).href;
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
  const other = new URL(state.language === 'ru' ? '?lang=en' : 'ru/', ROOT);
  if (query.has('os')) other.searchParams.set('os', query.get('os'));
  language.href = other.href;
  language.hreflang = language.lang;

  for (const button of document.querySelectorAll('[data-os]')) {
    button.ariaPressed = String(button.dataset.os === state.os);
  }
  showStatus();
  showFiles();
}

/** The list saved when the site was published, shown until GitHub answers. */
async function loadSavedRelease() {
  try {
    const response = await fetch(new URL('release.json', ROOT));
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
