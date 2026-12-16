---
name: websitegps
description: Pure W3C/CDP browser DOM toolkit (`core/`) and lean dogfooded site selector & pitfall atlas (`sites/`) for building, repairing, and running deterministic 0-token browser CLI scripts across complex web portals (Shadow DOM, Wujie, ProseMirror, iframes). Browser-agnostic, zero runtime dependencies.
---

# WebsiteGPS (`websitegps`)

Pure W3C/CDP DOM toolkit (`core/dom_radar.js`, `core/bridge_utils.mjs`, `core/env_probe.js`, `core/env_guard.mjs`, `core/human_motion.mjs`) plus a lean, production-verified site selector & pitfall atlas (`sites/`) for any browser driver (Playwright, Chrome DevTools MCP, Puppeteer, `ego-browser`).

Its job is helping developers and coding agents **build and repair deterministic browser CLI scripts** that run at **0 LLM tokens** in daily production.

## When to Use WebsiteGPS

| Scenario | Action |
| :--- | :--- |
| **One-off simple browsing** | Use your bare browser driver directly. |
| **Building or repairing a deterministic script for a mapped portal** | Run `node core/cli.mjs inspect <site>/<cap> --guide-only --raw` to read real pitfalls, load maps via `core/bridge_utils.mjs` (`loadSiteBundle`), and reuse `core/dom_radar.js`, `env_probe.js`, `env_guard.mjs`, and `human_motion.mjs`. |
| **Mapped `runner.js` read/extract capability** | Inject `sites/<site>/capabilities/<cap>/runner.js` from disk and invoke `window.__gpsRunners['<site>/<cap>'][entry](args)`. |
| **Debugging an unmapped complex DOM (Shadow DOM / iframes / overlays)** | Inject `core/dom_radar.js` from disk and use `snapshot({ maxTokens: 800, interactiveOnly: true })`, `snapshot({ format: 'indexed_text' })`, `showOverlay()`, `settle()`, or `netTapStart()`. |

## Site Drift 5-Minute Repair SOP

When a downstream deterministic CLI breaks after a portal UI update:

1. **Read known pitfalls first**: `node core/cli.mjs inspect <site>/<cap> --guide-only --raw`.
2. **Audit live DOM deterministically**: inject `core/dom_radar.js` from disk and run `window.__gps.audit(pageLocators)` to pinpoint the exact broken slot(s).
3. **Inspect live DOM**: use `window.__gps.snapshot({ format: 'indexed_text' })`, `showOverlay()`, or `netTapStart()` to identify stable semantic selectors (`data-testid`, `role_name`, `anchored`, `text_bounds`, or hash-free semantic CSS).
4. **Update map first, never patch `core/` for one site**: update `sites/<site>/capabilities/<cap>/GUIDE.md`, `pages/**/*.json` (zero hash classes, zero `fingerprint` bloat), and optional `runner.js`.
5. **Verify & sync**: run `npm run doctor && npm test`, commit/push `main`, sync via Skills Manager, then re-verify the downstream script.

## Non-Negotiable Rules

1. **Pure W3C `core/` Iron Rule**: Never hardcode website domains, UI-framework class names (`semi-`, `weui-`, `ant-`, `el-`, `byte-`, `cdk-`), or heuristic fuzzy self-healing weights in `core/`. Put any UI-library quirk exclusively in `sites/<domain>/site.json#dom_hints` and opt in via `window.__gps.configure(dom_hints)`.
2. **Read-Only Installed Skill Tree**: Never write inside installed skill paths (`.skills-manager`, `.gemini/config/skills`, `node_modules`).
3. **Never Mask Failures**: Surface typed error codes (`ARGUMENT_ERROR` `2`, `EMPTY_RESULT` `66`, `AUTH_REQUIRED` `77`, `SECURITY_BLOCK` `78`, `EVAL_ERROR` `1`). Detect login redirects in pure memory via `isAuthRedirectUrl(url, siteSpec)`.
4. **Never Paste Raw Radar into LLM Context**: Inject `core/dom_radar.js` and `pages/**/*.json` from disk via your browser driver or `core/bridge_utils.mjs`.
5. **Cross-Platform Driver Guardrails**:
   - Reset browser zoom to `100%` before publish flows.
   - Check `rect.inView && rect.bottom <= window.innerHeight` on short Windows DPI viewports before coordinate clicks.
   - Never treat bare `.weui-desktop-dialog` / `[role="dialog"]` as active without verifying computed visibility and non-zero bounding rect.
   - Keep final publish/submit controls optional; honor declared `modes` and checkpoints (`captcha_gate`, `admin_qr_verify_gate`).

## CLI Cheat-Sheet (`node core/cli.mjs --help`)

```bash
node core/cli.mjs list [--site <domain>]
node core/cli.mjs inspect <site/subapp/capability> [--guide-only] [--raw]
node core/cli.mjs radar [--path] [--print] [--minify] [--raw] [--site <id>]
node core/cli.mjs env-check --signals <file> [--site <id>] [--region <auto|cn|global>] [--strict] [--report]
node core/cli.mjs doctor
```

## In-Page `window.__gps` Cheat-Sheet

```js
window.__gps.configure(site.dom_hints);                       // optional site hints (cleared on dispose)
window.__gps.resolveLocator(pageLocators.prompt_input);       // -> { found, el, ref, source, match_level }
window.__gps.audit(locators);                                 // deterministic primary + fallbacks check
window.__gps.aim(locators);                                   // audit + exact viewport rects
window.__gps.snapshot({ maxTokens: 800, interactiveOnly: true });
window.__gps.snapshot({ format: 'indexed_text' });            // ~2KB `@e0 role "label" [state]` table
await window.__gps.settle({ quietMs: 350, timeoutMs: 5000 }); // MutationObserver quiet waiter
window.__gps.showOverlay();                                   // e0..eN visual overlay (hideOverlay() to clear)
window.__gps.netTapStart();                                   // passive fetch/XHR -> netTapDump() redacted shapes
// Interaction atoms: setControlledValue, fillRichParagraphs, selectOption, dispatchMouseSequence,
//                    waitVisible, waitGone, waitEnabled, probeFloatingFeedback
window.__gps.setReadOnly(true);
window.__gps.dispose();                                       // cleans overlay, netTap, settles, refs & dom_hints
```
