#!/bin/sh
set -eu

case "$(uname -sm)" in
  'Darwin arm64') node_bin=/opt/homebrew/opt/node@24/bin ;;
  'Darwin x86_64') node_bin=/usr/local/opt/node@24/bin ;;
  *) echo 'Use dev-orca.sh outside macOS.' >&2; exit 1 ;;
esac

# Finder's Terminal may not have Homebrew's keg-only Node 24 on PATH.
if [ -x "$node_bin/node" ]; then
  export PATH="$node_bin:$PATH"
fi

if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" != 24 ]; then
  echo 'Orca dev needs Node 24. See docs/development.md for setup.' >&2
  exit 1
fi

exec /bin/sh "$(dirname "$0")/dev-orca.sh" "$@"
