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
   - `core/radar_loader.mjs`, `core/errors.mjs`: ASI-safe lexical minifier and typed error taxonomy.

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

```js
import { listSites, loadSite, loadSiteGuide, injectDomRadar, isAuthRedirectUrl } from './core/bridge_utils.mjs';

console.log(listSites());                                    // 9 active site IDs
const guide = await loadSiteGuide(null, 'douyin.com/creator');
const site  = await loadSite(null, 'douyin.com/creator');    // domains / auth / dom_hints / pages / locators
const auth  = isAuthRedirectUrl(currentUrl, site);           // pure-memory auth redirect check (exitCode: 77)
await injectDomRadar(page);                                  // top-level CDP inject + opt-in configure(dom_hints)
```

```bash
# Run repository doctor and offline tests
npm run doctor
npm test
```

## License

[MIT](LICENSE)
