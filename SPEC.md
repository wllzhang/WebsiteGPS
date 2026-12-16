# WebsiteGPS Technical Specification (v1.1)

> **Role**: Technical Protocol Specification (schemas, DOM radar contract, self-healing math, error codes, WebMCP)  
> **Project Positioning & Maintenance SSOT**: See [SSOT.md](SSOT.md) (authoritative for product scope, module freeze boundaries, and downstream compatibility)  
> **Schema Version**: `v: 1` (JSON Schema Draft 2020-12)

WebsiteGPS is a browser-agnostic, model-agnostic DOM toolkit and site-quirk/locator specification for building, repairing, and running deterministic browser CLI scripts. It cleanly separates concise human/agent operational guidance (`GUIDE.md`), strict declarative data (`*.json`), and optional pure browser-native helpers (`runner.js`).

**Core Design Principles (v1.1)**:
1. **Pure GPS Neutrality**: Site maps describe *where pages, controls, constraints, and available termination stops (`modes`) live*. Maps use neutral capability IDs (e.g. `publish_video`, `publish_note`, `compose_email`), place terminal buttons (both draft and submit/publish/send) in `slots.optional`, and omit hardcoded `default_mode` policies — **the caller or user decides which steps to execute and where to stop**.
2. **Honest Verification Lifecycle & Live Fingerprints**: Cold-start site maps remain `status: "draft"` (`verify_count: 0`) until validated in a real browser and promoted via `websitegps promote` (`1` zero-recovery clean replay). Multi-dimensional `fingerprint` objects are captured ONLY from live DOM via `__gps.fingerprint(el)` (never hand-fabricated or reverse-engineered from `primary` selectors) and are omitted until captured.
3. **Strict `inputSchema` ↔ Locator/Runner Parity**: Every property declared in `inputSchema.properties` MUST correspond to a real mapped locator, URL parameter, or runner parameter — never advertise unmapped controls.

---

## 1. Five-Layer Architecture & Physical Directory Rule

### 1.1 Five-Layer Model

```text
Layer 1: Site / Subapp (site.json)          — Domain boundary, auth redirects, capability index, health_score
Layer 2: Shared Shell (shared/*.json)       — Cross-page login check, navigation, component library toasts/modals
Layer 3: Pages (pages/canonical|parameterized) — URLPattern routes, root_hint, modes, overlays, locators + fingerprints
Layer 4: Capabilities (capabilities/<id>/)  — GUIDE.md + capability.json (WebMCP-aligned + 6-strategy ladder) + optional runner.js
Layer 5: Registry Index (sites/registry.json) — 3-tier progressive disclosure index (site -> subapp -> capability)
```

### 1.2 Deterministic Directory Rule (`eTLD+1` → Multi-App Split / Single-App Flat)

1. **Level-1 directory MUST equal the browser address bar's effective root domain (`eTLD+1`)**, e.g. `douyin.com`, `fanqienovel.com`, `xiaohongshu.com`, `weixin.qq.com`, `bilibili.com`, `google.com`, `youtube.com`, `amazon.com`, `letsign.com`, `zhihu.com`. Given any URL, `core/matcher.mjs` resolves the site slice in **O(1)** time.
2. **Level-2 subapp directory is created ONLY when a root domain hosts multiple distinct apps/surfaces**:
   - **Single-app sites** (one frontend / auth surface, e.g. `zhihu.com/`, `x.com/`, `letsign.com/`): place `site.json`, `shared/`, `pages/`, `capabilities/` directly under `sites/<root_domain>/`.
   - **Multi-app sites** (distinct subdomains or isolated backend path prefixes): place each app under `sites/<root_domain>/<subapp>/`. Prefer the real subdomain (`www`, `creator`, `mp`, `channels`, `member`, `studio`, `flow`, `mail`, `kdp`); when split by same-origin path prefix, use semantic surface names (`reader`, `writer`, `article`).

### 1.3 Site Internal Layout

