---
name: websitegps
description: Browser-agnostic, model-agnostic GPS navigation and self-healing capability priors for AI browser agents. Use when automating, reading, or authoring on websites to get O(1) route matching, 6-strategy fallback execution (WebMCP / page_state / page_fetch / page_bridge / dom_extract / slot_workflow), in-page zero-dependency DOM radar compression, 0-token local fingerprint self-healing, and token savings telemetry.
---

# WebsiteGPS (`websitegps`)

**JIT Deterministic Navigation & Self-Healing Layer for Browser Agents** — works with any browser driver (Playwright, Chrome DevTools MCP, Puppeteer, `agent-browser`, `ego-browser`) and any LLM.

- **Hot path (mapped sites)** → O(1) root-domain match, minimal/0-token deterministic execution via verified priors and 6-strategy fallback.
- **UI drift (redesigned pages)** → 0-token local DOM fingerprint self-healing inside the page, verified write-back to your private workspace overlay (`~/.websitegps/`), plus optional `showOverlay()` Set-of-Marks visual fallback for drastic layout overhauls.
- **Cold path (unmapped sites)** → inject `core/dom_radar.js` for multi-root Shadow DOM / `<slot>` / iframe compression (85%+ token reduction), passive `netTapStart()` JSON shape API discovery, action-coupled delta diffs, and trajectory distillation into new verified maps.

---

## Non-Negotiable Operational Rules

1. **Read-Only Skill Directory**: NEVER write overlays, trajectories, caches, or logs inside an installed skill directory (`~/.skills-manager/skills/`, `~/.gemini/config/skills/`, or `node_modules`). Runtime writes go exclusively to the user workspace (`~/.websitegps/` or `--workspace <dir>`, `0700`/`0600`).
2. **Pure GPS Neutrality (Caller Decides Where to Stop)**: Maps declare factual available endpoints (`modes`: `read`, `draft`, `ready_handoff`, `submit`, `checkpoint`) and W3C WebMCP annotations (`consequentialHint`, `readOnlyHint`, `untrustedContentHint`, `debugging`) without prescribing a hardcoded `default_mode`. **The caller or user decides which steps to execute and where to stop.**
3. **Post-Verify Gate Before Healing**: Never persist a self-healed locator until post-action goal verification succeeds (`verify.passed === true && verify.outcome === "ok"`) AND live DOM identity holds (`matches.length === 1 && matches[0] === targetEl`).
4. **Never Mask Failures**: Surface all 5 typed error codes (`ARGUMENT_ERROR`, `EMPTY_RESULT`, `AUTH_REQUIRED`, `SECURITY_BLOCK`, `EVAL_ERROR` with `body_head`). If write outcome is indeterminate, emit `outcome: "unknown"` and forbid automatic retries.
5. **WebMCP Security Contract**: Probe `document.modelContext` strictly (never `navigator.modelContext`). Fetch tools freshly per call (`await document.modelContext.getTools()`), filter `debugging: true`, verify `tool.origin === location.origin`, and isolate outputs marked `untrustedContentHint: true`.

---

## Standard Navigation Workflow (Progressive Disclosure)

### Step 1 — Match URL or Discover Capabilities (Low-Context 3-Tier)

```bash
# Match a live browser URL directly (O(1) eTLD+1 routing + locale stripping + overlay merge)
# Default strips bulky fingerprint blobs from LLM stdout (browser scripts import matchUrl() for full 0-token self-heal fingerprints)
node core/cli.mjs match "<current-url>" --compact   # ~150-250 tokens ultra-lean route brief (recommended for LLM prompts)
node core/cli.mjs match "<current-url>"             # full locators without fingerprint bloat (--include-fingerprints for raw dump)

# Progressive 3-tier browsing without loading full maps into context
node core/cli.mjs list                              # Tier 1: root domains & health scores
node core/cli.mjs list --site fanqienovel.com       # Tier 2: subapps (or flat capabilities)
node core/cli.mjs list --site douyin.com --subapp creator  # Tier 3: capabilities

# Inspect a single capability + its operational GUIDE.md
node core/cli.mjs inspect douyin.com/creator/publish_video
```

