# WebsiteGPS — Repository Agent Instructions

Battle-tested, zero-runtime-dependency DOM toolkit & high-value portal site-quirk map for building, repairing, and running deterministic browser CLI scripts (Node `>= 20`, ESM).

> **Project SSOT**: Read [SSOT.md](SSOT.md) first for positioning, downstream production compatibility boundaries, Tier A/B/C module classification (including frozen legacy modules), and maintenance rules.

## Directory Layout

- `SSOT.md` — **Project Positioning, Asset Tiering & Maintenance SSOT** (authoritative source for what to invest in, what is frozen, downstream compatibility contracts, and event-driven maintenance SOP).
- `SPEC.md` — Technical protocol specification (`v1.1` schemas, 4 locator primitives, `dom_radar.js` contract, self-healing math, optional env/motion slices, W3C WebMCP contract, 5 typed error codes; subordinate to `SSOT.md` on product scope).
- `SKILL.md` — Top-level agent skill entrypoint (when-to-use decision table, CLI & `window.__gps` cheat-sheets, read-only workspace rules).
- `schemas/` — 4 strict JSON Schema Draft 2020-12 files (`site`, `page`, `locators`, `capability`; `v: 1`, `additionalProperties: false`).
- `core/` — Zero-dependency runtime modules:
  - `dom_radar.js` & `radar_loader.mjs` — Pure W3C browser-standard IIFE (non-enumerable `window.__gps` + opt-in `configure(domHints)` + `dispose()`): zero hardcoded UI-library classes (optional vendor hints loaded per-site via `site.json#dom_hints`), DOM Clobbering guard, multi-root Shadow DOM / `<slot>` / iframe traversal, 4 locator primitives, 0-token fingerprint self-healing, coordinate aiming (`aim()` + opt-in `setReadOnly()`), tiered `maxTokens` snapshot, action-coupled `{ withDiff: true }` atoms (`setControlledValue`, `fillRichParagraphs`, `selectOption`, `dispatchMouseSequence`, `waitVisible`, `waitGone`, `waitEnabled`, `probeFloatingFeedback`), W3C `document.modelContext` + declarative `<form toolname>` probe; `radar_loader.mjs` provides disk-path loading, SHA-256 hashing, ASI-safe lexical minification, and optional `domHints` auto-configuration suffix.
  - `env_probe.js` & `env_guard.mjs` — Optional zero-DOM-mutation, zero-window-footprint read-only environment & automation-exposure diagnostic probe + site-metadata-driven (`expectedRegion` / `locale_region` / `registry`) cross-platform risk evaluator (`clean` / `warn` / `critical`) and report formatter (zero hardcoded domain lists).
  - `human_motion.mjs` — Optional zero-dependency, driver-agnostic behavioral motion & cadence slice (Fitts' Law Bezier pointer arcs, overshoot, natural rect target sampling, cross-OS whole-notch wheel physics, CHI 2018 keystrokes & CJK IME phrase chunking, stateful `createMotionDriver` adapter).
  - `bridge_utils.mjs` — Thin, zero-dependency, browser-driver-agnostic read-only bridge toolkit (`websitegps/bridge-utils`): skill home discovery, symlink/traversal-safe asset loading, generic `loadSiteBundle()`, exit-77 `AUTH_REQUIRED` URL matching, URL/log redaction, top-level CDP script injection, and `createCdpMotionAdapter()`.
  - `matcher.mjs` — O(1) `eTLD+1` site/subapp router, locale route stripper, `URLPattern` matcher, `auth_redirect_hosts` detector, shared & workspace overlay merger.
  - `healer.mjs` — Post-verify write-back state machine, `%var%` stripping, probation → 2-hit consensus promotion, capped `rejected[]`, atomic temp-rename writes & symlink-safe path containment (`~/.websitegps/`, `0700`/`0600`), fail-closed `heal-export` PR diff exporter.
  - `trace.mjs` & `compiler.mjs` — Private JSONL trace format, Lean Path noise stripper, two-pass URL templatizer, boundary-scoped `(\d+)` generalization, frozen-snapshot atomic patching + rollback, `draft → verified` zero-recovery promotion gate (stamps optional `last_verified_at`).
  - `validator.mjs` & `schema_engine.mjs` — Zero-dependency Draft 2020-12 validator, hash-class linter, `runner.js` syntax + `depends_on`/`trigger_locator`/`guide` integrity checks, fail-closed PII/secret/abuse scanner, `--allow-removals=N` gate, atomic 3-tier `sites/registry.json` compiler.
  - `stats.mjs`, `errors.mjs`, `cli.mjs` — Local `0700`/`0600` honest Token Savings Ledger & receipt (`stats_v: 2`, ok-scoped gross savings, wasted/net tracking, legacy overrun recovery), 5 typed error codes (`ARGUMENT_ERROR`, `EMPTY_RESULT`, `AUTH_REQUIRED`, `SECURITY_BLOCK`, `EVAL_ERROR`), compact-by-default CLI (`list | match [--selectors] [--slots <a,b>] [--full] [--include-fingerprints] [--pretty] | inspect [--guide-only [--raw]] | radar [--path|--print --minify [--site <site_id>]] [--raw] | heal-apply | heal-export | compile | promote | validate | doctor | stats [--site] [--since] | env-check`).
- `sites/` — Production site maps organized by real `eTLD+1` root domain (multi-app split vs flat) + auto-compiled `sites/registry.json`.
- `scripts/` — `benchmark.mjs` (reproducible offline micro-benchmark & CI gates), `generate-matrix.mjs` (`README.md` / `README.en.md` matrix sync & drift check), `build-skill-bundle.mjs`, and `run-tests.mjs` (cross-platform Node 20/22 test discovery runner).
- `tests/` — Offline test suites (`node --test`, `happy-dom` devDependency only) + `tests/fixtures/`.

## Verification Commands

```bash
npm test                    # Run all offline test suites
npm run validate            # Fail-closed schema, security, hash-class, and removal-gate check
npm run validate:registry   # Validate and recompile sites/registry.json
npm run doctor              # Full environment, schema, registry-sync, and workspace diagnostics
npm run matrix:sync         # Sync site coverage tables in README.md and README.en.md
npm run matrix:check        # Fail if README matrices drift from sites/registry.json
npm run benchmark           # Print reproducible offline micro-benchmark report & receipt
npm run benchmark:ci        # Enforce >=85% compression, >=85% healing, 0% mis-click gates
npm run skill:bundle        # Build verified read-only skill bundle under .cache/skill-bundle
```

## Hard Constraints

1. **Zero Runtime Dependencies**: Keep `package.json` `dependencies` absent (`happy-dom` stays `devDependencies`-only). `core/dom_radar.js` must remain a single dependency-free browser JS file.
2. **Read-Only Installed Skill Discipline**: Runtime overlays, traces, compiled drafts, and stats ledgers write exclusively to `~/.websitegps/` (or explicit non-protected `--workspace` / `--out-dir`) with `0700`/`0600` permissions.
3. **Fail-Closed Privacy & Security**: Never commit credentials, cookies, tokens, PII, personal paths, CAPTCHA-bypass logic, or hashed bundler CSS classes into `sites/`. Always run `npm run validate:registry && npm run matrix:sync && npm run doctor && npm test` after changing site maps.
4. **Three-Artifact Separation & Honest Lifecycle**: Site capabilities strictly separate `GUIDE.md`, declarative `*.json`, and optional pure browser-native `runner.js`. Cold-start maps stay `status: "draft"` (`verify_count: 0`) until promoted via live zero-recovery replay; never hand-fabricate or reverse-engineer `fingerprint` objects from `primary` selectors, and keep `inputSchema.properties` strictly aligned with real mapped locators or runner parameters.
5. **W3C WebMCP & GPS Neutrality**: Probe `document.modelContext` strictly (never `navigator.modelContext`). Capabilities use neutral action IDs, expose factual `modes`, `annotations.consequentialHint`, `checkpoints`, and `retry_policy`, keep terminal buttons in `slots.optional`, and omit hardcoded `default_mode` — the caller/user decides which steps to execute and where to stop; emit `outcome: "unknown"` on indeterminate post-dispatch errors.
6. **Respect Tier C Freeze & Downstream Compatibility (`SSOT.md`)**: Never break Tier A production contracts (`core/dom_radar.js`, `env_probe.js`, `env_guard.mjs`, `human_motion.mjs`, `bridge_utils.mjs`, `matcher.mjs`, `cli.mjs`, `errors.mjs`, `stats.mjs`, `sites/**`). Do NOT add new features to frozen Tier C modules (`core/compiler.mjs`, `core/trace.mjs`, `core/healer.mjs`, `core/stats.mjs`, `scripts/benchmark.mjs`) or expand Tier 2/3 public/draft sites without an explicit real workflow need.
7. **Core Anti-Regression & `O(1)`/`O(N)` Strategy Isolation Redlines**:
   - **Locate Universally, Mutate Safely (`O(1)` Core Freeze vs. `O(N)` Site Quirks)**: `core/dom_radar.js` only maintains a strictly capped `O(1)` set of browser-level physical primitives (e.g., `fillRichParagraphs` strategies are capped strictly at `dom` and `execCommand`, with unpinned default `auto` smoothly falling back from `execCommand` `verify_mismatch` to `dom`). Once battle-tested, a named primitive's default behavior is a **frozen contract**: **NEVER alter an existing core default to accommodate Site B in a way that can regress Site A**, and **NEVER add site-named or framework-specific options into `core/`**. Bind verified sites explicitly via `fill_strategy` (`"dom"` | `"execCommand"`, strictly whitelisted in `schemas/locators.schema.json`), and keep all `O(N)` site-growing interaction quirks (e.g. pressing `Escape` to dismiss popovers, hashtag chip selection, modal ordering, cover crop confirmation) strictly inside per-site `GUIDE.md` or downstream business drivers.
   - **Complete `{ ok: false }` Diagnostic Contract**: Every `{ ok: false }` return in `core/dom_radar.js` and `core/bridge_utils.mjs` MUST include a human/machine-readable `error` field (matching `reason` or more specific) — never return `reason` alone without `error` (which causes downstream logs to print `unknown`).
   - **Core Purity Gate (`tests/core_purity.test.mjs`)**: `core/` MUST remain 100% pure W3C & site-agnostic — zero hardcoded website domains (sole documented DNS suffix exception: `'qq.com'` in `core/matcher.mjs`) and zero vendor UI component library class names. Declare site-specific `locale_region`, `multi_locale`, and optional `dom_hints` (`overlay_containers`, `aria_hidden_visible_wrappers`, `disabled_classes`, `feedback_classes`, `hash_class_prefixes`) exclusively in `sites/<domain>/site.json`, forwarded at runtime via `window.__gps.configure(dom_hints)` (auto-cleared on `dispose()`). Standard W3C sites omit `dom_hints` and run zero-config.
   - **Mandatory Real-Browser Reminder After `core/` Changes**: Offline `happy-dom` unit tests are only the floor. Whenever `core/dom_radar.js` or `core/bridge_utils.mjs` is modified, the handoff/wrap-up summary MUST explicitly remind the operator to smoke-test at least one real downstream browser workflow (e.g. Fanqie short-story draft or `zimeiti --mode ready`) against a live session.