```text
<site-app>/
├── site.json
├── shared/
│   └── shell.json                 # [optional] Reusable locators & overlays across pages
├── pages/
│   ├── canonical/                 # Fixed entry/list/overview routes (supports multi-entry url_patterns)
│   │   └── <page>.json
│   └── parameterized/             # Template routes with :id path params or ?key=:val query params
│       └── <page>.json
└── capabilities/
    └── <cap_id>/
        ├── GUIDE.md               # Concise operational manual: quirks, slots, endpoints, verify criteria
        ├── capability.json        # Schema v1: WebMCP metadata/4 annotations, strategies, constraints, verify
        └── runner.js              # [optional] Pure browser-native JS (page_state / page_fetch / page_bridge / complex UI)
```

---

## 2. Six-Strategy Ordered Fallback Chain

Every capability declares an ordered `strategies: [...]` ladder executed from lowest-cost/highest-determinism to UI fallback:

| Priority | Strategy | Typical Use Case | Notes |
| :---: | :--- | :--- | :--- |
| 1 | `webmcp_native` | Sites exposing W3C `document.modelContext` | Fresh `getTools()` + `executeTool()`, zero DOM scraping |
| 2 | `page_state` | SSR hydration payloads (`__INITIAL_STATE__`, `__NEXT_DATA__`) | Instant read-only extraction |
| 3 | `page_fetch` | Same-origin authenticated `fetch` with session cookies / page signers | Fast path for reads & direct APIs (e.g. Google Flow) |
| 4 | `page_bridge` | Framework/component hooks: Vue Pinia (`$pinia._s`), React fiber (`__reactFiber$`/`__reactProps$`), closed `shadowRoot` host methods (e.g. XHS `<xhs-publish-btn>`) | Handles anti-scraping signing & closed Shadow DOM |
| 5 | `dom_extract` | Structured DOM extraction via `dom_radar.js` locators | Pure read fallback when API/state unavailable |
| 6 | `slot_workflow` | Interactive UI workflow: required spine + optional slots + single-step fallback for unmapped controls | Complex authoring/publishing workflows |

Execution envelopes MUST honestly report:
- `strategy_used`: which strategy succeeded (or failed last)
- `fell_back_from`: array of earlier strategies that failed/skipped (empty array if first strategy succeeded)
- `match_level`: `'exact' | 'stable' | 'reidentified'` (never masks a healed/fallback match as `'exact'`)

---

## 3. Four High-Robustness Locator Primitives & Metadata

Defined formally in `schemas/locators.schema.json`:

1. **`role_name`**: Implicit or explicit WAI-ARIA role + accessible name (`string`, regex `{ pattern, flags }`, or `i18n` dictionary `{ zh: [...], en: [...] }` matched by `document.documentElement.lang` first).
2. **`anchored`**: Stable text/role anchor → climb to enclosing container matching constraints (`selector`, `role`, `tag`, `max_depth`, `min_width`, `max_height`) → locate inner `target` (`role_name` | `css` | `text_bounds`). Designed for CSS-module hashed UIs and repeated form rows/radio cards.
3. **`text_bounds`**: Visible text (`exact` | `contains` | `regex`, with `i18n` support) constrained by `leaf_only` (default `true`), optional `tag`, and bounding box constraints (`min_width`, `max_width`, `min_height`, `max_height`, normalized `x_ratio` / `y_ratio`).
4. **`css`**: Standard CSS selector restricted to stable semantic classes or attributes (`data-testid`, `name`, `id`, `href`, `data-icon`, or single-locale inputs where ARIA labels are absent). Suspected bundler/CSS-module hash classes emit `HASH_CLASS_WARNING`, and primary `css` selectors hardcoding single-language `aria-label`/`placeholder`/`title` attributes on multi-locale sites emit `SINGLE_LANG_CSS_WARNING` in `core/validator.mjs`.

### Required/Optional Locator Metadata
- `root_hint`: Optional multi-root traversal filter, e.g. `shadow:wujie-app`, `iframe:.editor-frame`, or chained `shadow:wujie-app >> iframe:iframe[name="main"]`.
- `allow_methods`: Explicit permitted interaction primitives (`click`, `fill`, `type`, `select`, `check`, `uncheck`, `upload`, `hover`, `press`, `read`, `wait`, `focus`, `rich_fill`, `mouse_seq`).
- `fill_strategy`: Optional explicit browser-level rich-text write primitive (`'dom' | 'execCommand'`, strictly whitelisted in `schemas/locators.schema.json` to prevent option bloat). Consumed automatically by `window.__gps.fillRichParagraphs()` with precedence `opts.strategy > spec.fill_strategy > spec.strategy > 'auto'`.
- `depends_on`: Array of prerequisite locator IDs or overlay/mode IDs that must be revealed/expanded first (e.g. opening an "Advanced Settings" drawer).
- `status`: `'draft' | 'verified'` and `verify_count`.
- `i18n`: Multi-locale synonym map `{ "<lang>": ["..."] }`, prioritized against `document.documentElement.lang`.
- `fingerprint`: Multi-dimensional element fingerprint for 0-token local self-healing.
- `rejected`: Capped negative-feedback blacklist (max 20 entries) preventing repeated misfires.

