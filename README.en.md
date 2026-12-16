# WebsiteGPS

> **100% Site-Agnostic Pure W3C / CDP Browser DOM Toolkit (`core/`) + Flat 9×2 Static Site Selector & Pitfall Atlas (`sites/`)**  
> Zero runtime dependencies · Browser-driver-agnostic · Built for deterministic 0-token browser automation scripts

[中文 README](README.md) · [Project SSOT](SSOT.md) · [Agent Skill Guide](SKILL.md) · [Install Guide](INSTALL.md) · [Contributing](CONTRIBUTING.md)

---

## What WebsiteGPS Is — and Is Not

### What It Is
1. **`core/` (7 zero-dependency pure library modules)**: A strictly site-agnostic, framework-agnostic, browser-driver-agnostic W3C/CDP toolkit solving the hard recurring mechanics of modern web automation — piercing open Shadow DOM / `<slot>` / same-origin `<iframe>`, exact viewport coordinate math, DOM Clobbering defense, controlled input & rich-text editing, human-like pointer/wheel/CJK IME pacing, read-only environment diagnostics, and in-page DOM/network inspection.
2. **`sites/` (9 × 2 = 18 static files, ZERO `.js` files)**: Production-verified static selector & pitfall atlases for 9 actively dogfooded portals. Every site leaf contains strictly two files:
   - `GUIDE.md`: merged real-world pitfalls (UI library quirks, DPI clipping, dialog/captcha guardrails, API gotchas);
   - `selectors.json`: compact `domains`, `auth`, `dom_hints`, `shared_locators`, `pages` locators, and `rejected` negative guardrails.

### What It Is **Not**
- **Not a browser driver**: It does not bundle Playwright, Puppeteer, or Chrome launch logic — inject `core/dom_radar.js` through whichever driver your scripts already use.
- **Not a "universal AI explorer" or fuzzy self-healing framework**: Heuristic self-healing scoring, WebMCP probing, telemetry/stats, and CLI wrappers have been permanently removed. Business exploration workflows differ per site and belong in downstream task logic, not inside a shared core.
- **Not a home for business scripts**: Publishing, scraping, and domain-specific extraction scripts live in their owning repositories and run at **0 LLM tokens** in daily production; when a portal redesigns its UI, use `core/dom_radar.js` to pinpoint broken slots and update the corresponding static files under `sites/<domain>/`.

---

## Core Anti-Coupling Iron Rules

Enforced permanently in CI by [`tests/core_purity.test.mjs`](tests/core_purity.test.mjs) and [`tests/sites_integrity.test.mjs`](tests/sites_integrity.test.mjs):

1. **Never patch `core/` for a single website**: Zero website domains (zero exceptions), zero vendor UI-framework class names (`semi-`, `weui-`, `ant-`, `el-`, `byte-`, `arco-`, `mui-`, `cdk-`, etc.), and zero heuristic fuzzy self-healing weights — eliminating "fix Site A, break Site B" regressions.
2. **Keep all site quirks data-driven in `sites/`**: Any UI-library quirk is declared exclusively in optional `sites/<siteId>/selectors.json#dom_hints`, opted in via `window.__gps.configure(dom_hints)`, and cleanly reset to pure W3C defaults on `dispose()`.
3. **Keep `sites/` 100% static and lean**: Every active site leaf contains ONLY `GUIDE.md` + `selectors.json` — zero `.js`/`.mjs` files, zero hashed bundler CSS classes, zero `fingerprint`/`description`/`hits`/`status` bloat, and zero secrets, cookies, or local paths.

---

## Architecture Overview

### `core/` (7 pure library modules, Node `>= 20` ESM, zero runtime dependencies)

