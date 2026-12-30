# Changelog

## 4.2.1

- Streamline the agent workflow for tool discovery, focused reads, visual checks and verification.
  Keep the MCP tools and browser runtime unchanged.

## 4.2.0

- Follow a link in the current window or a background popup with one click. Keep strict popup checks.
- Skip the metadata scan for compact observations.
- Use JPEG for transient viewport previews with animations disabled. Preserve lossless PNG on request,
  element and full-page capture defaults, and file formats for saved screenshots.
- Batch discovery with navigation in the agent workflow.

## 4.1.1

- Coordinate context-wide route changes with window shutdown across MCP clients.
- Reuse locator counts within a step and honor short click timeouts during element inspection.
- Bring a pending lazy image into view and wait for its pixels within the target screenshot budget.
- Stop retrying failed screenshots as diagnostics. Preserve the original failure and prior results.
- Shorten the agent workflow and prioritize one scoped result per task.

## 4.1.0

- Return one image whenever screenshot options are supplied, even with default evidence.
- Report document commit, redirects and available HTTP and DOM state on failed navigation.
- Enforce evaluate timeouts from the host, including element and frame evaluations.
  Already running page code can continue after the host stops waiting.
- Guide agents to batch known work, wait for concrete results and avoid repeated diagnostics.

## 4.0.0

- Replace the HTTP viewer and takeover lock with native Windows Chrome windows.
  Start minimized, with native sizing and concurrent browser interaction.
- Use one dedicated persistent profile across MCP clients. Keep their task windows,
  routes, response capture and reset contexts separate. Use a private WSL socket
  and a Chrome debugging pipe. No browser-control TCP port is required.
- Keep minimized pages rendering for input and screenshots. Redirect ordinary
  new-window links and synchronous popup clicks to minimized windows.
- Remove the idle timer that could close a window during direct user interaction.

## 3.0.1

- Allocate scratch space only for running browsers, report shutdown errors, and document
  closing Chrome before a planned hot reload to flush recent persistent cookies.

## 3.0.0

- Run only Windows Chrome via the WSL MCP. Remove the bundled CLI, JSONL and REPL launchers.
- Keep the existing dedicated Chrome profile. Request 64 MiB disk and 16 MiB media caches.
- Separate temporary sessions and large outputs from profile data. Sweep stale files at startup
  and hourly, using Windows directory isolation instead of POSIX permissions.

## 2.0.0

- Default WSL MCP sessions to headless Windows Chrome and Windows Node.js under Program Files.
  Explicit PLAYWRIGHT_EXECUTABLE_PATH retains the Linux launch path.
- Add a loopback-only live viewer with exclusive manual control and handback.
  A takeover stops the batch between steps. A disconnected controller leaves AI paused.
- Keep the primary Chrome profile in %LOCALAPPDATA%/PlaywrightFast/Chrome.
  Concurrent sessions and explicit resets use temporary contexts.
- Translate WSL upload, screenshot and large-output paths.

## 1.5.0 — 2026-09-24

- Simplify the Skill around purpose-sized evidence and continuation conventions; move recovery
  details into an on-demand reference.
- Add optional `screenshot.target` using existing scoped/frame locators, shared by MCP and driver.
  Missing targets fail directly without replacing local evidence with a page screenshot.
- Preserve default viewport capture, explicit full-page capture, and call-scoped mock lifetimes.

## 1.4.1 — 2026-09-17

- Distinguish code editor containers from ordinary multiline fields and omit their internal
  textareas from editor candidates. Include actual label metadata without form contents.
- Suggest CSS targets only after document-wide uniqueness checks; duplicate placeholders and
  shadow-root controls do not receive guessed targets. Frame context remains caller-owned.
- Prioritize a single visible dialog in automatic failure observations; preserve full requested
  scope when dialogs are ambiguous. Document condition waits and reusable targets.

Validation: Chromium regression fixtures cover description/code discrimination, duplicate
selectors, label-value privacy, and dialog recovery. End-to-end model speedup is not claimed.

## 1.4.0 — 2026-09-17