---

## 4. Browser-Side DOM Radar Contract (`core/dom_radar.js`) & Optional Slices

`core/dom_radar.js` is a zero-dependency, pure browser-standard IIFE that mounts `window.__gps` **non-enumerably** (`enumerable: false, configurable: true`) so `Object.keys(window)` scans do not expose it. It is safe to re-inject idempotently, supports clean unmount via `window.__gps.dispose()`, and performs zero DOM mutations during observation.

### 4.1 Hardening & Multi-Root Traversal
- **DOM Clobbering Guard (`DOM_ACCESS_JS`)**: All property reads and method calls on `HTMLFormElement`, `HTMLDocument`, and `Document` resolve via cached prototype property descriptors (`Object.getOwnPropertyDescriptor` up the prototype chain), defeating `<form><input name="action"><input name="getAttribute"></form>` shadowing.
- **Composed Multi-Root Walk**: Recursively traverses `document`, `open shadowRoot`, `<slot>.assignedNodes({ flatten: true })` (falling back to slot fallback children when unassigned), and same-origin `iframe` (`contentDocument`, catching cross-origin `SecurityError` gracefully).
- **Exact Iframe & `display:contents` Geometry**: Climbs `win.frameElement` chains applying exact `borderLeftWidth`, `borderTopWidth`, `paddingLeft`, `paddingTop`, `paddingRight`, `paddingBottom`, and CSS `scaleX`/`scaleY` transforms. Elements with `display: contents` measure geometry via `Range.selectNodeContents(el); range.getBoundingClientRect()`.

### 4.2 Smart Interactive Filtering, Disambiguation & Redaction
- **Composed-Parent `cursor:pointer` Dedup**: Custom clickables (`cursor:pointer`, `onclick`, `tabindex != -1`, `contenteditable`) are promoted only if non-native; an element carrying only `cursor:pointer` (without `onclick`/`tabindex`/`contenteditable`) is skipped if its composed parent (`assignedSlot || parentElement || parentNode.host`) also has `cursor:pointer`.
- **Hidden Radio/Checkbox Promotion**: A visible clickable `<label>` or wrapper containing an `input[type="radio"]` or `input[type="checkbox"]` hidden via `display:none`, `visibility:hidden`, or `[hidden]` (NOT `opacity:0` / `sr-only`, which already stay in the AX tree) is promoted to `role: "radio" | "checkbox"` with `checked: true | false | "mixed"`.
- **Collision Disambiguation (`HINT_FUNCTION`)**: Empty-named controls or duplicate `(role, name)` pairs receive compact structured hints (`icon:...; img:...; <non-hash-key>; in:<differing-row-window>`) computed from minimal differing row substrings so repeated row buttons ("编辑", "删除") are uniquely identifiable.
- **`COMPOUND_INFO` Sidecar**: Automatically attaches structured metadata for:
  - `<select>`: `{ control: 'select', multiple, current, options (<=50), options_total }`
  - `<input type="date|time|datetime-local|month|week">`: `{ control, format, current, min?, max? }`
  - `<input type="file">`: `{ control: 'file', multiple, current, accept? }`
- **Password Masking**: `input[type="password"]` and inputs with `autocomplete` containing `current-password` or `new-password` ALWAYS render value as fixed-width `••••••••`.
- **Modal Auto-Scoping**: When a visible `<dialog open>` / `:modal` or `[aria-modal="true"]` is active, `snapshot()` automatically narrows to the topmost modal unless `{ ignoreModal: true }` is explicitly supplied.
- **Background Tab Caveat**: When `document.visibilityState === 'hidden'`, `snapshot()` emits a caveat noting that `content-visibility: auto` regions may be unrendered until focused.

