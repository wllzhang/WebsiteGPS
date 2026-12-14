# WebsiteGPS (`websitegps`)

**JIT deterministic navigation, 0-token self-healing priors, and in-page DOM radar for AI Browser Agents** — browser-agnostic, model-agnostic, zero runtime dependencies.

[English](README.md) | [简体中文](README.zh-CN.md) | [Specification](SPEC.md) | [Agent Skill](SKILL.md) | [Contributing](CONTRIBUTING.md) | [Security](SECURITY.md)

---

## Why WebsiteGPS?

General-purpose A11y and vision browser agents excel at **cold-path exploration** on unfamiliar websites, but on **high-frequency, high-consequence workflows** (multi-step publishing, analytics dashboards, e-signing, webmail), re-reading raw DOM or screenshots on every turn wastes thousands of tokens, struggles with Shadow DOM / iframes / hashed CSS classes, and compounds per-step error rates.

WebsiteGPS acts as a **JIT deterministic acceleration & self-healing layer** alongside your existing browser agent (Playwright MCP, Chrome DevTools MCP, Puppeteer, `agent-browser`, or `ego-browser`):

1. **Hot Paths (Mapped Sites) → O(1) Routing & Deterministic Execution**: Look up any URL by its real root domain (`eTLD+1`), strip locale prefixes, and follow a deterministic **6-strategy fallback chain** (`webmcp_native → page_state → page_fetch → page_bridge → dom_extract → slot_workflow`) with typed `AUTH_REQUIRED` / `SECURITY_BLOCK` / `outcome: "unknown"` guardrails.
2. **UI Drift (Redesigned Pages) → 0-Token In-Page Self-Healing + Vision Bridge**: `core/dom_radar.js` heals drifted selectors locally inside the browser via Dynamic Denominator Normalization + `ancestorSig` LCS + Top1–Top2 margin guards (normal `≥ 0.65 / 0.08`, cross-locale `≥ 0.78 / 0.10`), persisting verified heals only after post-action `verify` into your private `~/.websitegps/` overlay (`0700`/`0600`). When a page undergoes a structural overhaul, `window.__gps.showOverlay()` renders Set-of-Marks badges tied directly to the live `e0..eN` RefBook so multimodal vision models can step in seamlessly.
3. **Cold Paths (Unmapped Sites) → Low-Token Radar, Passive API Shape Tap & Distillation**: Inject `core/dom_radar.js` for multi-root Shadow DOM / `<slot>` / iframe compression (**90%+ token reduction**), action-coupled delta diffs (`{ withDiff: true }`), and passive `netTapStart()` JSON shape inference to discover `page_fetch` endpoints without dumping raw payloads—then compile clean Lean Path trajectories into validated `draft → verified` site maps (`core/compiler.mjs`).

### Heuristic Routing & Token Economics

Loading heavy site priors on every page is counterproductive for trivial tasks. WebsiteGPS draws an honest routing boundary across three execution paths (see [SKILL.md](SKILL.md)):

- **`direct_fast_path` (`runner.js` / `webmcp_native` / `page_state` / `page_fetch` / `page_bridge`)**: Runs directly in page context or via native WebMCP for **~0 DOM tokens** and seconds-level execution, skipping `GUIDE.md` and DOM snapshots entirely.
- **`guided_ui` (complex multi-step portals, Shadow DOM, multi-tab workflows, overlays)**: Pays a single compact prior (`match` default ~400 tokens + one `inspect`, ~1.5k tokens total) upfront to avoid 10x multi-round full-DOM snapshot and retry snowballing.
- **`light_radar` (simple 1–3 step pages or unmapped sites)**: Skips prior docs altogether and stays lean via `core/dom_radar.js` compressed snapshots and `{ withDiff: true }` incremental deltas.

---

## Architecture Overview

```mermaid
flowchart LR
  U["Browser URL"] --> M["core/matcher.mjs (O(1) eTLD+1 + URLPattern + Overlay)"]
  M -- "Site Hit" --> S["6-Strategy Ladder (WebMCP / State / Fetch / Bridge / DOM / Slots)"]
  M -- "Unmapped" --> R["core/dom_radar.js (Shadow / slot / iframe + Tiered maxTokens)"]
  S --> R
  R -- "Stale Locator" --> H["0-Token Local Fingerprint Self-Heal (Dynamic Denominator + Margin Guard)"]
  H -- "Post-Verify Passed" --> W["core/healer.mjs -> ~/.websitegps/overlays/ (0700/0600)"]
  R -- "New Site Trace" --> C["core/compiler.mjs (Lean Path -> Draft -> Zero-Recovery Promote)"]
  S --> T["core/stats.mjs (Local Token Savings Receipt)"]
```

### Three-Artifact Separation
- **`GUIDE.md`**: concise human/agent operational caveats, quirks, endpoints, and verification rules.
- **`*.json`**: strict Draft 2020-12 versioned (`v: 1`, `additionalProperties: false`) declarative data — routes, 4 robust locator primitives (`role_name`, `anchored`, `text_bounds`, `css`), W3C WebMCP 4 annotations (`readOnlyHint`, `untrustedContentHint`, `consequentialHint`, `debugging`), constraints, and fingerprints.
- **`runner.js`** *(optional)*: pure zero-dependency browser-native JS for `page_state`, `page_fetch`, and `page_bridge` (Vue Pinia / React Fiber / closed shadowRoot host methods).

