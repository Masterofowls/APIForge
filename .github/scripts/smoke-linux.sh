#!/usr/bin/env bash
# Usage: smoke-linux.sh <executable> <screenshot.png>
# On first start the interface asks the backend to create a project, so a row in the database
# proves that the window, the backend and the connection between them work.
set -euo pipefail

app=$1
screenshot=$2
data="$HOME/.local/share/app.apiforge.desktop"

if [[ -e $data ]]; then
  echo "$data already exists, the check needs a clean profile" >&2
  exit 1
fi

"$app" &
app_pid=$!

projects() {
  python3 - "$data/apiforge.db" <<'PY'
import sqlite3
import sys

try:
    with sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True) as database:
        print(database.execute("SELECT count(*) FROM projects").fetchone()[0])
except sqlite3.OperationalError:
    print(0)
PY
}

ready=0
for _ in $(seq 60); do
  if [[ $(projects) -gt 0 ]]; then
    ready=1
    break
  fi
  kill -0 "$app_pid" 2>/dev/null || break
  sleep 1
done

sleep 3
import -window root "$screenshot" || true
# An AppImage runs the application in a child process, so its own pid is not enough.
pkill -x apiforge || true

for _ in $(seq 10); do
  pgrep -f apiforge-backend >/dev/null || break
  sleep 1
done

if [[ $ready -ne 1 ]]; then
  echo "The interface did not reach the backend in time" >&2
  cat "$data/backend.log" >&2 || true
  exit 1
fi
if pgrep -af apiforge-backend; then
  echo "The backend is still running after the window was closed" >&2
  exit 1
fi
echo "Started, created a project and stopped cleanly"
