---
name: playwright
description: Automate a real browser for navigation, form interactions, screenshots, data extraction, UI-flow debugging, frontend smoke tests, rendered visual QA, and responsive checks. Use for requests involving Playwright, playwright-cli, browser automation, browser screenshots, or interactive frontend validation. Use the persistent Windows Chrome MCP from WSL.
---

# Playwright

Start with `mcp__playwright_fast__run` directly. No status check or reset is needed.
Omit `url` to continue on the same page. Keep the flow in the same agent.

## Shortest useful path

Decide what would answer the question. Batch known actions, reads and the final check
in one run. Split when the next choice needs evidence or permission.

When opening an unfamiliar page or menu, include a compact observation in that run.
For links, `popup:"follow"` keeps you on the destination in either window.
Reserve `popup:"switch"` for a required popup.

```json
{"steps":[{"op":"click","target":{"text":"Details"},"popup":"follow"},
          {"op":"observe","compact":true}]}
```

- Use known targets directly. For an unknown control, scope `observe` to its region.
  Reuse names from `outputs.observe.ariaSnapshot`. Omit `compact` for DOM metadata.
  If a text button and an icon share a name, target the visible text or scope the action.
- Wait for the result. Entry `ready` runs once after navigation. Later steps can wait
  on a target. Use `waitUntil:"commit"` with a reliable target on slow pages.
- For data, return only needed fields via bounded reads or one short `evaluate`.
  Give multiple reads distinct `as` keys. For behavior, check the resulting state.
- For appearance, include `screenshot` in the same call and inspect the image.
  Target the relevant element directly, e.g. `"screenshot":{"target":{"css":"img#preview"}}`.
  The tool prepares a pending target image. Avoid waiting for unrelated media.
  Viewport previews use JPEG with animations disabled. Use `"screenshot":{"lossless":true}` for exact pixels or motion checks.
- Stop when the evidence answers the question. On failure, use `phase`, `stepResults`,
  `navigation` or `failureObservation` to continue from the last known state.
  A timed-out script may still run. Never replay a mutation to repair diagnostics.

## Shared Windows Chrome

Chrome starts minimized. The user can watch or interact from the taskbar at any time.
Never raise the window. Recheck changed state before submitting. Each connection owns a window in a shared dedicated
profile. Reset switches to temporary storage. Let the user save work before hot reload.

## References when needed

- Exact advanced shapes, frames, mocks, captures, compatibility and timeout semantics:
  [contracts.md](references/contracts.md).
- Failed calls and recovery: [recovery.md](references/recovery.md).
- Log/table extraction and large outputs: [bounded-reads.md](references/bounded-reads.md).
- Reading or modifying code editors: [editors.md](references/editors.md).
- Network/proxy questions: [routing.md](references/routing.md).
- Independent browser verification alongside useful non-browser work:
  [execution-agent.md](references/execution-agent.md), before delegating.