---

## Reproducible Benchmarks

Run `npm ci && npm run benchmark` locally to reproduce every number below (offline Happy-DOM against real `core/dom_radar.js`, `core/matcher.mjs`, and `sites/`):

| Benchmark | Baseline | WebsiteGPS | Improvement / Result | CI Gate |
| :--- | ---: | ---: | ---: | :---: |
| Complex Shadow DOM Feed (40 noisy cards) | 6,157 tok | 403 tok | **93.45% reduction** | >= 85% |
| Creator Workbench (Zero-Prior Radar) | 1,370 tok | 127 tok | **90.73% reduction** | — |
| Creator Workbench (Mapped Prior Audit) | 1,370 tok | 86 tok | **93.72% reduction** | — |
| Action-Coupled Delta Diff (`{ withDiff: true }`) | 127 tok | 16 tok | **87.4% vs full snapshot** | — |
| 0-Token DOM Mutation Self-Healing | 4 mutations | 4/4 healed | **100%** (100% live identity) | >= 85% |
| Cross-Locale Ambiguous Sibling Guard (`zh → ja`) | 1 ambiguous pair | 0 mis-clicks (`ambiguous_margin`) | **0% mis-click** | = 0% |

> Full 20-mutation regression suite (`npm test`) additionally verifies **100% (20/20)** local self-healing hit rate and **0% (0/4)** cross-locale sibling mis-clicks.

### Sample Offline Token Savings Receipt (`npm run benchmark` / `node core/cli.mjs stats --receipt`)

_Offline benchmark receipt reports measured token savings (`Time Saved: 0.0s` since live network/LLM latency is not simulated); live runs record wall-clock latency via `node core/cli.mjs stats --record ...`._

```text
========================================
     WebsiteGPS Token Savings Receipt   
========================================
Runs Recorded   : 3 (ok: 3, heals: 1)
Map Hit Rate    : 66.7%
Baseline Tokens : 8,410
Actual Tokens   : 727
Tokens Saved    : 7,683 (91.36%)
Time Saved      : 0.0s
Est. Cost Saved : $0.0230 (@ $3/1M)
----------------------------------------
Top Sites (Tokens Saved):
  - creator.example.com: 5,754
  - douyin.com/creator: 1,284
  - weixin.qq.com/channels: 645
========================================
```

---

## Quick Start (Node >= 20, Zero Runtime Dependencies)

```bash
git clone https://github.com/wllzhang/WebsiteGPS.git
cd WebsiteGPS

# 1. Inspect progressive 3-tier site registry (no npm install required)
node core/cli.mjs list
node core/cli.mjs list --site fanqienovel.com
node core/cli.mjs inspect douyin.com/creator/publish_video

# 2. Match a live browser URL (default compact ~400 tokens; add --full for all locators)
node core/cli.mjs match "https://creator.douyin.com/creator-micro/content/upload"
node core/cli.mjs match "https://creator.douyin.com/creator-micro/content/upload" --full

# 3. Install devDependencies (happy-dom only) and run tests, validator, doctor & benchmark
npm ci
npm test
npm run validate
npm run doctor
npm run benchmark:ci

# 4. Distill a new site exploration JSONL trace into a validated draft -> verified map
node core/cli.mjs compile --trace ~/.websitegps/traces/new-site.jsonl --cap-id submit_item
node core/cli.mjs promote --site example.org --capability submit_item --replay replay.json --write-registry
```

### Browser Integration (Playwright / Chrome DevTools MCP / Puppeteer / `agent-browser` / `ego-browser`)
Evaluate `core/dom_radar.js` once in any browser tab to attach `window.__gps` (mounted non-enumerably so `Object.keys(window)` stays clean):

```js
await window.__gps.probeWebMCP();                              // Strict document.modelContext + <form toolname>
window.__gps.audit(page.locators, { selfHeal: false });        // Isolated primary replay
window.__gps.audit(page.locators);                             // 0-token fingerprint self-healing (when live fingerprints exist)
window.__gps.snapshot({ maxTokens: 1200 });                    // Tiered compression + modal scoping + password masking

// Hybrid vision fallback & passive same-origin API discovery:
window.__gps.showOverlay();                                    // Set-of-Marks badges aligned with e0..eN (hideOverlay() to clear)
window.__gps.netTapStart();                                    // Passive fetch/XHR tap -> netTapDump() yields redacted JSON shapes

// Strict / high-risk platforms: read-only aiming + native input via core/human_motion.mjs
window.__gps.setReadOnly(true);
const aimed = window.__gps.aim(page.locators);                 // Exact viewport rects for native drivers
window.__gps.dispose();                                        // Clean unmount: removes overlay, restores fetch/XHR, zero window trace
```

