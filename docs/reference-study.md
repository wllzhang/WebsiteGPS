# WebsiteGPS Reference Source-Code Study Report

> **Date**: 2026-12-14  
> **Scope**: Direct source-code audit of **16 open-source repositories** (`references/repos/*`, see [INDEX.md](../references/INDEX.md)) plus real-world browser automation workloads across multi-platform creator portals, cross-domain e-signing, and direct in-page API workflows.  
> **Purpose**: Ground every architectural decision of WebsiteGPS (`master-plan.md` v2.0) in verified implementation facts, exact formulas, and real failure modes rather than README marketing claims.

---

## 1. DOM & Browser Token Reduction (`01-dom-and-browser-reduction/`)

Repos audited: `vercel-labs/agent-browser` (56.2k★), `microsoft/playwright-mcp` (41.0k★), `pinchtab/pinchtab` (10.7k★).

### Key Findings from Source Code
1. **`agent-browser` (`cli/src/native/dom_walk.rs`, `snapshot.rs`, `element.rs`, `diff.rs`)**:
   - **Pure-JS DOM walker blueprint (`dom_walk.rs`)**: Runs without CDP `getFullAXTree`, computes WAI-ARIA accessible name precedence (`aria-labelledby` shadow-root-first → `aria-label` → native button/submit value → `alt`/`title` → `el.labels` → `<legend>`/`<caption>`/`<figcaption>` → `<svg><title>` → content text → `placeholder`), strips zero-width chars (`FEFF/200B/200C/200D/2060`).
   - **DOM Clobbering defense (`DOM_ACCESS_JS`, `dom_walk.rs:20-59`)**: Resolves getters/methods off prototypes so `<form><input name="action">` cannot shadow native DOM properties.
   - **Custom clickables & hidden native inputs (`snapshot.rs:1995-2252`)**: Detects `cursor:pointer` / `onclick` / `tabindex != -1` / `contenteditable`, **deduplicates elements that merely inherit `cursor:pointer` from their composed parent**, measures `display:contents` via `Range.getBoundingClientRect()`, and promotes hidden `<input type="radio|checkbox">` inside clickable `<label>` cards (crucial for Arco/AntD/Douyin/WeChat UIs).
   - **Disambiguation (`HINT_FUNCTION`, `snapshot.rs:183-485`)**: For empty or colliding `(role, name)` buttons (e.g., repeated "编辑"/"删除" in draft tables), appends `{icon, img, non-hash key, in:<differing-row-window>}`.
   - **Iframe coordinate math (`CLICK_POINT_BODY`, `element.rs:1877-1924`)**: Transforms nested same-origin iframe points accounting for `border`, `padding`, and CSS `scaleX`/`scaleY` (not naive `rect.left + rect.top`).
   - **Modal auto-scoping & 70% delta gate (`snapshot.rs:770-971`, `actions.rs:11513-11516`)**: Automatically scopes snapshots to topmost visible `<dialog>:modal` / `[aria-modal="true"]`; falls back from `delta` to `full` whenever serialized diff exceeds **70%** of full tree size.
2. **`pinchtab` (`internal/bridge/observe/snapshot.go`, `snapshot_format.go`, `bridge_types.go`, `docs/benchmark.md`)**:
   - **Stable `RefBook` + `DomEpoch`**: Reuses `e0..eN` across filter/depth/maxTokens changes on the same document; invalidates stale actions on reload via epoch token.
   - **Context roles + tiered `maxTokens` packing (`snapshot_format.go:154-280`)**: Keeps 7 `ContextRoles` (`heading`, `image`, `cell`, `columnheader`, `rowheader`, `caption`, `figure`) alongside interactive roles, packs `actionable → context → remainder` within a hard token cap, and re-emits in document order so top-of-page copy never starves bottom submit buttons.
   - **Secret masking (`snapshot.go:19-48, 562-564`)**: Masks `input[type="password"]` and `autocomplete="current-password|new-password"` to fixed-width `••••••••`.
   - **Action-coupled diff (`--snap-diff`, `docs/benchmark.md:41-54`)**: Piggybacking delta onto mutating actions cuts round-trips by **23–31%** and total tokens by **10–20%**.
   - **Caveat noted**: Background tabs (`visibilityState === "hidden"`) may skip `content-visibility:auto` rows until focused/rendered; PinchTab itself misses `cursor:pointer` custom clickables because it only reads AX roles.