- Add scoped `observe` with bounded accessibility snapshots, visible controls, dialogs, and editor
  metadata. Locator failures include a best-effort observation to avoid a separate diagnostic turn.
- Add `editorRead` and `editorPatch` for native text controls and associated Monaco instances, with
  bounded React wrapper compatibility, exact unique matches, optional SHA-256 conflict guards,
  read-only checks, and full immediate readback. Editing never automatically saves the application.
- Document compact observation/editing flows and distinguish editor verification from persistence.

Validation: local Chromium/MCP flow completes observe/read and patch/save/reload/read in two run
requests without evaluate steps; conflict, duplicate-match, read-only, and failure-observation checks
pass. Real Monaco 0.52.2 was additionally tested with a temporary local fixture. No production flow
was replayed and no model-latency improvement percentage is claimed.

## 1.3.0 — 2026-09-16

- Bound large MCP outputs with a structured preview and a private local JSON artifact containing
  the full outputs; preserve small results and all failure/verification metadata.
- Preflight evaluate syntax before browser actions and explain static budget failures with
  actionable timeout guidance.
- Shorten the main skill and load advanced guidance on demand; prefer scoped discovery,
  bounded logs, condition waits, and text diagnostics when screenshots add no evidence.

Validation: 76 regression tests passed, plus a real Chromium/MCP large-output round trip and
subsequent successful read. Offline replay of 28 historical results reduced returned JSON
characters by 90.7%, with full artifact contents verified; this is not an end-to-end latency claim.

## 1.2.1 — 2026-09-16

- Bound optional response body capture by its original deadline; detach listeners and ignore
  late completions without interrupting or replaying application requests.
- Reject invalid diagnostic/visual contracts without taking a screenshot.
- Validate the published schema's nested fields, reject unsupported fields, and return grouped
  `contractErrors` so independent parameter mistakes can be repaired in one call.
- Add response-capture examples and clarify timeout budgets, partial captures, and entry readiness.

Validation: 65 local regression tests passed, including a real Chromium/MCP fixture with an
unfinished HTTP response body and a subsequent successful status/run. Independent skill-only
first-contract construction passed validation (one case, not a statistical success-rate estimate).

## 1.2.0 — 2026-09-12

- Automatically compare direct connections with inherited HTTP/HTTPS proxies using bounded local
  connection-quality probes and machine/network-specific statistics. No proxy means direct only.
- Separate WS and WSS before CONNECT with a local Chromium PAC configuration. Preserve application
  TLS, browser state, and the boundary that prevents replay after request/tunnel delivery.
- Reuse HTTP connections in pools isolated by context, origin, and route; clean them up on reset/close.
- Add compact routing/phase diagnostics, optional statistics clearing, and an opt-in 250 ms delayed
  connection competition experiment. Competition remains off by default.
- Update skill guidance using retained model/effort and evidence-size evaluations: Luna low for
  routine eligible delegation, medium for complex flows; preserve normal model service tier.
- Retain reproducible tests, benchmark runners, raw comparisons, and earlier failed trials.

Validation: 58 regression tests passed. The final 95-run controlled task matrix completed all 60
automatic/racing tasks; ten direct-only fault cases failed as expected. Normal automatic routing
used nine target connections including two probes, versus seven for native direct. These are local
measurements, not a guarantee of public-site speedup.

### Upgrade and rollback

Upgrade the `jcb-codex-plugins` marketplace and reinstall `playwright-fast`, then start a new Codex
task to load the updated skill and MCP process. Pinned Playwright/Chromium versions are unchanged.

For a browser-networking rollback, set `PLAYWRIGHT_FAST_ROUTING=off` in the MCP process environment
and restart it. Keep `PLAYWRIGHT_FAST_CONNECT_RACE=off` for ordinary trial use. The previous release
source is commit `82696b640835482ba9d7175df66277509fbc635c` (1.1.2). The CLI may replace older
cache directories during installation; use the preserved Git revision for a full-version rollback. This release changes neither system proxy settings nor model API routing.
