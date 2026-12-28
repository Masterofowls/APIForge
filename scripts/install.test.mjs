// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { copyFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const CONTENT = 'package';
const SUM = createHash('sha256').update(CONTENT).digest('hex');
const NAMES = [
  'APIForge-0.5.0-1.x86_64.rpm',
  'APIForge_0.5.0_amd64.AppImage',
  'APIForge_0.5.0_amd64.deb',
  'APIForge_0.5.0_x64-setup.exe',
  'APIForge_0.5.0_aarch64.dmg',
  'APIForge_0.5.0_x64.dmg',
];
const release = (digest) => ({
  tag_name: 'v0.5.0',
  name: 'APIForge 0.5.0',
  assets: NAMES.map((name) => ({
    name,
    uploader: { login: 'github-actions[bot]' },
    digest,
    browser_download_url: `https://example.test/download/${name}`,
  })),
});

let work;
beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'apiforge-install-'));
  writeFileSync(join(work, 'package'), CONTENT);
});
afterEach(() => rmSync(work, { recursive: true, force: true }));

const hasShell = spawnSync('sh', ['-c', 'exit 0']).status === 0;

describe.skipIf(!hasShell)('install.sh', () => {
  // The programs the script calls, replaced by ones that only take notes.
  const STUBS = {
    uname: 'if [ "$1" = -s ]; then echo "${SYSTEM:-Linux}"; else echo "${MACHINE:-x86_64}"; fi',
    hdiutil: `echo "hdiutil $1" >>"$LOG"
[ "$1" = attach ] || exit 0
while [ $# -gt 1 ]; do [ "$1" = -mountpoint ] && mount=$2; shift; done
mkdir -p "$mount/APIForge.app" && cp package "$mount/APIForge.app/program"`,
    id: 'echo 1000',
    sudo: '"$@"',
    'apt-get': 'echo "apt-get $*" >>"$LOG"',
    dnf: 'echo "dnf $*" >>"$LOG"',
    curl: `while [ $# -gt 1 ]; do [ "$1" = -o ] && out=$2; shift; done
case $1 in *api.github.com*) cp release.json "$out" ;; *) cp package "$out" ;; esac`,
  };

  function run({ digest = `sha256:${SUM}`, pretty = true, env = {} } = {}) {
    mkdirSync(join(work, 'bin'));
    for (const [name, body] of Object.entries(STUBS)) {
      writeFileSync(join(work, 'bin', name), `#!/bin/sh\n${body}\n`);
      chmodSync(join(work, 'bin', name), 0o755);
    }
    writeFileSync(
      join(work, 'release.json'),
      JSON.stringify(release(digest), null, pretty ? 2 : 0),
    );
    copyFileSync(resolve('site/install.sh'), join(work, 'install.sh'));
    const result = spawnSync(
      'sh',
      ['-c', 'PATH="$PWD/bin:$PATH" HOME="$PWD/home" LOG="$PWD/log" sh install.sh'],
      { cwd: work, encoding: 'utf8', env: { ...process.env, ...env } },
    );
    const log = join(work, 'log');
    return { ...result, log: existsSync(log) ? readFileSync(log, 'utf8') : '' };
  }

  it.each([true, false])('installs the deb package where there is apt (pretty: %s)', (pretty) => {
    const result = run({ pretty, env: { APIFORGE_PACKAGE: '' } });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.log).toMatch(/^apt-get install -y \S+\/APIForge_0\.5\.0_amd64\.deb\n$/);
  });

  it('installs the rpm package with dnf', () => {
    const result = run({ env: { APIFORGE_PACKAGE: 'rpm' } });
    expect(result.status).toBe(0);
    expect(result.log).toMatch(/^dnf install -y \S+\/APIForge-0\.5\.0-1\.x86_64\.rpm\n$/);
  });

  it('puts the AppImage into the home folder with a menu entry', () => {
    const result = run({ env: { APIFORGE_PACKAGE: 'appimage', XDG_DATA_HOME: '' } });
    expect(result.status).toBe(0);
    expect(readFileSync(join(work, 'home/.local/bin/apiforge'), 'utf8')).toBe(CONTENT);
    expect(
      readFileSync(join(work, 'home/.local/share/applications/apiforge.desktop'), 'utf8'),
    ).toContain('Name=APIForge');
  });

  it.each(['arm64', 'x86_64'])('copies the program from the disk image on a %s Mac', (MACHINE) => {
    mkdirSync(join(work, 'apps'));
    const result = run({ env: { SYSTEM: 'Darwin', MACHINE, APIFORGE_APPS: 'apps' } });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(MACHINE === 'arm64' ? '_aarch64.dmg' : '_x64.dmg');
    expect(readFileSync(join(work, 'apps/APIForge.app/program'), 'utf8')).toBe(CONTENT);
    expect(result.log).toContain('hdiutil detach');
  });

  it.each([
    ['a wrong checksum', { digest: `sha256:${'0'.repeat(64)}` }, 'does not match'],
    ['no checksum', { digest: null }, 'no checksum'],
    ['another processor', { env: { MACHINE: 'aarch64' } }, 'x86_64 only'],
    ['another system', { env: { SYSTEM: 'FreeBSD' } }, 'Linux and macOS only'],
    ['an unknown package', { env: { APIFORGE_PACKAGE: 'snap' } }, 'unknown'],
  ])('installs nothing with %s', (_, options, message) => {
    const result = run(options);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(message);
    expect(result.log).toBe('');
  });
});

