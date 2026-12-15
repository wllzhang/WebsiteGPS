---
name: websitegps
description: Browser-agnostic, model-agnostic GPS navigation and self-healing capability priors for AI browser agents. Heuristic 3-path routing, O(1) URL matching, 6-strategy fallback, zero-dependency DOM radar, 0-token local fingerprint self-healing, and token telemetry.
---

# WebsiteGPS (`websitegps`)

JIT deterministic navigation and self-healing layer for any browser driver (Playwright, Chrome DevTools MCP, Puppeteer, `agent-browser`, `ego-browser`) and any LLM. Its primary ROI is helping developers and coding agents **build and maintain deterministic browser CLI scripts (0-token runtime)** while avoiding documented real-world site traps (Shadow DOM, Wujie, ProseMirror, signed-API 406, off-screen tabs).

## Heuristic Routing Entry Table (3 Paths)

Pick the lightest path before loading priors or snapshots:

| Path | When to Use | Entry Action |
| :--- | :--- | :--- |
| **`direct_fast_path`** | Mapped `runner.js`, `webmcp_native`, `page_state`, `page_fetch`, or `page_bridge` | Run directly (~0 DOM tokens; skip `GUIDE.md` & snapshots): load `<site.dir>/capabilities/<cap_id>/runner.js` from disk, evaluate in page, call `window.__gpsRunners['<site_id>/<cap_id>'][entry](args)` |
| **`guided_ui`** | Complex multi-step portals, Shadow DOM, iframes, overlays, or form constraints | `cli.mjs match "<url>"` (default compact ~400 tok), then `--selectors --slots <names>` + `inspect <cap>` once to avoid multi-round snapshot & retry snowballing |
| **`light_radar`** | Simple 1–3 step pages (`route_hint.strategy === "light_radar"`) or unmapped sites (`EMPTY_RESULT`) | Bypass `GUIDE.md` & full page maps; inject `core/dom_radar.js` from disk and use `snapshot({ maxTokens: 800, interactiveOnly: true })` + `{ withDiff: true }` |

## 6 Non-Negotiable Operational Rules

1. **Read-Only Skill Tree**: Never write inside installed skill paths (`.skills-manager`, `.gemini/config/skills`, `node_modules`). Write runtime state exclusively to `~/.websitegps/` (or `--workspace <dir>`, `0700`/`0600`).
2. **Pure GPS Neutrality**: Maps declare factual `modes` (`read`, `draft`, `ready_handoff`, `submit`, `checkpoint`) and W3C WebMCP annotations without a hardcoded `default_mode` — the caller/user decides where to stop.
3. **Post-Verify Gate Before Healing**: Persist heals via `heal-apply` only after `verify.passed === true && verify.outcome === "ok"` AND live identity (`matches.length === 1 && matches[0] === targetEl`).
4. **Never Mask Failures**: Surface typed error codes (`ARGUMENT_ERROR`, `EMPTY_RESULT`, `AUTH_REQUIRED`, `SECURITY_BLOCK`, `EVAL_ERROR` + `body_head`). Emit `outcome: "unknown"` on indeterminate writes and forbid auto-retries (`retry_policy`: `as_is` | `check_first` | `never`).
5. **WebMCP Security Contract**: Probe `document.modelContext` strictly (never `navigator.modelContext`). Fetch tools freshly per call, exclude `debugging: true`, verify `tool.origin === location.origin`, and isolate `untrustedContentHint: true`.
6. **Never Load Raw Radar or Page Maps into LLM Context**: Never pull `core/dom_radar.js` or raw `sites/**/pages/**/*.json` into LLM context through any channel (`read_file`, `cat`, `Get-Content`, or inline tool arguments). Inject `core/dom_radar.js` and page JSON from disk via the browser driver (e.g., Playwright `addInitScript({ path })` for next navigation, or a local driver script reading from disk and passing `src` to `page.evaluate(src)` / CDP `Page.addScriptToEvaluateOnNewDocument` for the current page). On MCP-only drivers without disk-path injection, use `node core/cli.mjs match "<url>" --selectors --slots <names>` (prefer `--slots` when token budget is tight) or the driver's native accessibility snapshot instead.

