---
name: websitegps
description: Battle-tested DOM toolkit and site-quirk map for building, repairing, and running deterministic browser CLI scripts across complex web portals (Shadow DOM, Wujie, ProseMirror, signed-API 406, iframes). Browser-agnostic, model-agnostic, zero runtime dependencies.
---

# WebsiteGPS (`websitegps`)

Battle-tested DOM toolkit (`core/dom_radar.js`, `core/env_probe.js`, `core/human_motion.mjs`) and live-verified site-quirk/locator map (`sites/`) for any browser driver (Playwright, Chrome DevTools MCP, Puppeteer, `agent-browser`, `ego-browser`).

Its real role is helping developers and coding agents **build and repair deterministic browser CLI scripts** that then run at **0 LLM tokens** in daily production.

## When to Use WebsiteGPS (and When Not To)

| Scenario | Action |
| :--- | :--- |
| **One-off simple browsing / quick page check** | Use your bare browser driver directly — skip WebsiteGPS priors. |
| **Ready-made mainstream-site query** | Prefer an existing site CLI catalog (e.g., OpenCLI) if available. |
| **Building or repairing a deterministic script for a mapped portal** | Run `cli.mjs inspect <cap> --guide-only --raw` and `cli.mjs match "<url>" --selectors [--slots <a,b>]` to reuse documented quirks and verified locators; reuse `core/bridge_utils.mjs` (`websitegps/bridge-utils`), `core/dom_radar.js`, `env_probe.js`, and `human_motion.mjs` inside the resulting 0-token CLI script instead of copying bridge boilerplate or hardcoding site selectors. |
| **Mapped `runner.js` / `page_state` / `page_fetch` / `page_bridge` helper** | Load `<site.dir>/capabilities/<cap_id>/runner.js` from disk and invoke `window.__gpsRunners['<site_id>/<cap_id>'][entry](args)` directly inside your driver script. |
| **Unmapped complex page (Shadow DOM / iframes / overlays)** | Inject `core/dom_radar.js` from disk and use `snapshot({ maxTokens: 800, interactiveOnly: true })`, `showOverlay()`, or `netTapStart()` while developing the script. |

## Site Drift 5-Minute Repair SOP

When a downstream deterministic CLI breaks after a portal UI update:

1. **Read known quirks first**: `node core/cli.mjs inspect <site>/<cap> --guide-only --raw` and `node core/cli.mjs match "<url>" --selectors`.
2. **Audit live DOM without masking drift**: inject `core/dom_radar.js` from disk and run `window.__gps.audit(pageLocators, { selfHeal: false })` to see the exact failing slot(s).
3. **Locate replacement safely**: run `window.__gps.snapshot({ maxTokens: 1200, interactiveOnly: true })` (plus `showOverlay()` for visual confirmation or `netTapStart()` for API changes) and capture real fingerprints via `window.__gps.fingerprint(el)`.
4. **Update map before business script**: update `sites/<site>/capabilities/<cap>/GUIDE.md`, `pages/**/*.json` (zero hash classes, zero fabricated fingerprints), and optional `runner.js`.
5. **Verify & sync**: run `npm run validate:registry && npm run matrix:check && npm run doctor && npm test`, commit/push `main`, refresh via Skills Manager, then re-verify the downstream script.

## 6 Non-Negotiable Operational Rules

1. **Read-Only Skill Tree**: Never write inside installed skill paths (`.skills-manager`, `.gemini/config/skills`, `node_modules`). Write runtime state exclusively to `~/.websitegps/` (or `--workspace <dir>`, `0700`/`0600`).
2. **Pure Map Neutrality**: Maps declare factual `modes` (`read`, `draft`, `ready_handoff`, `submit`, `checkpoint`) and W3C WebMCP annotations without a hardcoded `default_mode` — the caller/user decides where to stop.
3. **Post-Verify Gate Before Healing**: Persist heals via `heal-apply` only after `verify.passed === true && verify.outcome === "ok"` AND live identity (`matches.length === 1 && matches[0] === targetEl`).
4. **Never Mask Failures**: Surface typed error codes (`ARGUMENT_ERROR`, `EMPTY_RESULT`, `AUTH_REQUIRED`, `SECURITY_BLOCK`, `EVAL_ERROR` + `body_head`). Emit `outcome: "unknown"` on indeterminate writes and forbid auto-retries (`retry_policy`: `as_is` | `check_first` | `never`).
5. **WebMCP Security Contract**: Probe `document.modelContext` strictly (never `navigator.modelContext`). Fetch tools freshly per call, exclude `debugging: true`, verify `tool.origin === location.origin`, and isolate `untrustedContentHint: true`.
6. **Never Load Raw Radar or Page Maps into LLM Context**: Never pull `core/dom_radar.js` or raw `sites/**/pages/**/*.json` into LLM context through any channel (`read_file`, `cat`, `Get-Content`, or inline tool arguments). Inject `core/dom_radar.js` and page JSON from disk via the browser driver (e.g., Playwright `addInitScript({ path })`, or a local driver script reading from disk and evaluating `src`). On MCP-only drivers without disk-path injection, use `node core/cli.mjs match "<url>" --selectors --slots <names>` or the driver's native accessibility snapshot instead.

