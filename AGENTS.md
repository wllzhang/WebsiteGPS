# WebsiteGPS — Repository Agent Instructions

Pure W3C/CDP browser DOM toolkit (`core/`) and lean dogfooded site selector & pitfall atlas (`sites/`). Zero runtime dependencies, Node `>= 20`, ESM.

> Read [SSOT.md](SSOT.md) first for architecture boundaries and maintenance discipline.

## Directory Layout

- `core/` — 8 zero-dependency, 100% website-agnostic modules:
  - `dom_radar.js` — Single-file browser IIFE mounted non-enumerably at `window.__gps`: prototype-safe `domGet`/`domCall`, multi-root Shadow DOM / `<slot>` / same-origin `<iframe>` traversal, 4 deterministic locator primitives (`css`, `role_name`, `anchored`, `text_bounds`), deterministic `audit()`/`aim()`, tiered `snapshot` (incl. `indexed_text`)/`diff`/`find`, orthogonal interaction atoms (`setControlledValue`, `fillRichParagraphs`, `selectOption`, `dispatchMouseSequence`, `waitVisible`, `waitGone`, `waitEnabled`, `settle`, `probeFloatingFeedback`), `showOverlay`/`hideOverlay`, `netTapStart`/`netTapStop`/`netTapDump`/`inferShape`, opt-in `configure(domHints)` & `dispose()`.
  - `bridge_utils.mjs` — Read-only shared bridge (`resolveWebsiteGpsHome`, traversal-safe loaders, `loadSiteBundle`, pure-memory `isAuthRedirectUrl`, URL/log redaction, top-level CDP injection, `waitForDomSettle`, `runPageEnvCheck`, `createCdpMotionAdapter`).
  - `radar_loader.mjs` — Disk-path loader, SHA-256 hashing, ASI-safe JS minifier, `domHints` auto-configure helper.
  - `env_probe.js` & `env_guard.mjs` — Read-only zero-DOM-mutation environment probe and risk evaluator.
  - `human_motion.mjs` — Bezier pointer arcs, cross-OS wheel notches, keystroke & CJK IME pacing.
  - `errors.mjs` — 5 typed error codes (`ARGUMENT_ERROR`, `EMPTY_RESULT`, `AUTH_REQUIRED`, `SECURITY_BLOCK`, `EVAL_ERROR`).
  - `cli.mjs` — Minimal CLI (`list | inspect | radar | env-check | doctor | --help`).
- `sites/` — 13 active dogfooded site/subapp directories (`site.json`, `GUIDE.md`, lean `capability.json`, fingerprint-free `pages/**/*.json`, active `runner.js`).
- `scripts/` — `run-tests.mjs` and `build-skill-bundle.mjs`.
- `tests/` — Offline test suites (`node --test`, `happy-dom` devDependency only), anchored by permanent gate `tests/core_purity.test.mjs`.

## Verification Commands

```bash
npm run doctor        # Fast health check: core files, active site JSONs, zero fingerprints/hash-classes/secrets
npm test              # Full offline test suite (includes core_purity permanent gate)
npm run skill:bundle  # Build read-only skill bundle under .cache/skill-bundle
```

## Hard Constraints

1. **Zero Runtime Dependencies**: Keep `package.json` `dependencies` absent (`happy-dom` is `devDependencies`-only).
2. **Strict `core/` Purity (Permanent CI Gate `tests/core_purity.test.mjs`)**:
   - **NEVER** hardcode any website domain in `core/` (0 exceptions).
   - **NEVER** hardcode any UI-framework class name (`semi-`, `weui-`, `ant-`, `el-`, `byte-`, `arco-`, `mui-`, `cdk-`, etc.) in `core/`.
   - **NEVER** reintroduce heuristic fuzzy self-healing weights (`fingerprint`, `scoreCandidate`, `selfHeal*`) or WebMCP bloat into `core/`.
   - **NEVER** alter an existing `core/` primitive default to patch Site B in a way that can regress Site A; isolate site differences via `sites/<domain>/site.json#dom_hints` or explicit `fill_strategy`.
3. **Complete `{ ok: false }` Diagnostic Contract**: Every `{ ok: false }` return in `core/dom_radar.js` and `core/bridge_utils.mjs` MUST include a machine/human-readable `error` field.
4. **Lean `sites/` Discipline**: Zero `fingerprint` / `verify_count` / `probation` bloat, zero hashed bundler CSS classes, zero secrets/cookies/tokens/local paths, zero zombie sites without production consumers.
5. **Mandatory Real-Browser Reminder After `core/` Changes**: Whenever `core/dom_radar.js` or `core/bridge_utils.mjs` changes, remind the operator in the wrap-up to smoke-test at least one real downstream browser workflow against a live session.