- If `match` exits `77` (`AUTH_REQUIRED`): URL landed on `auth_redirect_hosts`; pause and ask the user to log in.
- If `match` exits `66` (`EMPTY_RESULT`): unmapped site — skip straight to **Step 2 (Zero-Prior Exploration)** using `window.__gps.snapshot({ maxTokens: 1200, interactiveOnly: true })` + `{ withDiff: true }` incremental deltas so even unmapped / fallback runs cut token usage by 85%–98%.

### Step 2 — Inject Browser-Neutral `core/dom_radar.js`

Evaluate the contents of `core/dom_radar.js` in the active browser tab via **top-level CDP/driver script evaluation** (e.g., `page.evaluate(scriptSource)` or `addInitScript` — avoid nested `(0, eval)(scriptSource)` inside a callback, which strict CSP `unsafe-eval` and Trusted Types on GitHub, Reddit, and YouTube will block). It is idempotent, zero-dependency, DOM-clobbering-safe, and exposes `window.__gps`:

```js
// 1. Check native W3C WebMCP tools + declarative <form toolname>
await window.__gps.probeWebMCP();

// 2. Audit mapped page locators:
//    - Pass { selfHeal: false } for strict primary replay isolation
//    - Omit selfHeal (default true) when explicitly auditing/healing stale primaries
window.__gps.audit(page.locators, { selfHeal: false });
window.__gps.audit(page.locators);

// 3. Zero-prior compressed observation + optional Set-of-Marks visual fallback & passive API shape tap
window.__gps.snapshot({ maxTokens: 1200, interactiveOnly: false });
window.__gps.showOverlay();   // Temporary e0..eN viewport badges for multimodal vision fallback (hideOverlay() to remove)
window.__gps.netTapStart();   // Passive fetch/XHR tap -> netTapDump() returns redacted URLs + compact JSON shapes (no raw payload bloat)

// 4. Low-risk synthetic interaction atoms (convenient for simple sites / offline tests; support { withDiff: true }):
window.__gps.find({ role: "button", text: "暂存离开" });
window.__gps.setControlledValue("e4", "Draft Title", { withDiff: true });
window.__gps.fillRichParagraphs("e7", ["Paragraph 1", "Paragraph 2"], { withDiff: true });
window.__gps.dispatchMouseSequence("e12", { withDiff: true });
window.__gps.probeFloatingFeedback(); // excludes contenteditable/textarea editor bodies

// 5. Strict / high-risk platforms — native input only (recommended):
//    Lock out synthetic DOM events, get exact viewport rects, unmount __gps, and drive native input via core/human_motion.mjs:
window.__gps.setReadOnly(true);
const aimed = window.__gps.aim(page.locators);
window.__gps.dispose();
```

> **Optional Non-Intrusive Environment & Human Motion Slices**: Before acting on strict platforms, evaluate `core/env_probe.js` (zero DOM mutation, zero `window` footprint) and check risks via `node core/cli.mjs env-check --signals signals.json --report` (or `core/env_guard.mjs`). Feed `aim()` rects into `core/human_motion.mjs` (`createMotionDriver`) so your host browser driver (Playwright / Puppeteer / CDP / `ego-browser`) executes native `isTrusted: true` Bezier mouse moves, whole-notch wheel scrolling, and natural typing cadences.

### Step 3 — Execute the 6-Strategy Fallback Ladder

Follow the capability's ordered `strategies[]` and record `strategy_used`, `fell_back_from`, and `match_level`:

