#!/usr/bin/env bash
# Checks that the key in TAURI_SIGNING_PRIVATE_KEY opens with its password and belongs to the
# public key in tauri.conf.json. Installed copies reject updates signed with any other key.
set -euo pipefail

file=$(mktemp)
echo test > "$file"
npm --prefix desktop exec -- tauri signer sign "$file" >/dev/null

# Both files are base64 of a minisign text. Its second line holds the algorithm and the key id.
key_id() {
  base64 -d | sed -n 2p | base64 -d | od -An -tx1 -j2 -N8 | tr -d ' \n'
}

public=$(node -p "require('./desktop/src-tauri/tauri.conf.json').plugins.updater.pubkey" | key_id)
used=$(key_id < "$file.sig")
if [[ $public != "$used" ]]; then
  echo "::error::The signing key does not belong to plugins.updater.pubkey in tauri.conf.json"
  exit 1
fi
echo "The signing key and its password are valid"
