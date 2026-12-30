---
name: playwright
description: Automate Windows Chrome from WSL for browser tasks, Playwright, form interactions, extraction, screenshots and frontend QA. The tool is mcp__playwright_fast__run. When discovering tools alongside this skill, read the run declaration directly.
---

# Playwright

Make the first browser call do useful work. For common operations use the shapes below
directly. Look up the tool schema only for unfamiliar fields. Skip status, reset and
wrapper setup. Stay in the same agent and omit `url` to continue.

```js
const r = await tools.mcp__playwright_fast__run({
  url, steps: [{op:"click", target:{text:"Details"}, popup:"follow"}, {op:"observe", compact:true}]
})
text(r.content[0].text)
```

Choose just the evidence needed. Batch known actions, reads and the final check.
Split when a decision needs new information or permission.

- Data — use a bounded read or `{op:"evaluate", expression:"() => document.title", as:"title"}`.
  Use `ready:{target:{css:"main"}}` for a necessary entry condition. Wait on later results by target.
- Behavior — when inspecting a temporary state, read it before restoring the UI in the same run
  if the actions are known. Verify the result with a specific `expect`, e.g.
  `expect:[{target:{text:"Details panel"},state:"hidden"}]`.
- Appearance — request `screenshot:{}` or `screenshot:{target:{css:"main"}}` and inspect
  `image(r.content[1])` when present. Add `viewport:{width,height}` if requested. No accompanying
  DOM scan is needed for visual questions. Use `lossless:true` inside screenshot for exact pixels or motion.
- Discovery — add compact observe when the next target is unknown. Reuse names from
  `outputs.observe.ariaSnapshot`. Scope duplicate names or use visible text to distinguish an icon.
  Use `popup:"follow"` for links and `popup:"switch"` only to require a popup.

Stop once the evidence answers the question. Use returned failure details to continue
from the last known state. A timed-out script may still run. Never replay a mutation
to repair diagnostics.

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
