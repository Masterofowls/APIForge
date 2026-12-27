import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMMANDS, detectOs, packagesFor } from '../site/platform.js';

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