1. `webmcp_native` — `await window.__gps.executeWebMCP(toolName, args)`
2. `page_state` — read hydration payload (`__INITIAL_STATE__`, `__NEXT_DATA__`) via `runner.js`
3. `page_fetch` — same-origin authenticated `fetch` inside the page context via `runner.js`
4. `page_bridge` — Vue Pinia / React Fiber / closed Shadow DOM host hooks via `runner.js`
5. `dom_extract` — structured read via `window.__gps.resolveLocator(...)`
6. `slot_workflow` — fill required spine + optional slots via `window.__gps` atoms; respect `constraints` and `checkpoints`

### Step 4 — Verify, Apply Verified Self-Heal, and Record Telemetry

1. Run the capability's `verify` check (`floating_feedback` with `exclude_editable: true`, `dom_state`, `url_change`, `page_fetch`, or `output_schema`).
2. Only after `verify.passed === true && verify.outcome === "ok"`, wrap any `status: "healed"` item from `__gps.audit()` into `{ site_id, page_id, locator_name, heal, verify, vars? }` and feed it into `core/cli.mjs heal-apply`:

```bash
node core/cli.mjs heal-apply --input heal-event.json
```

   - Strips concrete runtime `vars` into `%var%` placeholders.
   - Writes to `~/.websitegps/overlays/<site>/<page>.overlay.json` (`0700`/`0600`) in `probation` first, promoting to `primary` after 2 clean verified hits (`cross_locale` also appends to `i18n[lang]`).
   - Failed verifications append candidates to capped `rejected[]` (max 20) to prevent repeat misfires.
3. Log token telemetry and inspect savings receipt:

```bash
node core/cli.mjs stats --record '{"site":"douyin.com","subapp":"creator","capability":"publish_video","strategy_used":"slot_workflow","match_level":"exact","baseline_tokens":6400,"actual_tokens":420,"healed":false}'
node core/cli.mjs stats --receipt
```

### Step 5 — Distill an Unmapped Site into a Verified Map

After exploring an unmapped site via `dom_radar.js` and recording a private JSONL trace (`~/.websitegps/traces/`):

```bash
# Compile Lean Path trace -> validated draft site map in user workspace (~/.websitegps/compiled-sites/)
node core/cli.mjs compile --trace ~/.websitegps/traces/new-site.jsonl --cap-id submit_item --vars '{"title":"Actual Title"}'

# Match workspace-compiled maps explicitly during zero-recovery replay
node core/cli.mjs match "https://example.org/submit" --sites-dir ~/.websitegps/compiled-sites

# After 1 clean zero-recovery replay (replay-report.json: {"verify_passed":true,"outcome":"ok","self_heal_disabled":true,"healed":false,"healed_count":0}), promote draft -> verified
node core/cli.mjs promote --site example.org --capability submit_item --replay replay-report.json --write-registry
```

---

## Error Codes & Retry Discipline

| Code | Exit | Action |
| :--- | :---: | :--- |
| `ARGUMENT_ERROR` | `2` | Fix CLI flags, input schema params, or `--allow-removals=N` |
| `EMPTY_RESULT` | `66` | Unmapped site/element; switch to `dom_radar.js` exploration |
| `AUTH_REQUIRED` | `77` | Session expired / SSO redirect; hand off to user login |
| `SECURITY_BLOCK` | `78` | Privacy/secret/abuse/origin/risk-control block; stop immediately |
| `EVAL_ERROR` | `1` | Inspect `body_head` and fall back to next strategy if permitted |

- `retry_policy: "as_is"` — safe to retry idempotently.
- `retry_policy: "check_first"` — check remote state (e.g. draft list) before retrying.
- `retry_policy: "never"` — irreversible write; never auto-retry (`outcome: "unknown"` always forbids retry).

---

## Maintenance & Validation Commands

```bash
npm test                                               # Run full offline test suite
npm run validate                                       # Fail-closed schema, security, hash-class & removal gate
node core/cli.mjs validate --write-registry            # Recompile 3-tier sites/registry.json
```

See [SPEC.md](SPEC.md) for the complete technical specification (scoring formulas, schemas, and protocol contracts).
