#!/usr/bin/env bash
set -euo pipefail
script_dir=$(cd -- "$(dirname -- "$0")" && pwd)
win_node="/mnt/c/Program Files/nodejs/node.exe"
export PLAYWRIGHT_FAST_BROWSER_EXECUTABLE_PATH="/mnt/c/Program Files/Google/Chrome/Application/chrome.exe"
for file in "$win_node" "$PLAYWRIGHT_FAST_BROWSER_EXECUTABLE_PATH"; do
  [[ -x "$file" ]] || { echo "playwright-fast requires Windows executable: $file" >&2; exit 1; }
done
version=$(node -p 'require(process.argv[1]).playwrightVersion' "$script_dir/../runtime.json")
export NODE_PATH="${CODEX_HOME:-$HOME/.codex}/runtimes/playwright-fast/$version/node_modules"
export PLAYWRIGHT_FAST_ROOT=/
export WSLENV="NODE_PATH/p:PLAYWRIGHT_FAST_BROWSER_EXECUTABLE_PATH/p:PLAYWRIGHT_FAST_ROOT/p:HTTP_PROXY:HTTPS_PROXY:NO_PROXY:ALL_PROXY:${WSLENV:-}"
server=$(wslpath -w "$script_dir/server.js")
if [[ ${1:-} == --check ]]; then exec "$win_node" "$server" --check; fi
exec python3 "$script_dir/bridge.py" "$win_node" "$server"
