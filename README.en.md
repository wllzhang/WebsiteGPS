# WebsiteGPS

> **100% Site-Agnostic Pure W3C/CDP Browser DOM Toolkit (`core/`) + Flat 9×2 Static Site Selector & Pitfall Atlas (`sites/`)**  
> Zero runtime dependencies · Browser-driver-agnostic · Built for deterministic 0-token browser CLI scripts

[中文 README](README.md) · [Project SSOT](SSOT.md) · [Agent Skill Guide](SKILL.md) · [Install Guide](INSTALL.md)

---

## What WebsiteGPS Is

WebsiteGPS is split into two strictly decoupled layers:

1. **`core/` — 100% Pure W3C / CDP Browser Toolkit (Zero site coupling, zero framework coupling)**
   - `core/dom_radar.js`: Single-file, dependency-free in-page radar mounted non-enumerably at `window.__gps` — prototype-safe `domGet`/`domCall`, multi-root traversal (Document + open ShadowRoot + `<slot>` + same-origin `<iframe>`) with exact viewport geometry, 4 deterministic locator primitives (`css`, `role_name`, `anchored`, `text_bounds`), `audit()`/`aim()`, compact `snapshot` (including `indexed_text`)/`find`, orthogonal zero-magic interaction atoms (`setControlledValue`, `fillRichParagraphs`, `selectOption`, `dispatchMouseSequence`, `waitVisible`, `waitGone`, `waitEnabled`, `settle`, `probeFloatingFeedback`), visual ref overlay (`showOverlay`/`hideOverlay`), and passive network tap (`netTapStart`/`netTapDump`/`inferShape`).
   - `core/bridge_utils.mjs`: Zero-dependency read-only bridge layer (`loadSite`, `loadSiteGuide`, `listSites`, pure-memory `isAuthRedirectUrl` with exact exit-77 auth detection, traversal-safe asset loaders, top-level CDP script injection `injectDomRadar` / `injectScriptSource`, native `createCdpMotionAdapter`, and sensitive URL/log redaction).
   - `core/env_probe.js` & `core/env_guard.mjs`: Zero-DOM-mutation, zero-window-footprint environment risk probe & evaluator.
   - `core/human_motion.mjs`: Bezier pointer arcs, cross-OS wheel notches, and keystroke / CJK IME pacing.
   - `core/radar_loader.mjs`, `core/errors.mjs`, `core/cli.mjs`: ASI-safe lexical minifier, typed error taxonomy, and minimal CLI.

2. **`sites/` — 9 Production-Verified Flat Static Site Atlases (9 × 2 = 18 files, ZERO `.js` files)**
   - Each site leaf contains ONLY `GUIDE.md` (merged real-world pitfalls) and `selectors.json` (`domains`, `auth`, `dom_hints`, `shared_locators`, and `pages` with `primary` + unwrapped `fallbacks` + `rejected` guardrails — zero `fingerprint`/`description`/`hits`/`status` bloat).

---

## Core Anti-Coupling Iron Rules

Enforced permanently in CI by [`tests/core_purity.test.mjs`](tests/core_purity.test.mjs):

1. **Never patch `core/` for a single website**: Zero website domains (zero exceptions), zero UI-framework class names (`semi-`, `weui-`, `ant-`, `el-`, `byte-`, `cdk-`, etc.), and zero heuristic fuzzy self-healing weights.
2. **Keep all site quirks data-driven in `sites/`**: Any UI-library quirk lives strictly in optional `sites/<domain>/selectors.json#dom_hints`, opted in via `window.__gps.configure(dom_hints)` and reset cleanly on `dispose()`.
3. **Keep `sites/` 100% static data**: Business/extraction scripts live in downstream repos; `sites/` stores only `GUIDE.md` + `selectors.json` for actively dogfooded portals.

---

## Quick Start

```bash
# List the 9 active sites and their pages
node core/cli.mjs list

# Read a site's merged pitfall guide
node core/cli.mjs guide douyin.com/creator --raw

# Read a site's or page's selectors.json
node core/cli.mjs selectors douyin.com/creator --page upload_publish --raw

# Locate or print minified dom_radar.js (with optional site dom_hints)
node core/cli.mjs radar --path --raw
node core/cli.mjs radar --print --minify --site google.com/flow

# Evaluate browser environment probe signals
node core/cli.mjs env-check --signals signals.json --report

# Run repository doctor and offline tests
npm run doctor
npm test
```

## License

[MIT](LICENSE)
