#!/usr/bin/env bash
set -euo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
plugin_dir=$(cd -- "$script_dir/.." && pwd)
playwright_version=$(node -p 'require(process.argv[1]).playwrightVersion' "$plugin_dir/runtime.json")
codex_runtime_home=${CODEX_HOME:-${HOME}/.codex}
runtime_dir="$codex_runtime_home/runtimes/playwright-fast/$playwright_version"
node_modules="$runtime_dir/node_modules"
package_file="$node_modules/playwright/package.json"

installed_version=""
if [[ -f "$package_file" ]]; then
  installed_version=$(node -p 'require(process.argv[1]).version' "$package_file" 2>/dev/null || true)
fi

if [[ "$installed_version" != "$playwright_version" || \
  ! -f "$node_modules/playwright/cli.js" || \
  ! -f "$node_modules/playwright-core/browsers.json" ]]; then
  mkdir -p "$runtime_dir"
  npm install \
    --prefix "$runtime_dir" \
    --no-save \
    --no-package-lock \
    --no-audit \
    --no-fund \
    --omit=dev \
    "playwright@$playwright_version"
fi

bash "$script_dir/start.sh" --check
