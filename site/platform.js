// Which computer the visitor has and which files of a release fit it.

/** Packages of each system, the one most people need first. */
export const PACKAGES = {
  windows: [
    { id: 'exe', ending: '_x64-setup.exe' },
    { id: 'msi', ending: '.msi' },
  ],
  linux: [
    { id: 'appimage', ending: '_amd64.AppImage' },
    { id: 'deb', ending: '_amd64.deb' },
    { id: 'rpm', ending: '.x86_64.rpm' },
  ],
  macos: [
    { id: 'dmgArm', ending: '_aarch64.dmg' },
    { id: 'dmgIntel', ending: '_x64.dmg' },
  ],
};

const SITE = 'https://masterofowls.github.io/APIForge';

/** One-line installers: each line alone installs the latest release. */
export const COMMANDS = {
  windows: [`irm ${SITE}/install.ps1 | iex`],
  linux: [`curl -fsSL ${SITE}/install.sh | sh`, `wget -qO- ${SITE}/install.sh | sh`],
  macos: [`curl -fsSL ${SITE}/install.sh | sh`],
};

/** `null` for phones, tablets and anything unknown: nothing is preselected for them. */
export function detectOs({ userAgent = '', platform = '', maxTouchPoints = 0 } = {}) {
  const text = `${platform} ${userAgent}`;
  if (/android|iphone|ipad|ipod/i.test(text)) return null;
  // An iPad asks for desktop pages and calls itself a Mac.
  if (/mac/i.test(text)) return maxTouchPoints > 1 ? null : 'macos';
  if (/win/i.test(text)) return 'windows';
  if (/linux|x11/i.test(text)) return 'linux';
  return null;
}

/** The files of `assets` that exist for `os`, in the order of `PACKAGES`. */
export function packagesFor(os, assets) {
  return (PACKAGES[os] ?? []).flatMap(({ id, ending }) => {
    const asset = assets.find((item) => item.name.endsWith(ending));
    return asset ? [{ ...asset, kind: id }] : [];
  });
}