3. **`playwright-mcp` v0.0.87 (`index.js`, `cli.js`, `config.d.ts`)**:
   - Thin wrapper delegating core ARIA serialization to upstream `microsoft/playwright` (`packages/injected/src/{ariaSnapshot,roleUtils}.ts`). Uses zero-DOM-mutation per-frame memory maps (`aria-ref=e2` / `f1e7`) and exposes `browser_find(text|regex)` returning matched snippets + ancestor paths.

### Direct Upgrades Adopted for WebsiteGPS
- `core/dom_radar.js` adopts `DOM_ACCESS_JS` clobbering protection, composed-parent `cursor:pointer` dedup, `<slot>.assignedNodes({flatten:true})`, hidden radio/checkbox label promotion, `HINT_FUNCTION` collision hints, exact iframe `border+padding+scale` math, modal auto-scoping (`ignoreModal: true` escape hatch), in-page `WeakMap`/`WeakRef` + `epochId` ref book, tiered `maxTokens` packing, password masking, `{ withDiff: true }` on interaction atoms, and the 70% diff-to-full fallback gate.

---

## 2. Self-Healing & Action Caching (`02-self-healing-and-cache/`)

Repos audited: `healenium-tree-comparing`, `healenium-web`, `healenium-backend`, `healenium-selector-imitator`, `browserbase/stagehand` v4.5.0 (26.3k★).

### Key Findings from Source Code
1. **Healenium's exact formula & 3 critical flaws (`healenium-tree-comparing/HeuristicNodeDistance.java`, `PathFinder.java`, `Node.java`)**:
   - Original score = `score / 350.0` (`LCS:100`, `tag:100`, `id:50`, `class:40`, `text:30`, `otherAttrs:30`, `index:0` dead weight), default `score-cap = 0.6`.
   - **Flaw A — Empty-field inflation**: Two empty `<div>`s score **150/350 (0.43)** for free because empty `classes`/`otherAttrs` award full points.
   - **Flaw B — `tag+id`-only LCS (`Node.java:65-74`)**: Breaks completely on modern React/Arco/Vue DOMs where almost every container is an ID-less `<div>`.
   - **Flaw C — Shadow DOM breakage**: `itemsWithAttributes.js` loops `while (a != document)`, stopping at shadow boundaries.
   - **Valuable patterns to keep**: `unsuccessfulLocators` negative-feedback blacklist (`SelectorServiceImpl.java:67-75`), 14 volatile `skippedAttributes.txt` filters, and strict live verification requiring **`findElements.size() === 1 && elementId === healedEl`** (`SelfHealingEngine.java:124-132`).
2. **`healenium-selector-imitator` (`selector_parser.py`, `selector_imitator.py`)**:
   - **Pitfalls to avoid**: Regex parser rejects combinators/pseudo-classes; refuses cross-strategy degradation when `id` disappears; dumps **all** target classes (including CSS-module hash suffixes and transient `active` classes) whenever any class changes.
3. **`stagehand` v4.5.0 (`services/cacheService.ts`, `actService.ts`, `handlers/handlerUtils/actHandlerUtils.ts`)**:
   - **Replay separation**: Cached replay forces **`selfHeal: false`** (`actService.ts:262`) so stale entries surface cleanly instead of masking silent drift.
   - **Write-back guards**: Requires `success && actions.length > 0`, supports hit-count consensus `threshold: N` (`protocol/schemas.ts:978-985`), and persists `%var%` placeholders rather than resolved user values/secrets (`actService.ts:346,364`).
   - **Quiet settle**: `waitForDomNetworkQuiet()` (`actHandlerUtils.ts:444-582`) waits 500ms network quiet ignoring WS/SSE and sweeping stalled >2s requests.