## CLI Cheat-Sheet (`node core/cli.mjs --help`)

```bash
node core/cli.mjs match "<url>" [--pretty]                                # compact JSON + route_hint (~400 tok; --pretty for indented)
node core/cli.mjs match "<url>" --selectors [--slots <a,b>] [--pretty]    # runtime selectors only (drops prose/fingerprints; --slots implies --selectors)
node core/cli.mjs match "<url>" [--full] [--include-fingerprints] [--slots <a,b>]
node core/cli.mjs list [--site <domain>] [--subapp <name>]                # 3-tier discovery
node core/cli.mjs inspect <domain>/<subapp>/<capability> [--guide-only [--raw]]  # single cap + GUIDE.md (or raw GUIDE.md only)
node core/cli.mjs radar [--path] [--print --minify] [--raw]               # disk path, SHA-256, or minified source for driver scripts
node core/cli.mjs heal-apply --input heal-event.json                      # ~/.websitegps/overlays/
node core/cli.mjs heal-export [--site <id>] [--promoted-only]             # privacy-checked PR-ready overlay diffs
node core/cli.mjs stats [--site <id>] [--since <days>] [--receipt]        # honest net savings ledger (--record '<json>')
node core/cli.mjs compile --trace ~/.websitegps/traces/site.jsonl --cap-id <cap>
node core/cli.mjs promote --site <domain> --capability <cap> --replay replay.json --write-registry
```

## In-Page `window.__gps` Cheat-Sheet

Inject `core/dom_radar.js` from disk via top-level evaluation (`addInitScript({ path })` / CDP helper; never paste into LLM context; avoid nested `eval` blocked by CSP):

```js
await window.__gps.probeWebMCP();                             // document.modelContext + <form toolname>
window.__gps.resolveLocator(pageLocators.prompt_input);       // -> { found, el, ref, source }; getViewportRect(el) -> { x, y }
window.__gps.audit(locators, { selfHeal: false });            // strict replay (omit selfHeal to 0-token heal)
window.__gps.snapshot({ maxTokens: 800, interactiveOnly: true });
window.__gps.showOverlay();                                   // e0..eN vision fallback (hideOverlay())
window.__gps.netTapStart();                                   // passive fetch/XHR -> netTapDump() shapes
// { withDiff: true } atoms: find, setControlledValue, fillRichParagraphs, selectOption, dispatchMouseSequence, waitVisible, waitGone, waitEnabled, probeFloatingFeedback
window.__gps.setReadOnly(true); const aimed = window.__gps.aim(locators); window.__gps.dispose();
```

Optional slices: `core/env_probe.js` (`cli.mjs env-check --signals signals.json --report`) and `core/human_motion.mjs` (`createMotionDriver`) for native `isTrusted: true` input on `aim()` rects.

## Error Codes & Reference

| Code | Exit | Action |
| :--- | :---: | :--- |
| `ARGUMENT_ERROR` | `2` | Fix CLI flags, input schema, or `--allow-removals=N` |
| `EMPTY_RESULT` | `66` | Unmapped site/element; switch to `light_radar` |
| `AUTH_REQUIRED` | `77` | SSO/login redirect; pause for user login |
| `SECURITY_BLOCK` | `78` | Secret/PII/origin/risk-control block; stop immediately |
| `EVAL_ERROR` | `1` | Inspect `body_head`; fall back if `retry_policy` permits |

Full architecture, 6-strategy ladder (`webmcp_native → page_state → page_fetch → page_bridge → dom_extract → slot_workflow`), formulas, and schemas: [SPEC.md](SPEC.md).
