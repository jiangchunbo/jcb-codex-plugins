---
name: playwright
description: Automate a real browser for navigation, form interactions, screenshots, data extraction, UI-flow debugging, frontend smoke tests, rendered visual QA, and responsive checks. Use for requests involving Playwright, playwright-cli, browser automation, browser screenshots, or interactive frontend validation. Use the persistent Windows Chrome MCP from WSL.
---

# Playwright

Prefer conventions over repeated checks. Reuse the current page, perform known actions,
collect the evidence needed for the task, and stop when it supports the conclusion.
Use the persistent `playwright-fast` MCP `run` directly; no preliminary `status` is needed.
Continue in the same executing agent after the first browser call.

## Live viewing and handback on WSL

The MCP launches headless Windows Chrome. Share the returned monitorUrl when the user wants
to watch or take control. The first active server uses http://127.0.0.1:17441 and a dedicated
persistent profile. Concurrent servers use their own URLs and temporary contexts.
Use status to recover a running session's URL. The viewer starts read-only.
On human takeover stop issuing actions. A disconnected controller can reopen the link,
take control again and explicitly hand back. After handback inspect the current state before
continuing. Never replay a partially completed batch. Reset switches this server to temporary
storage without deleting saved profile data.

For an authorized MCP upgrade, when the current browser is idle and the task is finished,
close it gracefully with reset(warm=false) before reloading the server. This lets Chrome
flush pending persistent cookies. Never interrupt a manual session or discard unsaved work.

## Normal path

Batch known actions and their final check in one call:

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
  "screenshot": { "target": { "testId": "name-field" } },
  "evidence": "visual"
}
```

Inspect the image before making visual claims. Read geometry or styles only to resolve a specific
remaining question. A screenshot proves the captured state; a mock proves the mocked UI, not
backend integration. Do not add viewports, health checks, or repeat captures once evidence suffices.

## Continuation conventions

Omit `url` to continue in the current page and viewport. New-document flows default to 1440×900;
follow project viewport conventions. Reuse known fixture/setup definitions rather than rewriting
them. Browser state persists; `routes` and `blockResourceTypes` last only for the current call.
Include the same rules again when navigating, reloading, or requesting mocked data.

Use locator readiness and waits for the resulting state, not fixed sleeps. `ready` runs once after
entry navigation; later actions use a subsequent wait or assertion. `fill`/`type` use `value`.
Keep default timeouts unless a particular operation is known to be slow.

`ultra` is the default. `visual` adds a screenshot; `health` adds console/page errors;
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