### 4.3 RefBook, Tiered Token Budget & Action-Coupled Diff
- **Stable Zero-Mutation RefBook + `epochId`**: Uses `WeakMap<Element, string>` + `Map<string, WeakRef<Element>>` + `epochId` (`e0..eN`), reusing identical refs across `snapshot()`, `find()`, and `diff()` within a document epoch and flagging stale refs across epoch resets.
- **Tiered `maxTokens` Packing**: Estimates cost at `Math.ceil(bytes / 4)` on actual rendered output. When constrained by `maxTokens`, selects nodes in priority tiers:
  1. Tier 0 (`actionable`): interactive roles & promoted custom clickables
  2. Tier 1 (`context`): `heading`, `image`/`img`, `cell`/`gridcell`, `columnheader`, `rowheader`, `caption`, `figure`, declarative WebMCP forms
  3. Tier 2 (`remainder`): remaining structural/static text
  Selected nodes are ALWAYS re-emitted in **original document order** so long top-of-page prose never starves bottom Submit buttons.
- **Action-Coupled Diff & 70% Fallback Gate**: `diff()` emits compact `[+]` / `[~]` / `[- ref]` deltas against the previous snapshot baseline. If serialized delta size exceeds **70%** of the full snapshot size, `diff()` automatically falls back to returning the full snapshot (`mode: 'full', fellBackFromDelta: true`). Every page interaction atom accepts `{ withDiff: true }` to piggyback this delta.

### 4.4 Public `window.__gps` API Surface & Execution Boundary
- Observation & Resolution: `snapshot(opts)` (default compact view plus `format: 'indexed_text'` / `compactTable: true` ~2KB `@ref role "label" [state]` table), `find(query, opts)`, `diff(baseline, opts)`, `resolveLocator(spec, opts)`, `resolveRef(ref, expectedEpoch)` (accepts `eN` or `@eN`), `getClickPoint(target)`
- Hybrid Visual Fallback (Set-of-Marks): `showOverlay(opts)`, `hideOverlay()` — renders temporary `pointer-events: none` viewport badges matching the live `e0..eN` `WeakRef` RefBook (including Shadow DOM and same-origin iframes) without mutating target elements; filtered out from `snapshot()` and `probeFloatingFeedback()`, and auto-cleaned by `dispose()`
- Passive Network Tap & JSON Shape Discovery: `inferShape(value, opts)`, `netTapStart(opts)`, `netTapDump(opts)`, `netTapStop()` — opt-in passive `fetch`/`XHR` tap returning redacted URLs and compact JSON path→type shape maps (`shapeOnly: true` by default, zero raw payload dump) to accelerate `page_fetch` endpoint discovery; `netTapStop()` and `dispose()` restore original globals cleanly
- Fingerprinting, Coordinate Aiming & 0-Token Healing: `fingerprint(targetOrSelector)`, `scoreCandidate(savedFp, candFp, opts)`, `audit(locators, opts)`, `aim(locators, opts)` (returns exact viewport `rect` per matched/healed locator)
- Optional Site DOM Hints & Stealth Lifecycle: `configure(domHints)` (idempotent opt-in overlay for vendor UI-library `overlay_containers`, `aria_hidden_visible_wrappers`, `disabled_classes`, `feedback_classes`, `hash_class_prefixes`; omitted for zero-config standard W3C sites and automatically cleared back to pure W3C defaults on `dispose()`), `setReadOnly(flag)`, `isReadOnly()`, `dispose()`
- Generic Synthetic Interaction Atoms (all support `{ withDiff: true }`; blocked with `READ_ONLY_MODE` + `rect` when `setReadOnly(true)` is active):
  - `setControlledValue(target, value, opts)` — prototype value setter + React `_valueTracker` reset + `input`/`change` events
  - `fillRichParagraphs(target, paragraphsOrText, opts)` — ProseMirror / `contenteditable` `<p>` paragraph writer with strictly capped `O(1)` browser strategies (`'dom'` | `'execCommand'`, default `'auto'`), resolved in priority order `opts.strategy > spec.fill_strategy > spec.strategy > 'auto'`. In unpinned `'auto'` mode, if `execCommand` encounters `verify_mismatch`, it smoothly falls back to the built-in `'dom'` write path and reports `fallback_from: 'execCommand'`, `fallback_reason: 'verify_mismatch'`; when `'execCommand'` is explicitly pinned, it fails closed without mutating editor children and returns both `error` and `reason`.
  - `selectOption(target, valueOrLabel, opts)` — native `<select>` (prototype value setter + `<optgroup disabled>` guard) and ARIA `listbox`/`menu`/`radiogroup` option selector
  - `dispatchMouseSequence(target, opts)` — `pointerdown` → `mousedown` → `pointerup` → `mouseup` → `click` with iframe-adjusted coordinates
  - `waitVisible(targetOrLocator, opts)` / `waitGone(targetOrLocator, opts)` — bounded polling waiters for element mount/visibility or disappearance/detachment
  - `waitEnabled(targetOrLocator, opts)` — awaits visible & enabled state (`!disabled && aria-disabled !== 'true'`, generic `is-disabled`, plus optional site-configured `dom_hints.disabled_classes`)
  - `settle(opts)` — `MutationObserver`-driven DOM quiet waiter (`{ quietMs, timeoutMs, root, ignoreAttributes, ignoreSelectors }`, ShadowRoot-aware, isolates `style`/`class` jitter by default, fail-closed on timeout; also exposed as `waitForDomSettle(page, opts)` in `core/bridge_utils.mjs`)
  - `probeFloatingFeedback(opts)` — captures visible toasts/alerts/popups/modals while **explicitly excluding `[contenteditable]`, `<textarea>`, and `<input>` editor bodies**
