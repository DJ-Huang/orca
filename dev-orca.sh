#!/usr/bin/env sh
# Launch the Orca dev build from this checkout (Git Bash / WSL / macOS / Linux).
set -eu

cd "$(dirname "$0")"

if [ ! -f package.json ]; then
  echo "No package.json here: $(pwd)" >&2
  exit 1
fi

# The corepack shim in Program Files is broken on this Windows box; fall back to npm's pnpm build.
if command -v pnpm >/dev/null 2>&1 && pnpm --version >/dev/null 2>&1; then
  exec pnpm dev "$@"
fi
if [ -n "${APPDATA:-}" ] && [ -x "$APPDATA/npm/node_modules/pnpm/pnpm.exe" ]; then
  exec "$APPDATA/npm/node_modules/pnpm/pnpm.exe" dev "$@"
fi

echo "pnpm not found. Install it (npm i -g pnpm) or run dev-orca.cmd on Windows." >&2
exit 1