## CLI Cheat-Sheet (`node core/cli.mjs --help`)

```bash
node core/cli.mjs list [--site <domain>] [--subapp <name>]                       # 3-tier site/capability catalog
node core/cli.mjs inspect <domain>/<subapp>/<capability> [--guide-only [--raw]]  # read GUIDE.md & capability metadata
node core/cli.mjs match "<url>" --selectors [--slots <a,b>] [--pretty]           # runtime selectors only (drops prose/fingerprints)
node core/cli.mjs match "<url>" [--full] [--include-fingerprints] [--slots <a,b>]
node core/cli.mjs radar [--path] [--print --minify] [--raw]                      # disk path, SHA-256, or minified source for driver scripts
node core/cli.mjs heal-apply --input heal-event.json                             # persist verified heal to ~/.websitegps/overlays/
node core/cli.mjs heal-export [--site <id>] [--promoted-only]                    # privacy-checked PR-ready overlay diffs
node core/cli.mjs env-check --signals signals.json --report                      # evaluate core/env_probe.js signals
node core/cli.mjs compile --trace ~/.websitegps/traces/site.jsonl --cap-id <cap> # optional: distill trace -> draft map
node core/cli.mjs promote --site <domain> --capability <cap> --replay replay.json --write-registry
```

## In-Page `window.__gps` Cheat-Sheet

Inject `core/dom_radar.js` from disk via top-level evaluation (`addInitScript({ path })` / CDP helper; never paste into LLM context; avoid nested `eval` blocked by CSP):

```js
await window.__gps.probeWebMCP();                             // document.modelContext + <form toolname>
window.__gps.resolveLocator(pageLocators.prompt_input);       // -> { found, el, ref, source }; getViewportRect(el) -> { x, y }
window.__gps.audit(locators, { selfHeal: false });            // strict replay (omit selfHeal for local fingerprint self-heal)
window.__gps.snapshot({ maxTokens: 800, interactiveOnly: true });
window.__gps.snapshot({ format: 'indexed_text' });            // ~2KB `@e0 role "label" [state]` table (reuses resolveRef)
await window.__gps.settle({ quietMs: 350, timeoutMs: 5000 }); // MutationObserver quiet waiter (supports root: 'shadow:wujie-app')
window.__gps.showOverlay();                                   // e0..eN vision debug overlay (hideOverlay() to clear)
window.__gps.netTapStart();                                   // passive fetch/XHR -> netTapDump() redacted JSON shapes
// { withDiff: true } atoms: find, setControlledValue, fillRichParagraphs, selectOption, dispatchMouseSequence, waitVisible, waitGone, waitEnabled, probeFloatingFeedback
window.__gps.setReadOnly(true); const aimed = window.__gps.aim(locators); window.__gps.dispose();
```

Optional slices: `core/env_probe.js` (`cli.mjs env-check --signals signals.json --report`) and `core/human_motion.mjs` (`createMotionDriver`) for native `isTrusted: true` input on `aim()` rects.

## Error Codes & Reference

| Code | Exit | Action |
| :--- | :---: | :--- |
| `ARGUMENT_ERROR` | `2` | Fix CLI flags, input schema, or `--allow-removals=N` |
| `EMPTY_RESULT` | `66` | Unmapped site/element; inspect with `dom_radar.js` or bare driver |
| `AUTH_REQUIRED` | `77` | SSO/login redirect; pause for user login |
| `SECURITY_BLOCK` | `78` | Secret/PII/origin/risk-control block; stop immediately |
| `EVAL_ERROR` | `1` | Inspect `body_head`; fall back if `retry_policy` permits |

Full schemas and module specification: [SPEC.md](SPEC.md).