- W3C WebMCP: `probeWebMCP(opts)`, `executeWebMCP(toolName, args, opts)`

**Core Anti-Regression, `O(1)` Primitive Cap & Failure Contract**:
- **`O(1)` Core Freeze vs. `O(N)` Site Isolation**: `core/dom_radar.js` exposes only a small, fixed set of browser-level physical primitives whose default behaviors are frozen once battle-tested. Never modify a core default to accommodate one site at the expense of another, and never add site-specific strategy flags to `core/` — bind verified sites via schema-whitelisted `fill_strategy` (`"dom"` | `"execCommand"`) and keep `O(N)` site-specific interaction sequences (popover dismissal, hashtag chips, crop dialogs, modal ordering) in site `GUIDE.md` or downstream drivers.
- **Diagnostic `{ ok: false }` Contract**: Every `{ ok: false }` return from `dom_radar.js` and `bridge_utils.mjs` MUST include a non-empty `error` field (consistent with `reason` when `reason` is present) so downstream callers never log `unknown`.
- **Real-Browser Verification Floor**: Offline `happy-dom` tests are necessary but not sufficient for `core/dom_radar.js` / `core/bridge_utils.mjs` changes; verify at least one live downstream browser workflow after core runtime edits.

**Synthetic vs. Native Execution Boundary**:
- **Low-risk sites & offline tests**: Calling `dom_radar.js` synthetic atoms (`setControlledValue`, `fillRichParagraphs`, `dispatchMouseSequence`) directly is convenient and self-contained.
- **Strict / high-risk platforms**: Enable `window.__gps.setReadOnly(true)`, locate controls via `window.__gps.aim(page.locators)`, call `window.__gps.dispose()`, and hand the viewport `rect`s to the host browser driver (Playwright / Puppeteer / Chrome DevTools / `ego-browser` / OS GUI driver) via optional `core/human_motion.mjs` (`createMotionDriver`) so all interactions fire as native `isTrusted: true` input events.

