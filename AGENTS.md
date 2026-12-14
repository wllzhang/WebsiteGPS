# WebsiteGPS — Repository Agent Instructions

Browser-agnostic, model-agnostic GPS navigation and self-healing capability priors for AI browser agents (Node `>= 20`, ESM, zero runtime dependencies).

## Directory Layout

- `SPEC.md` — Active v1.1 single source of truth (5-layer architecture, GPS neutrality, 6-strategy ladder, DOM radar contract, dual-mode Dynamic Denominator self-healing formula, optional env/motion slices, W3C WebMCP contract, 5 typed error codes).
- `SKILL.md` — Top-level agent skill entrypoint (progressive disclosure workflow, browser-neutral `dom_radar.js` usage, safety & read-only workspace rules).
- `schemas/` — 4 strict JSON Schema Draft 2020-12 files (`site`, `page`, `locators`, `capability`; `v: 1`, `additionalProperties: false`).
- `core/` — Zero-dependency runtime modules:
  - `dom_radar.js` — Pure browser-standard IIFE (non-enumerable `window.__gps` + `dispose()`): DOM Clobbering guard, multi-root Shadow DOM / `<slot>` / iframe traversal, 4 locator primitives, 0-token fingerprint self-healing, coordinate aiming (`aim()` + opt-in `setReadOnly()`), tiered `maxTokens` snapshot, action-coupled `{ withDiff: true }` atoms, W3C `document.modelContext` + declarative `<form toolname>` probe.
  - `env_probe.js` & `env_guard.mjs` — Optional zero-DOM-mutation, zero-window-footprint read-only environment & automation-exposure diagnostic probe + cross-platform risk evaluator (`clean` / `warn` / `critical`) and report formatter.
  - `human_motion.mjs` — Optional zero-dependency, driver-agnostic behavioral motion & cadence slice (Fitts' Law Bezier pointer arcs, overshoot, natural rect target sampling, cross-OS whole-notch wheel physics, CHI 2018 keystrokes & CJK IME phrase chunking, stateful `createMotionDriver` adapter).
  - `matcher.mjs` — O(1) `eTLD+1` site/subapp router, locale route stripper, `URLPattern` matcher, `auth_redirect_hosts` detector, shared & workspace overlay merger.
  - `healer.mjs` — Post-verify write-back state machine, `%var%` stripping, probation → 2-hit consensus promotion, capped `rejected[]`, read-only skill path guard (`~/.websitegps/`, `0700`/`0600`).
  - `trace.mjs` & `compiler.mjs` — Private JSONL trace format, Lean Path noise stripper, two-pass URL templatizer, boundary-scoped `(\d+)` generalization, frozen-snapshot atomic patching + rollback, `draft → verified` zero-recovery promotion gate.
  - `validator.mjs` & `schema_engine.mjs` — Zero-dependency Draft 2020-12 validator, hash-class linter, fail-closed PII/secret/abuse scanner, `--allow-removals=N` gate, 3-tier `sites/registry.json` compiler.
  - `stats.mjs`, `errors.mjs`, `cli.mjs` — Local `0700`/`0600` Token Savings Ledger & receipt, 5 typed error codes (`ARGUMENT_ERROR`, `EMPTY_RESULT`, `AUTH_REQUIRED`, `SECURITY_BLOCK`, `EVAL_ERROR`), CLI (`list | match | inspect | heal-apply | compile | promote | validate | doctor | stats | env-check`).
- `sites/` — Production site maps organized by real `eTLD+1` root domain (multi-app split vs flat) + auto-compiled `sites/registry.json`.
- `scripts/` — `benchmark.mjs` (reproducible offline benchmark & CI gates), `generate-matrix.mjs` (`README.md` / `README.zh-CN.md` matrix sync & drift check), and `run-tests.mjs` (cross-platform Node 20/22 test discovery runner).
- `tests/` — Offline test suites (`node --test`, `happy-dom` devDependency only) + `tests/fixtures/`.
- `references/repos/` — Local shallow-cloned reference repos (gitignored; never commit).

## Verification Commands

```bash
npm test                    # Run all offline test suites
npm run validate            # Fail-closed schema, security, hash-class, and removal-gate check
npm run validate:registry   # Validate and recompile sites/registry.json
npm run doctor              # Full environment, schema, registry-sync, and workspace diagnostics
npm run matrix:sync         # Sync site coverage tables in README.md and README.zh-CN.md
npm run matrix:check        # Fail if README matrices drift from sites/registry.json
npm run benchmark           # Print reproducible Markdown benchmark report & receipt
npm run benchmark:ci        # Enforce >=85% compression, >=85% healing, 0% mis-click gates
```

## Hard Constraints

1. **Zero Runtime Dependencies**: Keep `package.json` `dependencies` absent (`happy-dom` stays `devDependencies`-only). `core/dom_radar.js` must remain a single dependency-free browser JS file.
2. **Read-Only Installed Skill Discipline**: Runtime overlays, traces, compiled drafts, and stats ledgers write exclusively to `~/.websitegps/` (or explicit non-protected `--workspace` / `--out-dir`) with `0700`/`0600` permissions.
3. **Fail-Closed Privacy & Security**: Never commit credentials, cookies, tokens, PII, personal paths, CAPTCHA-bypass logic, or hashed bundler CSS classes into `sites/`. Always run `npm run validate:registry && npm run matrix:sync && npm run doctor && npm test` after changing site maps.
4. **Three-Artifact Separation & Honest Lifecycle**: Site capabilities strictly separate `GUIDE.md`, declarative `*.json`, and optional pure browser-native `runner.js`. Cold-start maps stay `status: "draft"` (`verify_count: 0`) until promoted via live zero-recovery replay; never hand-fabricate or reverse-engineer `fingerprint` objects from `primary` selectors, and keep `inputSchema.properties` strictly aligned with real mapped locators or runner parameters.
5. **W3C WebMCP & GPS Neutrality**: Probe `document.modelContext` strictly (never `navigator.modelContext`). Capabilities use neutral action IDs, expose factual `modes`, `annotations.consequentialHint`, `checkpoints`, and `retry_policy`, keep terminal buttons in `slots.optional`, and omit hardcoded `default_mode` — the caller/user decides which steps to execute and where to stop; emit `outcome: "unknown"` on indeterminate post-dispatch errors.
