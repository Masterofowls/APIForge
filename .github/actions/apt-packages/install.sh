#!/usr/bin/env bash
# Usage: install.sh [--cache <directory>] <package or ./file.deb>...
# The Azure mirror sometimes slows down to a few KB/s, and apt waits for it for half an hour.
# Downloads are therefore limited in time and continue from another mirror.
set -euo pipefail

cache=
if [[ $1 == --cache ]]; then
  cache=$2
  shift 2
fi

if [[ -n $cache ]] && compgen -G "$cache/*.deb" >/dev/null; then
  if sudo apt-get install -y --no-download "$cache"/*.deb; then
    exit 0
  fi
  echo "::warning::The cached packages do not fit this image, downloading them again"
fi

download() {
  sudo "$@" apt-get update && sudo "$@" apt-get install -y --download-only "${packages[@]}"
}

packages=("$@")
if ! download timeout --kill-after=10 120; then
  echo "::warning::The Ubuntu mirror is slow or unavailable, switching to archive.ubuntu.com"
  sudo find /etc/apt -type f \( -name '*.list' -o -name '*.sources' -o -name 'apt-mirrors.txt' \) \
    -exec sed -i 's/azure\.archive\.ubuntu\.com/archive.ubuntu.com/g' {} +
  download timeout --kill-after=10 600
fi

if [[ -n $cache ]]; then
  mkdir -p "$cache"
  find /var/cache/apt/archives -maxdepth 1 -name '*.deb' -exec cp {} "$cache/" \;
fi
sudo apt-get install -y "${packages[@]}"