describe.runIf(process.platform === 'win32')('install.ps1', () => {
  // Functions take the place of the commands that go to the network or start programs.
  function run(shell, { digest = `sha256:${SUM}`, running = false, code = 0 } = {}) {
    writeFileSync(join(work, 'release.json'), JSON.stringify(release(digest)));
    const script = `
      function Get-Process { ${running ? "'apiforge'" : ''} }
      function Invoke-RestMethod($Uri, $TimeoutSec) { Get-Content release.json -Raw | ConvertFrom-Json }
      function Invoke-WebRequest($Uri, $OutFile, $TimeoutSec, [switch]$UseBasicParsing) { Copy-Item package $OutFile }
      function Start-Process($FilePath, $ArgumentList) {
        Write-Host "started $(Split-Path $FilePath -Leaf) $ArgumentList"
        [pscustomobject]@{ ExitCode = ${code} }
      }
      try {
        Get-Content -Raw '${resolve('site/install.ps1')}' | Invoke-Expression
      } catch { Write-Host $_; exit 1 }
    `;
    return spawnSync(shell, ['-NoProfile', '-NonInteractive', '-Command', script], {
      cwd: work,
      encoding: 'utf8',
      // PowerShell 7 puts its own modules there, Windows PowerShell cannot load them.
      env: { ...process.env, PSModulePath: '' },
    });
  }

  it.each(['powershell', 'pwsh'])('runs the installer silently in %s', (shell) => {
    const result = run(shell);
    if (result.error) return;
    expect(result.stdout).toContain('started APIForge_0.5.0_x64-setup.exe /S');
    expect(result.status).toBe(0);
  });

  it.each([
    ['a wrong checksum', { digest: `sha256:${'0'.repeat(64)}` }, 'does not match'],
    ['no checksum', { digest: null }, 'no checksum'],
    ['a running program', { running: true }, 'is running'],
  ])('starts nothing with %s', (_, options, message) => {
    const result = run('powershell', options);
    expect(result.stdout).toContain(message);
    expect(result.stdout).not.toContain('started');
    expect(result.status).toBe(1);
  });

  it('reports an installer that failed', () => {
    const result = run('powershell', { code: 2 });
    expect(result.stdout).toContain('failed with code 2');
    expect(result.status).toBe(1);
  });
});