| Module | Responsibility |
| :--- | :--- |
| [`core/dom_radar.js`](core/dom_radar.js) | Single-file, dependency-free in-page radar mounted non-enumerably at `window.__gps`: prototype-safe `domGet`/`domCall`, multi-root traversal (Document + open ShadowRoot + `<slot>` + same-origin `<iframe>`) with exact viewport geometry, 4 deterministic locator primitives (`css`, `role_name`, `anchored`, `text_bounds`), `audit()`/`aim()`, compact `snapshot` (including `indexed_text`)/`find`, orthogonal interaction atoms (`setControlledValue`, `fillRichParagraphs`, `selectOption`, `dispatchMouseSequence`, `waitVisible`, `waitGone`, `waitEnabled`, `settle`, `probeFloatingFeedback`), visual ref overlay (`showOverlay`/`hideOverlay`), and passive network tap (`netTapStart`/`netTapDump`/`inferShape`). |
| [`core/bridge_utils.mjs`](core/bridge_utils.mjs) | Read-only Node ESM bridge: `resolveWebsiteGpsHome`, `listSites`, `loadSite`, `loadSiteGuide`, `collectPageLocators`, `extractRejectedSelectors`, pure-memory `isAuthRedirectUrl` (exact exit code `77`), traversal-safe asset loaders, top-level CDP script injection (`injectDomRadar`/`injectScriptSource`), `waitForDomSettle`, `runPageEnvCheck`, `createCdpMotionAdapter`, and sensitive URL/log redaction. |
| [`core/env_probe.js`](core/env_probe.js) & [`core/env_guard.mjs`](core/env_guard.mjs) | Zero-DOM-mutation, zero-window-footprint read-only environment probe & risk evaluator. |
| [`core/human_motion.mjs`](core/human_motion.mjs) | Bezier pointer arcs, cross-OS wheel notches, and keystroke / CJK IME pacing planner. |
| [`core/radar_loader.mjs`](core/radar_loader.mjs) | Disk-path loader, SHA-256 hashing, ASI-safe lexical minifier, and `dom_hints` configure builder. |
| [`core/errors.mjs`](core/errors.mjs) | 5 typed error codes (`ARGUMENT_ERROR` `2`, `EMPTY_RESULT` `66`, `AUTH_REQUIRED` `77`, `SECURITY_BLOCK` `78`, `EVAL_ERROR` `1`). |

### `sites/` (9 production-verified portals × 2 static files = 18 files)

| Site / Subapp | Pages | Notes |
| :--- | :--- | :--- |
| [`bilibili.com/member`](sites/bilibili.com/member) | `video_upload`, `home`, `content_manage` | Bilibili Creator Center |
| [`douyin.com/creator`](sites/douyin.com/creator) | `upload_publish`, `home`, `content_manage`, `arithmetic_index` | Douyin Creator Studio |
| [`fanqienovel.com/writer`](sites/fanqienovel.com/writer) | `publish_short`, `short_manage`, `short_sign`, `inspiration_hot_stories`, `short_data`, `short_income` | Fanqie Novel Writer Portal |
| [`google.com/flow`](sites/google.com/flow) | `project_canvas`, `asset_edit` | Google Flow |
| [`letsign.com`](sites/letsign.com) | `contract_sign` | Letsign Contract Signing |
| [`qq.com/mail`](sites/qq.com/mail) | `home`, `compose`, `drafts_list` | QQ Mail Web (large attachments) |
| [`weixin.qq.com/channels`](sites/weixin.qq.com/channels) | `post_create`, `draft_list`, `platform_home`, `statistic_post` | WeChat Channels (`shadow:wujie-app`) |
| [`weixin.qq.com/mp`](sites/weixin.qq.com/mp) | `mp_home`, `article_editor`, `draft_box`, `appmsg_analysis` | WeChat Official Accounts |
| [`xiaohongshu.com/creator`](sites/xiaohongshu.com/creator) | `publish_note`, `creator_home`, `data_analysis`, `inspiration`, `events` | Xiaohongshu Creator Platform |

---

## Quick Start

### Load from Node.js (ESM)

```js
import {
  listSites,
  loadSite,
  loadSiteGuide,
  injectDomRadar,
  isAuthRedirectUrl,
} from './core/bridge_utils.mjs';

console.log(listSites());                                    // 9 active site IDs
const guide = await loadSiteGuide(null, 'douyin.com/creator');
const site  = await loadSite(null, 'douyin.com/creator');    // domains / auth / dom_hints / pages / locators
const auth  = isAuthRedirectUrl(currentUrl, site);           // pure-memory auth redirect check (exitCode: 77)
await injectDomRadar(page);                                  // top-level CDP inject + opt-in configure(dom_hints)
```

### In-Page Inspection & Drift Debugging (after injecting `core/dom_radar.js`)

```js
window.__gps.audit(site.pages.upload_publish.locators);      // verify every locator slot deterministically
window.__gps.snapshot({ format: 'indexed_text' });           // ~2KB Shadow/iframe-aware interactive table
window.__gps.find('Publish');                                // search by text/role/primitive with viewport rect
window.__gps.showOverlay();                                  // visual e0..eN overlay (hideOverlay() to clear)
window.__gps.netTapStart();                                  // passive fetch/XHR -> netTapDump() redacted shapes
```

### Local Verification & Skill Bundle

```bash
npm ci                # dev-only happy-dom for offline tests
npm run doctor        # verify 7 core library files, 9x2 static sites, zero hash-class/secret leaks
npm test              # full offline test suite including core_purity & sites_integrity gates
npm run skill:bundle  # build a clean read-only bundle under .cache/skill-bundle/
```

## License

[MIT](LICENSE)