### Optional Non-Intrusive Slices (Cross-Platform & Driver-Agnostic)
- **Read-Only Environment Risk Probe (`core/env_probe.js` + `core/env_guard.mjs`)**: Zero-DOM-mutation, zero-`window`-footprint diagnostic IIFE + evaluator (`node core/cli.mjs env-check --signals signals.json --report`) checking `webdriver`, CDP leaks, automation globals, visibility/focus, WebGL hardware acceleration, and region/locale alignment.
- **Humanized Motion & Cadence Planner (`core/human_motion.mjs`)**: Zero-dependency Fitts' Law Bezier pointer trajectories, overshoot, natural `rect` target sampling, cross-OS whole-notch wheel physics (macOS 40px / Windows 100px / Linux 120px), and CHI 2018 keystroke / CJK IME phrase chunking via `createMotionDriver(adapter)` for any native `isTrusted: true` browser or OS driver.

---

## Cold-Start Site Coverage Matrix

<!-- websitegps:matrix:start -->
| Root Domain (`eTLD+1`) | Layout | Subapps | Capabilities | Strategies | Health |
| :--- | :---: | :--- | :--- | :--- | :---: |
| `amazon.com` | multi-app | `kdp/` | `publish_ebook` | `slot_workflow` | — |
| `bilibili.com` | multi-app | `member/`, `www/` | `publish_video`, `read_creator_analytics`, `read_video` | `slot_workflow`, `page_fetch`, `dom_extract`, `page_state` | 0.98 |
| `douyin.com` | multi-app | `creator/`, `www/` | `publish_video`, `read_creator_analytics`, `search_videos` | `slot_workflow`, `page_fetch`, `dom_extract` | 0.98 |
| `fanqienovel.com` | multi-app | `reader/`, `writer/` | `read_book_meta`, `initiate_contract_sign`, `publish_short_story`, `read_hot_stories`, `read_writer_analytics` | `page_state`, `dom_extract`, `slot_workflow`, `page_fetch` | 0.97 |
| `github.com` | flat | *(flat)* | `read_repo_meta` | `dom_extract` | 1.00 |
| `google.com` | multi-app | `flow/`, `mail/` | `generate_image`, `generate_video`, `inspect_project`, `upscale_video`, `compose_email` | `slot_workflow`, `dom_extract` | 0.95 |
| `letsign.com` | flat | *(flat)* | `sign_contract` | `slot_workflow` | 0.96 |
| `qq.com` | multi-app | `mail/` | `compose_email` | `slot_workflow` | 0.97 |
| `reddit.com` | flat | *(flat)* | `read_thread` | `page_fetch`, `dom_extract` | 1.00 |
| `v2ex.com` | flat | *(flat)* | `read_topic` | `dom_extract` | 1.00 |
| `weixin.qq.com` | multi-app | `article/`, `channels/`, `mp/` | `read_article`, `publish_post`, `read_creator_analytics`, `publish_article`, `read_creator_analytics` | `dom_extract`, `slot_workflow`, `page_fetch`, `page_state` | 0.98 |
| `x.com` | flat | *(flat)* | `publish_post` | `slot_workflow` | — |
| `xiaohongshu.com` | multi-app | `creator/`, `www/` | `publish_note`, `read_creator_analytics`, `read_note` | `page_bridge`, `slot_workflow`, `page_fetch`, `dom_extract`, `page_state` | 0.98 |
| `ximalaya.com` | flat | *(flat)* | `publish_audio` | `slot_workflow` | — |
| `xueqiu.com` | flat | *(flat)* | `read_stock_quote` | `page_fetch`, `dom_extract` | 1.00 |
| `youtube.com` | multi-app | `studio/`, `www/` | `publish_video`, `read_video_meta` | `slot_workflow`, `page_state`, `dom_extract` | 1.00 |
| `zhihu.com` | flat | *(flat)* | `read_question_or_article` | `dom_extract` | 1.00 |

> Auto-generated from `sites/registry.json`: **17** root domains / **25** site slices / **36** capabilities (100% schema & security validated).
<!-- websitegps:matrix:end -->

---

## Security & Privacy Guarantees

- **Read-Only Installed Skill Protection**: `core/healer.mjs`, `core/trace.mjs`, and `core/compiler.mjs` refuse to mutate protected skill trees (`.skills-manager`, `.gemini/config/skills`, `node_modules`) and lock user workspace files (`~/.websitegps/`) to `0700`/`0600`.
- **Fail-Closed Static Security Scanner (`core/validator.mjs`)**: 100% blocks embedded JWTs, cookies, Bearer/Basic auth headers, session tokens, API keys, private keys, mobile numbers, personal emails, personal filesystem paths, and CAPTCHA/anti-bot bypass patterns (`SECURITY_BLOCK`, exit `78`).
- **User-Driven Endpoints (Pure GPS Neutrality)**: Maps expose factual `modes` (`read`, `draft`, `ready_handoff`, `submit`, `checkpoint`), `checkpoints`, and W3C WebMCP annotations (`consequentialHint`, `readOnlyHint`, `untrustedContentHint`, `debugging`) without prescribing a hardcoded `default_mode` — the caller/user decides which steps to run and where to stop.

---

## License

MIT — see [LICENSE](LICENSE).
