import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { russianPage } from './site-pages.mjs';
import { TEXT } from '../site/text.js';
import { COMMANDS, detectOs, packagesFor } from '../site/platform.js';

const html = readFileSync('site/index.html', 'utf8');

describe('the Russian page', () => {
  const page = new DOMParser().parseFromString(russianPage(html), 'text/html');

  it('has a Russian text for every marked element', () => {
    const source = new DOMParser().parseFromString(html, 'text/html');
    for (const node of source.querySelectorAll('[data-t], [data-t-label]')) {
      const key = node.dataset.t ?? node.dataset.tLabel;
      expect(TEXT.ru, key).toHaveProperty(key);
    }
  });

  it('is Russian and names its own address', () => {
    expect(page.documentElement.lang).toBe('ru');
    expect(page.title).toBe(TEXT.ru.pageTitle);
    expect(page.querySelector('h1').textContent).toBe(TEXT.ru.title);
    expect(page.querySelector('link[rel="canonical"]').getAttribute('href')).toBe(
      'https://masterofowls.github.io/APIForge/ru/',
    );
  });

  it('finds the files of the site one folder up', () => {
    expect(page.querySelector('link[rel="stylesheet"]').getAttribute('href')).toBe('../styles.css');
    expect(page.querySelector('script[type="module"]').getAttribute('src')).toBe('../app.js');
    expect(page.querySelector('.skip').getAttribute('href')).toBe('#download');
    expect(page.querySelector('.language').getAttribute('href')).toBe('../?lang=en');
  });
});

describe('the system of a visitor', () => {
  it.each([
    [{ platform: 'Win32' }, 'windows'],
    [{ platform: 'Linux x86_64' }, 'linux'],
    [{ platform: 'MacIntel' }, 'macos'],
    [{ platform: 'MacIntel', maxTouchPoints: 5 }, null],
    [{ userAgent: 'Mozilla/5.0 (Linux; Android 15)' }, null],
    [{ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }, null],
    [{}, null],
  ])('%o is %s', (browser, os) => expect(detectOs(browser)).toBe(os));
});

describe('the install commands', () => {
  it('name scripts that the site publishes', () => {
    for (const command of Object.values(COMMANDS).flat()) {
      const script = command.match(/APIForge\/(install\.(?:sh|ps1))/)[1];
      expect(existsSync(`site/${script}`), command).toBe(true);
    }
  });
});

describe('the files of a release', () => {
  const assets = [
    'APIForge-0.5.0-1.x86_64.rpm',
    'APIForge_0.5.0_amd64.AppImage',
    'APIForge_0.5.0_x64-setup.exe',
    'APIForge_0.5.0_x64_en-US.msi',
    'latest.json',
  ].map((name, id) => ({ id, name }));

  it('come in the order of preference, without missing ones', () => {
    expect(packagesFor('windows', assets).map((item) => item.kind)).toEqual(['exe', 'msi']);
    expect(packagesFor('linux', assets).map((item) => item.kind)).toEqual(['appimage', 'rpm']);
  });

  it('are none for a system without packages', () => {
    expect(packagesFor('macos', assets)).toEqual([]);
    expect(packagesFor(null, assets)).toEqual([]);
  });
});