### Direct Upgrades Adopted for WebsiteGPS
- **Dynamic Denominator Normalization**: Only include a fingerprint feature's weight in `maxScore` if at least one of `(saved, candidate)` has a non-empty value for that feature.
- **Rich Shadow/i18n Fingerprint**: `tag`, `role`, `id` (hash-filtered), `stableAttrs`, `semanticClasses` (hash-stripped), `text`, `anchorLabel`, `iconSig`, `siblingIndex`, `bboxNorm`, and `ancestorSig[]` (`tag + role/semanticClass/id`).
- **Dual-Mode Scoring + Top1–Top2 Margin Guard**:
  - *Normal mode*: pass `>= 0.65`, `top1 - top2 >= 0.08` (`tag+role:0.22`, `ancestorLCS:0.20`, `stableAttrs:0.20`, `text/ariaName:0.16`, `semanticClasses:0.10`, `siblingIndex+bbox:0.07`, `iconSig:0.05`).
  - *Cross-language (i18n) mode*: zero `text/ariaName`, renormalize remaining structural weights to `1.0`, tighten threshold to **`>= 0.78`** and margin **`>= 0.10`** to prevent sibling button collisions (e.g., Cancel vs Publish).
- **Verified Write-Back State Machine (`core/healer.mjs`)**: Post-verify only, `matches.length === 1 && matches[0] === targetEl`, capped `rejected[]` negative blacklist, probation/consensus promotion (2 clean hits for cross-locale or narrow-margin heals), and `%var%` placeholder stripping.

---

## 3. Site Catalogs, Adapters & Direct APIs (`03-site-catalogs-and-adapters/`)

Repos audited: `jackwener/OpenCLI` (33.3k★), `browserbase/skills` (3.8k★), `actionbook/actionbook` (1.6k★), `unbrowse-ai/unbrowse` (978★).

### Key Findings from Source Code
1. **`OpenCLI` (`src/registry.ts`, `build-manifest.ts`, `command-output.ts`, `errors.ts`, `browser/compound.ts`, `browser/target-resolver.ts`, `clis/*`)**:
   - **Double confirmation against YAML DSLs**: Dropped both YAML pipelines (`src/discovery.ts`) AND v1.8.2 YAML `sitemaps/` (`CHANGELOG.md` v2.0.0) due to drift and inability to express signing, closed shadow roots, or typed errors.
   - **Chinese platform deep internals (`clis/xiaohongshu/*`, `bilibili/*`, `douyin/*`, `weixin/*`)**:
     - XHS `<xhs-publish-btn>` has a **closed shadowRoot** (`publish.js`) and APIs require `X-s`/`X-t`/`X-S-Common` signing — solved via Vue Pinia store hooks (`#app.__vue_app__.config.globalProperties.$pinia._s`) and host-element method calls (`_onPublish`/`_onSaveDraft`).
     - Douyin draft uses `__reactFiber$`/`__reactProps$` (`draft.js`) and in-page `browserFetch` for `a_bogus` signing.
     - Risk-control discipline: XHS enforces a structural **1-retry cooldown cap** (`risk-control.js`).
   - **Reusable engineering patterns**: `COMPOUND_INFO_JS` sidecar (`select` options + `options_total`, `date/time` format, `file` `accept`/`multiple`); 3-tier ref `match_level: 'exact'|'stable'|'reidentified'`; 5 `sysexits` typed errors + `outcome: 'unknown'` forbidding blind write retries; fail-closed `build-manifest.ts` blocking undocumented args and accidental mass removals (`--allow-removals=N`).
