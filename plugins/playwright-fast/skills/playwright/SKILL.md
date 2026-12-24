---
name: playwright
description: Automate a real browser for navigation, form interactions, screenshots, data extraction, UI-flow debugging, frontend smoke tests, rendered visual QA, and responsive checks. Use for requests involving Playwright, playwright-cli, browser automation, browser screenshots, or interactive frontend validation. Use the persistent Windows Chrome MCP from WSL.
---

# Playwright

Prefer conventions over repeated checks. Reuse the current page, perform known actions,
collect the evidence needed for the task, and stop when it supports the conclusion.
Use the persistent `playwright-fast` MCP `run` directly; no preliminary `status` is needed.
Continue in the same executing agent after the first browser call.

## Native Windows Chrome

Windows Chrome starts minimized. Tell the user to open the task window from the Windows
taskbar to watch or interact, then minimize it again when finished. No viewer URL or
exclusive handoff is needed. Never raise or focus the OS window for automation.
Each MCP connection has a separate window in a shared dedicated Chrome profile.
The user can edit the same page at any time. Recheck the relevant state if the page
changes, especially before submitting. Do not replay a mutation just because the page
changed. Use ordinary click actions for links and popup:"switch" for popup flows.
Avoid opening windows via evaluate. Operations stay on the task page when the user
opens another tab. A reset switches the connection to temporary storage.

For planned upgrades, let the user save open work before closing Chrome. When the
task is finished, reset(warm=false) closes the task windows before hot reload.

## Normal path

Decide what will prove completion first. Batch known actions, reads and the final check
in one run. Split when the next decision depends on new information or user approval.
For known read-only pages within budget, alternate `goto` and reads with distinct `as` keys.

```json
{
  "steps": [{ "op": "click", "target": { "role": "button", "name": "Save" } }],
  "expect": [{ "target": { "text": "Saved" }, "state": "visible" }]
}
```

Existing locators can be used directly. Use `observe` when the next action needs an unknown
control, scoped to its region when known. An unfamiliar page does not itself require a DOM scan.
Reuse observed targets in their frame. Prefer role/name, label, placeholder, testId, or scoped CSS.

Choose evidence from the question:
- Visual appearance: trigger the relevant state and inspect its screenshot. Use a local target
  for local questions, a viewport for overall layout, and `fullPage:true` only for page-wide content.
- Behavior: check the resulting state, value, or count with the default `ultra` evidence.
- Data: return only the requested fields and necessary record identifiers, using scoped reads
  or a short `evaluate`. Bound large text with `maxChars`.

A local visual check needs no accompanying page observation or computed-style dump:

```json
{
  "steps": [{ "op": "focus", "target": { "label": "Name" } }],
  "screenshot": { "target": { "testId": "name-field" } }
}
```

Inspect the image before making visual claims. Read geometry or styles only to resolve a specific
remaining question. A screenshot proves the captured state; a mock proves the mocked UI, not
backend integration. Do not add viewports, health checks, or repeat captures once evidence suffices.

## Continuation conventions

Omit `url` to continue in the current page and viewport. Default flows follow the native window size;
follow project viewport conventions. Reuse known fixture/setup definitions rather than rewriting
them. Browser state persists; `routes` and `blockResourceTypes` last only for the current call.
Include the same rules again when navigating, reloading, or requesting mocked data.

Wait for the result. Use fixed delays only to test timing itself.
- On pages with slow unrelated scripts, use `"waitUntil":"commit"` with
  `"ready":{"target":{"css":"main h1"},"state":"visible"}` when that heading proves readiness.
- After an action use a target wait or final expectation. Entry `ready` runs only once.
  `fill` and `type` use `value`.
- For an image use a targeted `evaluate` with `async img => { await img.decode(); return img.naturalWidth }`.
  For video wait for a decoded frame (readyState >= 2) and seek completion if seeking.

On navigation failure check `url` and `navigation`. If committed with text at the expected
destination, check the target once without reopening the page. Otherwise inspect the cause.
After an evaluation timeout, page code may still run. Never replay a mutation automatically.
If a second attempt adds no evidence, change approach or report the blocker.

Providing `screenshot` requests one image directly. `ultra` is the default. `visual` adds a screenshot; `health` adds console/page errors;
`diag` adds both and diagnostic context. On failure, use the reported cause to choose the next
small action. Do not replay a business mutation merely because its diagnostics failed.

Report the observed result and meaningful limitations. Stop once the requested conclusion is supported.

## References when needed

- Exact advanced shapes, frames, mocks, captures, compatibility and timeout semantics:
  [contracts.md](references/contracts.md).
- Failed calls and recovery: [recovery.md](references/recovery.md).
- Log/table extraction and large outputs: [bounded-reads.md](references/bounded-reads.md).
- Reading or modifying code editors: [editors.md](references/editors.md).
- Network/proxy questions: [routing.md](references/routing.md).
- Independent browser verification alongside useful non-browser work:
  [execution-agent.md](references/execution-agent.md), before delegating.
