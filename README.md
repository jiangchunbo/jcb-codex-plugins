# JCB Codex Plugins

Public Codex marketplace and skill source repository for reusable development tooling.

## Layout

- `.agents/plugins/marketplace.json`: Codex marketplace metadata.
- `plugins/playwright-fast`: Codex plugin that exposes the persistent Playwright MCP server.
- `plugins/playwright-fast/skills`: Skills bundled with the Playwright Fast plugin.
- `plugins/playwright-fast/evals`: model/effort and browser-routing evaluations, with deterministic fixtures and optional real-page checks.
- `skills`: Standalone skill sources that can be linked into `~/.codex/skills`.

## Install

Prerequisites:

- `codex` CLI
- WSL with Node.js and npm, plus Windows Node.js and Chrome under Program Files
- `python3`
- Git access to `github.com/jiangchunbo/jcb-codex-plugins`

### Playwright Fast only

From a checkout of this repository, prepare the pinned library and install the plugin
without linking any standalone skills. For a new marketplace registration, run

```bash
bash plugins/playwright-fast/scripts/install-runtime.sh
codex plugin marketplace add https://github.com/jiangchunbo/jcb-codex-plugins.git --ref main
codex plugin add playwright-fast@jcb-codex-plugins
```

For an existing registration, replace the marketplace add command with
`codex plugin marketplace upgrade jcb-codex-plugins`. The marketplace package
requires the pinned runtime on first use. The runtime installer can be skipped
if that version is already installed.

### Full repository setup

Clone this repository and run:

```bash
./install.sh
```

Then start a new Codex task. The installation provides:

- `playwright-fast`: persistent Playwright MCP with visible nested contracts, forgiving common action syntax, SPA-aware navigation, scoped locators, response capture, and compact evidence
- a pinned Playwright library under `~/.codex/runtimes/playwright-fast/`, installed before the plugin is updated
- `playwright`: WSL MCP using native Windows Chrome, initially minimized
- standalone JCB skills from `skills/*`, linked into `~/.codex/skills` when the destination is absent or already a symlink

## Update

Run `./install.sh` again. It refreshes the marketplace snapshot and reinstalls the current plugin version.

The runtime installer reuses the Playwright package. Windows Chrome is required.
The dedicated profile stays under `%LOCALAPPDATA%/PlaywrightFast/Chrome`. The plugin sweeps
expired output files and abandoned temporary sessions at startup and hourly after 24 hours.
Open the corresponding Chrome window from the Windows taskbar to watch and interact.
A private Unix socket connects WSL clients to one Windows Node process. Each client
opens a separate minimized Chrome window. Normal windows share the dedicated profile.
Reset contexts are isolated.

The repository marketplace is declared in `.agents/plugins/marketplace.json`; plugin sources are under `plugins/`, and standalone skill sources are under `skills/`.

## Playwright Fast 4.1.1

Batch actions with their final check. A screenshot request now returns an image directly.
After a navigation timeout, check the returned document state before retrying.

The user and agent can interact with the same native page. Avoid submitting the same
action twice. Standard links and synchronous popups opened by the agent are directed
to minimized windows. Sites that require an opener relationship or trigger OS dialogs
may require direct interaction. Chrome is controlled over a private debugging pipe.

See the [release notes](plugins/playwright-fast/CHANGELOG.md),
[routing guide](plugins/playwright-fast/skills/playwright/references/routing.md), and
[verification results](plugins/playwright-fast/evals/ROUTING-FIXES.md).
