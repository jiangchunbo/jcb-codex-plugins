# Purpose-sized evidence comparison

Measured on 2026-09-24 with real Chromium through both MCP and the JSONL driver.
The paired contracts use the same deterministic local HTML and trigger the same state.
The baseline illustrates broad observe + full-page capture, as seen in the reviewed session;
it is not a historical timing replay or an autonomous-agent benchmark.

| Question | Baseline outputs JSON characters | Short-path outputs JSON characters | Baseline image | Short-path image |
| --- | ---: | ---: | --- | --- |
| Error below input | 483 | 2 (`{}`) | 640×1200 | 320×140 |
| Input focus appearance | 457 | 2 (`{}`) | 640×1200 | 320×140 |
| Click increments count | 469 | 13 | 640×1200 | None |

Both paths used one run per case, zero retries; MCP and driver measurements agreed.
Character counts cover only serialized `outputs`, not the full response envelope, image encoding,
or tokens. No latency or token percentage improvement is claimed. The reduction comes from
omitting unrelated observation data and choosing the appropriate screenshot scope.

The error screenshot was visually reviewed: red error text is directly below the input.
The focus screenshot was visually reviewed: the input has a purple border and no error text.
The count result is `1` after one click. Tests also check saved PNG dimensions, MCP image/file
identity, viewport/full-page compatibility, scoped frame targets, missing targets, invalid
full-page combinations, and screenshot behavior for an earlier action failure.

Reproduce with:

```sh
node --test --test-name-pattern="purpose-sized" plugins/playwright-fast/tests/contract.test.js
```

Set `PLAYWRIGHT_KEEP_EVIDENCE=1` to retain the printed temporary screenshot directory for visual
review. Otherwise the fixtures clean up their screenshot files. No real application is modified.
