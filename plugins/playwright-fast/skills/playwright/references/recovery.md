# Targeted recovery

Inspect `ok`, `failureKind`, and the failing phase. Fix all `contractErrors` together and rerun the
minimal contract; invalid contracts execute no browser actions or screenshots. A syntax/parameter
failure needs correction, not a diagnostic browser call. For locator failures, inspect the returned `failureObservation` first (a unique visible dialog is prioritized); it is a bounded, best-effort
read of the current top-level page and may differ from an iframe failure scope. Preserve the page.
For unresolved locator/assertion failures, make one targeted scoped read with `ultra`; use `diag` only when visual evidence or its
extra diagnostics are needed. Multiple matches require a more precise locator, not a longer timeout.
Omit `url` during current-page diagnosis; repeat mock rules only if navigating or fetching again.

For failed navigation, `navigation.committed:false` means the old page may still be present.
Check the returned URL, `redirected` and available `httpStatus`. After commit, `readyState`
and `hasText` can indicate a readable document. Confirm the intended target before continuing.
An unavailable probe is inconclusive. Avoid polling a stalled renderer.

If a screenshot failed, use prior outputs to determine which actions completed. Only request
another capture if it is still needed and the cause has changed. If a second attempt brings
no new evidence, change approach or report the blocker.

A `page`/health failure after a click does not establish that the business action failed. Inspect
the resulting state or receipt before deciding what completed; never automatically replay a save,
submit, login, or other mutation to repair diagnostics or missing response capture. Treat accompanying
`requestFailures` as candidate causes until the data flow connects them to the missing target.
Do not reset a working context to improve networking. When reset is necessary immediately before
another flow, use `reset:true` on that next `run`.

