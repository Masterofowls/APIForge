#!/bin/sh
# Installs the newest APIForge release on Linux and macOS.
#
#   curl -fsSL https://masterofowls.github.io/APIForge/install.sh | sh
#   wget -qO-  https://masterofowls.github.io/APIForge/install.sh | sh
#
# APIFORGE_PACKAGE=deb|rpm|appimage picks the package instead of detecting it.
set -eu

RELEASE=https://api.github.com/repos/Masterofowls/APIForge/releases/latest

say() { printf 'APIForge: %s\n' "$*"; }
fail() {
  printf 'APIForge: %s\n' "$*" >&2
  exit 1
}
has() { command -v "$1" >/dev/null 2>&1; }

# fetch URL FILE
fetch() {
  if has curl; then
    curl -fsSL --retry 3 --connect-timeout 20 --speed-limit 1 --speed-time 60 -o "$2" "$1"
  elif has wget; then
    wget -q -T 60 -O "$2" "$1"
  else
    fail "curl or wget is needed"
  fi
}

as_root() {
  if [ "$(id -u)" = 0 ]; then
    "$@"
  elif has sudo; then
    sudo "$@"
  else
    fail "root rights are needed: run again as root or install sudo"
  fi
}

detect_package() {
  if has apt-get; then
    echo deb
  elif has dnf || has zypper; then
    echo rpm
  else
    echo appimage
  fi
}

# Prints "URL sha256:HEX" of the asset whose name ends with $2.
find_asset() {
  tr ',' '\n' <"$1" | awk -v ending="$2" '
    /"digest":/ { split($0, part, "\""); digest = part[4] }
    /"browser_download_url":/ {
      split($0, part, "\"")
      url = part[4]
      if (substr(url, length(url) - length(ending) + 1) == ending) {
        print url, digest
        exit
      }
      digest = ""
    }'
}

install_appimage() {
  bin="$HOME/.local/bin"
  apps="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
  mkdir -p "$bin" "$apps"
  cp "$1" "$bin/apiforge.new"
  chmod 755 "$bin/apiforge.new"
  # A running copy keeps the old file.
  mv -f "$bin/apiforge.new" "$bin/apiforge"
  cat >"$apps/apiforge.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=APIForge
Comment=API requests, environments and automatic checks
Exec="$bin/apiforge" %u
Icon=applications-development
Categories=Development;
Terminal=false
EOF
  say "installed to $bin/apiforge"
  case ":$PATH:" in
    *":$bin:"*) ;;
    *) say "$bin is not in PATH, start the program with the full path" ;;
  esac
  say "if it does not start, install FUSE 2 (the libfuse2 or fuse-libs package)"
}

install_dmg() {
  apps="${APIFORGE_APPS:-/Applications}"
  [ -w "$apps" ] || apps="$HOME/Applications"
  mkdir -p "$apps" "$work/image"
  hdiutil attach "$1" -nobrowse -readonly -quiet -mountpoint "$work/image" ||
    fail "the disk image did not open"
  # The old copy goes away only when the new one is complete.
  rm -rf "$apps/APIForge.app.new"
  cp -R "$work/image/APIForge.app" "$apps/APIForge.app.new" || fail "the program was not copied"
  rm -rf "$apps/APIForge.app"
  mv "$apps/APIForge.app.new" "$apps/APIForge.app"
  say "installed to $apps/APIForge.app"
}

checksum() {
  if has sha256sum; then
    sha256sum "$1"
  else
    shasum -a 256 "$1"
  fi
}

# Everything runs from here, so a download cut short does nothing.
main() {
  system=$(uname -s)
  case "$system" in
    Linux)
      case "$(uname -m)" in
        x86_64 | amd64) ;;
        *) fail "there are Linux builds for x86_64 only, this computer is $(uname -m)" ;;
      esac
      package="${APIFORGE_PACKAGE:-$(detect_package)}"
      case "$package" in
        deb) ending=_amd64.deb ;;
        rpm) ending=.x86_64.rpm ;;
        appimage) ending=_amd64.AppImage ;;
        *) fail "unknown APIFORGE_PACKAGE: $package (deb, rpm or appimage)" ;;
      esac
      ;;
    Darwin)
      package=dmg
      case "$(uname -m)" in
        arm64) ending=_aarch64.dmg ;;
        x86_64) ending=_x64.dmg ;;
        *) fail "there is no build for $(uname -m)" ;;
      esac
      ;;
    *) fail "this script is for Linux and macOS only" ;;
  esac

  work=$(mktemp -d)
  trap '[ -d "$work/image" ] && hdiutil detach "$work/image" -quiet; rm -rf "$work"' EXIT
  trap 'exit 1' HUP INT TERM
  # apt reads the package as its own unprivileged user.
  chmod 755 "$work"

  fetch "$RELEASE" "$work/release.json" || fail "GitHub did not send the release, try again later"
  found=$(find_asset "$work/release.json" "$ending")
  [ -n "$found" ] || fail "the latest release has no $package package"
  url=${found%% *}
  digest=${found#* }
  case "$digest" in
    sha256:?*) ;;
    *) fail "the release has no checksum for this file, nothing was installed" ;;
  esac

  file="$work/${url##*/}"
  say "downloading ${url##*/}"
  fetch "$url" "$file" || fail "the download failed"
  sum=$(checksum "$file")
  [ "sha256:${sum%% *}" = "$digest" ] || fail "the checksum does not match, nothing was installed"
  chmod 644 "$file"

  case "$package" in
    deb) as_root apt-get install -y "$file" ;;
    rpm)
      if has dnf; then
        as_root dnf install -y "$file"
      elif has zypper; then
        as_root zypper --non-interactive install --allow-unsigned-rpm "$file"
      else
        fail "dnf or zypper is needed for the rpm package"
      fi
      ;;
    appimage) install_appimage "$file" ;;
    dmg) install_dmg "$file" ;;
  esac
  say "done"
}

main "$@"