2. **`browserbase/skills` (`skills/autobrowse/`, `browser-to-api/`, `webmcp-gen/`)**:
   - **Read-only skill dir discipline**: Never writes runtime files into the installed skill folder; locks local trace files to `0700`/`0600`.
   - **`browser-to-api` (`scripts/lib/path-template.mjs`, `infer.mjs`)**: Two-pass path templatizer (UUID/int/hex/base62 + cross-sample `{slug}`), GraphQL `operationName` splitting, and type-preserving credential redaction.
3. **`unbrowse` (`crates/route/src/body.rs`, `crates/learn/src/{rung,graph}.rs`, `crates/files/src/lib.rs`)**:
   - Strict schema versioning (`v`) + unknown-field rejection + `.v<old>` backup migration; 6-rung cost ladder; explicit **`fell_back`** and **`retry: 'as_is'|'check_first'|'never'`** write-safety envelopes; explicit "`ok: true` ≠ goal satisfied" verification gate (`unbrowse_judge`).
4. **`actionbook` (`packages/js-sdk/src/types.ts`, `packages/cli/src/commands/manual.rs`)**:
   - 3-tier progressive disclosure (`site → group → action`, truncating large lists >10 to 5 + `... N more`); element metadata includes `depends_on`, `allow_methods`, and `healthScore`.

### Direct Upgrades Adopted for WebsiteGPS
- Add **`page_bridge`** to the strategy chain (Vue Pinia / React fiber / closed shadow-root host methods) alongside `page_state`, `page_fetch`, `dom_extract`, `slot_workflow`, `webmcp_native`.
- Keep installed skill directory **strictly read-only**; write local runtime stats, traces, and unreviewed local heal overrides into user workspace dir (`~/.websitegps/` or `.websitegps/`) with `0700`/`0600` permissions (also aligns with Skills Manager symlink hygiene).
- Add `COMPOUND_INFO_JS` sidecar to `dom_radar.js`, `depends_on` / `allow_methods` / `match_level` / `health_score` / schema `v` to schemas, `fell_back` + `retry_policy` + `outcome: 'unknown'` + 5-class typed errors to CLI envelopes, and `--allow-removals=N` + non-empty description gates to `validator.mjs`.

---

## 4. Trajectory-to-Skill & W3C WebMCP (`04-trajectory-to-skill/` + `05-standards/`)

Repos audited: `Qwen-Applications/Trace2Skill`, `zorazrw/agent-workflow-memory`, `OSU-NLP-Group/SkillWeaver`, `webmachinelearning/webmcp` (5.1k★).