### 4.5 Optional Non-Intrusive Cross-Platform Slices
- **`core/env_probe.js` & `core/env_guard.mjs` (`cli.mjs env-check`)**: Zero-DOM-mutation, zero-`window`-footprint read-only browser environment diagnostic IIFE + cross-OS/cross-browser risk evaluator (`clean` / `warn` / `critical`) checking `navigator.webdriver`, CDP console leaks, automation globals, enumerable `__gps` leaks, headless UA/UA-CH, tab visibility/focus, software WebGL, and metadata-driven regional locale/proxy alignment (`expectedRegion`, `locale_region`, or `sites/registry.json` lookup — zero hardcoded domain lists; Windows taskbar checks never false-positive on macOS/Linux).
- **`core/human_motion.mjs`**: Zero-dependency, driver-agnostic behavioral motion & cadence planner (Fitts' Law cubic Bezier pointer arcs, overshoot, natural `rect` click sampling, cross-OS whole-notch wheel physics `40/100/120px`, CHI 2018 keystroke dynamics & mixed CJK/ASCII IME phrase chunking) + stateful `createMotionDriver(adapter)`.

---

## 5. 0-Token Local Fingerprint Self-Healing & Write-Back State Machine

### 5.1 Multi-Dimensional Fingerprint
Extracted by `__gps.fingerprint(el)`:
- `tag`: lowercase localName
- `role`: explicit or implicit ARIA role
- `id`: element `id` (dropped if matching hash/UUID/random-digit patterns)
- `stableAttrs`: key-value map excluding 14 volatile attributes (`style`, `onchange`, `onkeypress`, `onsubmit`, `onreset`, `onclick`, `onfocus`, `onload`, `media`, `height`, `width`, `formenctype`, `formnovalidate`, all `on*` handlers, `data-v-*`, `data-reactid`)
- `semanticClasses`: class tokens with CSS-module/styled/emotion hashes and transient UI states (`active`, `selected`, `focus`, `hover`, `open`, `disabled`, `checked`, `is-*`, `has-*`) stripped
- `text` & `ariaName`: normalized visible text and accessible name (zero-width characters stripped)
- `anchorLabel`: nearest enclosing `<label>` or preceding row label text
- `iconSig`: `<svg>` `data-icon`/`aria-label`/`use[href]`/icon-class or `<img>` `alt`/filename stem
- `siblingIndex` & `siblingCount`: ordinal position among same-tag siblings
- `bboxNorm`: `{ x, y, w, h }` normalized to viewport dimensions `[0, 1]`
- `ancestorSig[]`: up to 12 ancestors `{ tag, role, id, semanticClasses }` (replaces Healenium's `tag+id`-only LCS which breaks on ID-less React/Vue/Arco DOMs; if an overlay container sits beyond depth 12, it replaces `sig[0]` so overlay-boundary guards stay active without changing the 12-entry cap)
- `lang`: document language tag at capture time

### 5.2 Dynamic Denominator Normalization & Dual-Mode Scoring

Raw dimension weights:

| Dimension | Weight | Feature Included in Denominator When |
| :--- | :---: | :--- |
| `tagRole` (`tag` + `role`) | `0.22` | Always (every element has a tag) |
| `ancestorLCS` (`ancestorSig[]` weighted LCS) | `0.20` | Either saved or candidate has non-empty `ancestorSig` |
| `stableAttrs` (`stableAttrs` + `id`) | `0.20` | Either saved or candidate has non-empty `stableAttrs` or `id` |
| `textAria` (`text` + `ariaName` + `anchorLabel`) | `0.16` | Normal mode AND either side has non-empty text/name/anchor (**0 in Cross-Locale mode**) |
| `semanticClasses` | `0.10` | Either saved or candidate has non-empty `semanticClasses` |
| `position` (`siblingIndex` + `bboxNorm`) | `0.07` | Either saved or candidate has `bboxNorm` or `siblingIndex` |
| `iconSig` | `0.05` | Either saved or candidate has non-empty `iconSig` |

$$\text{score} = \frac{\sum_{i \in \mathcal{A}} w_i \cdot s_i}{\sum_{i \in \mathcal{A}} w_i}$$

where $\mathcal{A}$ is the set of active dimensions (those where at least one of saved or candidate is non-empty, excluding `textAria` in Cross-Locale mode). Empty-on-both-sides dimensions are NEVER awarded free points, eliminating Healenium's 0.43 empty-`<div>` inflation bug.

**Acceptance Thresholds & Top1–Top2 Margin Guard**:
- **Normal Mode**: `top1 >= 0.65` **AND** `(candidates.length === 1 || (top1 - top2) >= 0.08)`
- **Cross-Locale (i18n) Mode** (triggered when `document.documentElement.lang` is absent from saved `lang`/`i18n` and text match fails): `textAria` weight is forced to `0`, remaining structural weights dynamically renormalize to `1.0`, and thresholds tighten to **`top1 >= 0.78`** **AND** **`(candidates.length === 1 || (top1 - top2) >= 0.10)`** — preventing sibling button collisions (e.g. "Cancel" vs "Publish").

### 5.3 Native Primitive Regeneration & Live DOM Identity Assertion
1. When a candidate wins scoring, `dom_radar.js` synthesizes a native WebsiteGPS locator primitive in priority order: language-agnostic `css` (`data-testid`/`name`/`id`) → `role_name` → `anchored` → semantic `css` → `text_bounds`.
2. The generated primitive is immediately executed against the live composed DOM and MUST satisfy **`matches.length === 1 && matches[0] === targetEl`** (`verified_unique: true`). If uniqueness fails, regeneration tries the next primitive; if none uniquely resolves `targetEl`, healing fails closed.

### 5.4 Write-Back State Machine (`core/healer.mjs`)
- **Replay Isolation**: Primary locator replay runs with `selfHeal: false` so stale primaries surface cleanly.
- **Post-Verify Gate**: `core/healer.mjs` refuses all write-back unless `verify.passed === true && outcome === 'ok'` and `verified_unique === true`.
- **Placeholder Stripping**: Concrete runtime values (e.g. user titles, IDs, secrets) are stripped/replaced with `%var%` placeholders before persisting.
- **Probation & Consensus Promotion**:
  - First verified heal writes to `fallbacks[]` with `status: 'probation'`, `hits: 1` (never immediately overwriting `primary`).
  - Cross-locale verified heals also append the newly verified label to `i18n[lang]`.
  - Promotion to `primary` requires consensus: `hits >= 2` clean verified hits (strictly enforced for `cross_locale` or narrow-margin `< 0.12` heals; default consensus threshold `2`).
- **Negative Blacklist (`rejected[]`)**: Failed or mis-verified candidates are appended to `rejected[]` (capped at 20 entries) and excluded from future healing passes.

---

## 6. W3C WebMCP Alignment & Prompt-Injection Security Contract

1. **Exact Browser Root & Invocation**:
   - Probe **`document.modelContext`** strictly (NEVER `navigator.modelContext`).
   - Call `await document.modelContext.getTools()` freshly before inspection/execution — NEVER cache opaque `Tool` objects across `toolchange` events or navigations.
   - Invoke via `await document.modelContext.executeTool(toolObj, args, { signal })` and `JSON.parse()` the returned `DOMString`.
2. **Declarative HTML Form Sniffing**:
   - `dom_radar.js` detects `<form toolname="..." tooldescription="..." toolautosubmit>` and synthesizes JSON Schema 2020-12 `inputSchema` from controls (`name`, `required`, `type`, `toolparamdescription`, `<select>` options, `min`/`max`/`step`).
3. **Capability Schema Alignment (`schemas/capability.schema.json`)**:
   - `id` matches `^[A-Za-z0-9_.-]{1,128}$`.
   - `inputSchema` / `outputSchema` follow JSON Schema Draft 2020-12.
   - Exact 4 boolean WebMCP `annotations`:
     - `readOnlyHint`: does not mutate site state
     - `untrustedContentHint`: output contains untrusted user-generated content (host Agent must spotlight/isolate)
     - `consequentialHint`: triggers real-world/irreversible/external side effect (signals host/user policy to confirm or stop at the caller's chosen mode; maps do not hardcode `default_mode`)
     - `debugging`: developer diagnostic tool
4. **Prompt-Injection & Origin Guardrails**:
   - Filter out tools with `debugging: true` by default.
   - Verify `tool.origin === location.origin` when `origin` is exposed.
   - Truncate untrusted site-supplied `title` (`<= 160` chars) and `description` (`<= 512` chars).

---

## 7. Execution Envelopes, 5 Typed Error Codes & Write Retry Contract

### 7.1 Structured Error Codes & Exit Codes (`sysexits.h`)

Errors MUST NEVER be silently masked as empty lists (`[]`) or `-`. Every CLI/tool failure returns a structured envelope `{ ok: false, error: { code, message, hint, body_head?, outcome }, exit_code }`:

| Error Code | Exit Code | Semantics |
| :--- | :---: | :--- |
| `ARGUMENT_ERROR` | `2` | Invalid arguments, unknown subcommand, schema/flag misuse, or `--allow-removals` violation |
| `EMPTY_RESULT` | `66` | Lookup matched no site/page/capability/element (`EX_NOINPUT`) |
| `AUTH_REQUIRED` | `77` | Session expired or redirected to `auth_redirect_hosts` / same-host `auth_redirect_paths` (`EX_NOPERM`) |
| `SECURITY_BLOCK` | `78` | Privacy/secret/abuse violation, origin mismatch, or risk-control/anti-bot gate |
| `EVAL_ERROR` | `1` | Runtime script, network, parse, or verification error; MUST include `body_head` (up to 240 chars of raw payload/error context) |

### 7.2 Write Safety & Retry Semantics
- Every capability MUST declare `retry_policy: 'as_is' | 'check_first' | 'never'`.
  - `as_is`: idempotent read or safe re-run
  - `check_first`: mutating action where the caller MUST check remote state (e.g. draft list) before retrying
  - `never`: irreversible action (publish, sign, pay); NEVER auto-retry
- When execution outcome is indeterminate (network drop after click, timeout mid-submit), envelopes MUST emit `outcome: 'unknown'` which strictly forbids automatic retries.
- Capabilities declare supported termination `modes` (`read`, `draft`, `ready_handoff`, `submit`, `checkpoint`) and `checkpoints` (`otp_required`, `captcha_gate`, `manual_sign`, `countdown_confirm`, `payment_confirm`, `custom`), plus optional cross-site `$ref` handoffs (e.g. `fanqienovel.com/writer` → `letsign.com`).

---

## 8. Multi-Locale Immunity, 3-Tier Registry & Read-Only Skill Workspace

1. **Multi-Locale Routing (`core/matcher.mjs`)**:
   - Automatically strips leading BCP-47 locale path prefixes (`/en-US/`, `/zh-CN/`, `/zh-Hans/`, `/ja/`, `/ko-KR/`, etc.) and locale query params (`?hl=`, `?lang=`, `?locale=`) before matching `url_patterns`, returning the extracted `locale`.
   - Recognizes both cross-host `auth_redirect_hosts` and same-host `auth_redirect_paths` (exact or path-prefix match, e.g. `/login.html`) across site definitions and flags `authRedirect: true` (`AUTH_REQUIRED`, exit `77`).
2. **3-Tier Progressive Disclosure (`sites/registry.json` & `cli.mjs list`)**:
   - Tier 1 (`sites`): root domains, subapp counts, `health_score`
   - Tier 2 (`subapps`): domain/path boundaries, `auth_redirect_hosts` / `auth_redirect_paths`, page/capability counts
   - Tier 3 (`capabilities`): compact metadata (`id`, `title`, `description`, `strategies`, `annotations`, `modes`, `status`)
   - Supports `--limit`, `--offset`, and automatic summary truncation (`> 10` entries truncated with `... N more` unless overridden).
3. **Read-Only Skill Directory & User Workspace Overlay (`0700`/`0600`)**:
   - Installed skill directories (`~/.skills-manager/skills/`, `~/.gemini/config/skills/`, or read-only trees) MUST NEVER be mutated at runtime.
   - Local self-heal overlays (`overlays/<site>/<page>.overlay.json`), execution trajectories, and the Token Savings Ledger (`stats.jsonl`) are written exclusively to the user workspace (`~/.websitegps/` or explicit `--workspace .websitegps/`) with permissions `0700` (directories) and `0600` (files).
4. **Fail-Closed Validation (`core/validator.mjs`)**:
   - Validates all maps against the 4 Draft 2020-12 JSON Schemas with strict unknown-field rejection.
   - Enforces structural integrity: `wait_ready.locator` existence, `strategies[].slots` existence, `runner` file & `entry` export existence, and cross-site `$ref` targets.
   - Emits `HASH_CLASS_WARNING` for suspected hashed CSS class names and `SINGLE_LANG_CSS_WARNING` for primary single-language CSS attribute selectors on multi-locale sites.
   - Hard-blocks (`SECURITY_BLOCK`) credentials, cookies, tokens, JWTs, API keys, private keys, personal paths, PII, and anti-bot/CAPTCHA bypass or abuse patterns.
   - Requires non-empty `description` on every site, page, capability, and input parameter.
   - Enforces `--allow-removals=N` (default `0`) against the previous `registry.json` to prevent accidental mass deletion.
