# WebsiteGPS — Repository Agent Instructions

Pure W3C/CDP browser DOM toolkit (`core/`) and flat 9×2 static site selector & pitfall atlas (`sites/`). Zero runtime dependencies, Node `>= 20`, ESM.

> Read [SSOT.md](SSOT.md) first for architecture boundaries and maintenance discipline.

## Directory Layout

- `core/` — 8 zero-dependency, 100% website-agnostic modules:
  - `dom_radar.js` — Single-file browser IIFE mounted non-enumerably at `window.__gps`: prototype-safe `domGet`/`domCall`, multi-root Shadow DOM / `<slot>` / same-origin `<iframe>` traversal, 4 deterministic locator primitives (`css`, `role_name`, `anchored`, `text_bounds`), deterministic `audit()`/`aim()`, compact `snapshot` (JSON + `indexed_text`)/`find`, orthogonal interaction atoms (`setControlledValue`, `fillRichParagraphs`, `selectOption`, `dispatchMouseSequence`, `waitVisible`, `waitGone`, `waitEnabled`, `settle`, `probeFloatingFeedback`), `showOverlay`/`hideOverlay`, `netTapStart`/`netTapStop`/`netTapDump`/`inferShape`, opt-in `configure(domHints)` & `dispose()`.
  - `bridge_utils.mjs` — Minimal read-only bridge (`resolveWebsiteGpsHome`, `listSites`, `loadSite`, `loadSiteGuide`, `collectPageLocators`, `extractRejectedSelectors`, pure-memory `isAuthRedirectUrl`, URL/log redaction, `evalTopLevelScript`, `injectDomRadar`, `injectScriptSource`, `waitForDomSettle`, `runPageEnvCheck`, `createCdpMotionAdapter`, `loadWebsiteGpsCore`).
  - `radar_loader.mjs` — Disk-path loader, SHA-256 hashing, ASI-safe JS minifier, `dom_hints` loader/configure helper.
  - `env_probe.js` & `env_guard.mjs` — Read-only zero-DOM-mutation environment probe and risk evaluator.
  - `human_motion.mjs` — Bezier pointer arcs, cross-OS wheel notches, keystroke & CJK IME pacing.
  - `errors.mjs` — 5 typed error codes (`ARGUMENT_ERROR`, `EMPTY_RESULT`, `AUTH_REQUIRED`, `SECURITY_BLOCK`, `EVAL_ERROR`).
  - `cli.mjs` — Minimal CLI (`list | guide | selectors | radar | env-check | doctor | --help`).
- `sites/` — Exactly 9 active production site leaves × 2 static files = 18 files (`GUIDE.md` + `selectors.json`), ZERO `.js` files.
- `scripts/` — `run-tests.mjs` and `build-skill-bundle.mjs`.
- `tests/` — Offline test suites (`node --test`, `happy-dom` devDependency only), anchored by permanent gates `tests/core_purity.test.mjs` and `tests/sites_integrity.test.mjs`.

## Verification Commands

```bash
npm run doctor        # Fast health check: core files, 9x2 static sites, zero JS/bloat/hash-classes/secrets
npm test              # Full offline test suite (includes core_purity & sites_integrity gates)
npm run skill:bundle  # Build read-only skill bundle under .cache/skill-bundle
```

## Hard Constraints

1. **Zero Runtime Dependencies**: Keep `package.json` `dependencies` absent (`happy-dom` is `devDependencies`-only).
2. **Strict `core/` Purity (Permanent CI Gate `tests/core_purity.test.mjs`)**:
   - **NEVER** hardcode any website domain in `core/` (0 exceptions).
   - **NEVER** hardcode any UI-framework class name (`semi-`, `weui-`, `ant-`, `el-`, `byte-`, `arco-`, `mui-`, `cdk-`, etc.) in `core/`.
   - **NEVER** reintroduce heuristic fuzzy self-healing weights (`fingerprint`, `scoreCandidate`, `selfHeal*`) or WebMCP bloat into `core/`.
   - **NEVER** alter an existing `core/` primitive default to patch Site B in a way that can regress Site A; isolate site differences via `sites/<siteId>/selectors.json#dom_hints` or explicit `fill_strategy`.
3. **Complete `{ ok: false }` Diagnostic Contract**: Every `{ ok: false }` return in `core/dom_radar.js` and `core/bridge_utils.mjs` MUST include a machine/human-readable `error` field.
4. **Static 9×2 `sites/` Discipline**: Exactly `GUIDE.md` + `selectors.json` per site leaf, zero `.js` files, zero `fingerprint`/`description`/`hits`/`status`/`verify_count`/`probation`/`allow_methods` bloat, zero hashed bundler CSS classes, zero secrets/cookies/tokens/local paths.
5. **Mandatory Real-Browser Reminder After `core/` Changes**: Whenever `core/dom_radar.js` or `core/bridge_utils.mjs` changes, remind the operator in the wrap-up to smoke-test at least one real downstream browser workflow against a live session.