### Key Findings from Source Code & Spec
1. **W3C WebMCP Exact Spec (`webmcp/index.bs`, `declarative-api-explainer.md`)**:
   - **Exact root**: **`document.modelContext`** (NOT `navigator.modelContext`; Service Workers use `self.modelContext`).
   - **Exact methods**: `await document.modelContext.getTools()` → returns fresh `Tool` snapshots with `origin`; `await document.modelContext.executeTool(toolObj, args, { signal })` → takes opaque `Tool` object (never string name; never cache across `toolchange`/navigation) and returns JSON-serialized **`DOMString`**. Unregistration uses `AbortSignal` only.
   - **Exact schema**: `name` `[A-Za-z0-9_.-]{1,128}`, `title`, `description`, `inputSchema`/`outputSchema` (JSON Schema Draft 2020-12), and exact 4 boolean **`annotations`**: `readOnlyHint`, `untrustedContentHint`, `consequentialHint` (NOT MCP's `destructiveHint`), `debugging`.
   - **Declarative HTML exploration**: `<form toolname="..." tooldescription="..." toolautosubmit>`, input `toolparamdescription="..."` — valuable 0-map structured discovery signal on unfamiliar sites!
   - **Security (`index.bs:1926-2481`)**: Treat site-supplied tool descriptions/annotations as untrusted; cap metadata lengths; spotlight outputs when `untrustedContentHint: true`; guard against over-parameterized privacy harvesting.
2. **Trajectory Compilation (`Trace2Skill`, `AWM`, `SkillWeaver`)**:
   - **Lean Solution Path** (`Trace2Skill` + `AWM`): Deterministically strip failed retries, dead ends, `scroll`/`noop`, and cookie banners before compilation.
   - **Frozen-Snapshot Atomic Patching** (`Trace2Skill/skill_evolver/parallel_evolving_agent.py`): Never wholesale-overwrite existing site maps (AWM's failure mode). Emit typed patch ops against a frozen snapshot, enforce deterministic **cross-file atomic pairing** (page file ↔ `site.json` index; `$ref` ↔ target exists), apply programmatically, and roll back on validator failure.
   - **Static Linter + Promotion Gate** (`SkillWeaver/knowledge_base/code_verification.py`, `explore.py:140-268`): Generalize dynamic numeric counts via `(\d+)` regex; emit compiled maps as `"status": "draft", "verify_count": 0` and only promote to `"verified"` in `registry.json` after ≥1 **exception-free, zero-recovery** replay (`healed === false && verify_passed === true`).

### Direct Upgrades Adopted for WebsiteGPS
- Align `capability.schema.json` directly with WebMCP (`[A-Za-z0-9_.-]{1,128}`, `inputSchema`/`outputSchema`, exact 4 `annotations`), probe `document.modelContext` + declarative `<form toolname>` in `dom_radar.js`, and enforce origin check + metadata length cap + `debugging: true` filtering.
- Upgrade Phase 3 `core/compiler.mjs` with Lean Path stripping, two-pass path templatization (`browser-to-api`), dynamic number regex generalization (`SkillWeaver`), frozen-snapshot atomic patching + rollback (`Trace2Skill`), and `draft → verified` zero-recovery promotion gate.

---

## 5. Summary of Changes Applied to `docs/master-plan.md` (v1.0 → v2.0)

| Area | v1.0 Baseline | v2.0 Source-Verified Upgrade |
| :--- | :--- | :--- |
| **Strategy Chain** | 5 strategies (`webmcp_native`, `page_state`, `page_fetch`, `dom_extract`, `slot_workflow`) | **6 strategies** — added **`page_bridge`** (Vue Pinia / React fiber / closed shadow-root host methods) |
| **`dom_radar.js`** | Multi-root + snapshot/find/diff + basic atoms | Added `DOM_ACCESS_JS` clobber guard, `<slot>` flatten, exact iframe `border+padding+scale` math, `cursor:pointer` inheritance dedup, hidden radio/checkbox promotion, `HINT_FUNCTION` disambiguation, `COMPOUND_INFO` sidecar, `WeakMap`/`WeakRef`+`epochId` ref book, tiered `maxTokens`, modal auto-scoping, password masking, `{ withDiff: true }` + 70% delta gate, declarative WebMCP `<form toolname>` sniffing |
| **0-Token Healing Formula** | Conceptual Healenium LCS + i18n zero-text | Exact **Dynamic Denominator Normalization**, `ancestorSig` LCS, Normal (`≥0.65`, margin `≥0.08`) vs Cross-Locale (`≥0.78`, margin `≥0.10`), `matches.length===1 && ===targetEl` identity check, `rejected[]` negative blacklist, probation/consensus promotion |
| **WebMCP Alignment** | High-level placeholder | Exact `document.modelContext.getTools()/executeTool()`, 4 official `annotations` (`readOnlyHint`, `untrustedContentHint`, `consequentialHint`, `debugging`), origin & metadata length guards |
| **Runtime Storage & Envelopes** | Local write-back & basic stats | Read-only installed skill dir + `0700`/`0600` user workspace overlay; `fell_back`, `retry_policy`, `outcome: 'unknown'`, 5 typed error codes; fail-closed `validator` (`--allow-removals=N`, hash-class lint, non-empty help) |
| **Phase 3 Compiler** | Basic trace → draft | Lean Path stripping + two-pass path templatizer + dynamic-number regex + frozen-snapshot atomic patch/rollback + `draft → verified` zero-recovery promotion gate |
