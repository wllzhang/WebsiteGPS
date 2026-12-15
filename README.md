<div align="center">

# 🧭 WebsiteGPS

### ⚡ Save Tokens · ⏱️ Save Time · 💰 Save Cost

**A battle-tested DOM toolkit & site-quirk map that helps developers and AI agents build and maintain deterministic browser CLI scripts**  
*Avoid real-world creator-portal traps (Shadow DOM / Wujie / ProseMirror / signed-API 406 / off-screen tabs) · Browser-agnostic · Model-agnostic · Zero runtime dependencies*

[![Node >= 20](https://img.shields.io/badge/Node-%3E%3D20-339933?logo=node.js&logoColor=white)](package.json)
[![Zero Dependencies](https://img.shields.io/badge/Zero_Runtime_Deps-0-brightgreen)](package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Community: LINUX DO](https://img.shields.io/badge/Community-LINUX_DO-0f172a?logo=linux&logoColor=white)](https://linux.do)

[English](README.md) · [简体中文](README.zh-CN.md) · [Agent Install Guide](INSTALL.md) · [Specification](SPEC.md) · [Agent Skill](SKILL.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [LINUX DO](https://linux.do)

</div>

---

## 🎯 Why WebsiteGPS?

> **The Two-Phase Reality**
> - **Build / Repair time (with AI)**: use `GUIDE.md`, `sites/` quirk maps, and `core/dom_radar.js` so coding agents write or repair deterministic automation scripts faster with fewer blind retries.
> - **Run time (production CLI, 0 LLM tokens)**: once codified into your own deterministic CLI scripts (using `core/dom_radar.js` / `env_probe.js` / `human_motion.mjs` + `sites/` selectors at runtime), repeated daily jobs execute at **0 LLM tokens** and seconds-level speed; for one-off generic public browsing or ready-made mainstream-site commands, use bare browser tools or dedicated CLI catalogs (e.g. OpenCLI) directly.

General-purpose A11y and vision browser agents excel at **cold-path exploration** on unfamiliar websites, but on **high-frequency, high-consequence workflows** (multi-step publishing, analytics dashboards, e-signing, webmail), letting an LLM re-read raw DOM or screenshots on every run **burns thousands of tokens, inflates cost, and stretches tasks into minutes** of repeated round-trips—while tripping over real-world Chinese creator-portal traps like Shadow DOM, Wujie micro-frontends, ProseMirror editors, signed-API HTTP 406 rejections, off-screen fake tabs, iframes, and hashed CSS classes.

WebsiteGPS is a **battle-tested DOM toolkit & site-quirk map** alongside your existing browser driver (Playwright MCP, Chrome DevTools MCP, Puppeteer, `agent-browser`, or `ego-browser`) — helping developers and AI agents **build, run, and maintain deterministic browser CLI scripts** instead of repeating multi-round DOM trial-and-error:

1. **Hot Paths (Mapped Sites) → O(1) Routing & Deterministic Execution**: Look up any URL by its real root domain (`eTLD+1`), strip locale prefixes, and follow a deterministic **6-strategy fallback chain** (`webmcp_native → page_state → page_fetch → page_bridge → dom_extract → slot_workflow`) with typed `AUTH_REQUIRED` / `SECURITY_BLOCK` / `outcome: "unknown"` guardrails.
2. **UI Drift (Redesigned Pages) → 0-Token In-Page Self-Healing + Vision Bridge**: `core/dom_radar.js` heals drifted selectors locally inside the browser via Dynamic Denominator Normalization + `ancestorSig` LCS + Top1–Top2 margin guards (normal `≥ 0.65 / 0.08`, cross-locale `≥ 0.78 / 0.10`), persisting verified heals only after post-action `verify` into your private `~/.websitegps/` overlay (`0700`/`0600`). When a page undergoes a structural overhaul, `window.__gps.showOverlay()` renders Set-of-Marks badges tied directly to the live `e0..eN` RefBook so multimodal vision models can step in seamlessly.
3. **Cold Paths (Unmapped Sites) → Low-Token Radar, Passive API Shape Tap & Distillation**: Inject `core/dom_radar.js` for multi-root Shadow DOM / `<slot>` / iframe compression (**90%+ token reduction**), action-coupled delta diffs (`{ withDiff: true }`), and passive `netTapStart()` JSON shape inference to discover `page_fetch` endpoints without dumping raw payloads—then compile clean Lean Path trajectories into validated `draft → verified` site maps (`core/compiler.mjs`).

### Heuristic Routing: Token & Latency Economics

Loading heavy site priors on every page is counterproductive for trivial tasks. WebsiteGPS draws an honest routing boundary across three execution paths (see [SKILL.md](SKILL.md)):

- **`direct_fast_path` (`runner.js` / `webmcp_native` / `page_state` / `page_fetch` / `page_bridge`)**: Runs directly in page context or via native WebMCP for **~0 DOM tokens and seconds-level execution**, skipping `GUIDE.md` and DOM snapshots entirely.
- **`guided_ui` (complex multi-step portals, Shadow DOM, multi-tab workflows, overlays)**: Pays a single compact prior (`match` default ~400 tokens + one `inspect`, ~1.5k tokens total) upfront to avoid 10x multi-round full-DOM snapshot, LLM round-trip latency, and retry snowballing.
- **`light_radar` (simple 1–3 step pages or unmapped sites)**: Skips prior docs altogether and stays lean and fast via `core/dom_radar.js` compressed snapshots and `{ withDiff: true }` incremental deltas.

---

## 🏗️ Architecture Overview

```mermaid
flowchart LR
  U["Browser URL"] --> M["core/matcher.mjs (O(1) eTLD+1 + URLPattern + Overlay)"]
  M -- "Site Hit" --> S["6-Strategy Ladder (WebMCP / State / Fetch / Bridge / DOM / Slots)"]
  M -- "Unmapped" --> R["core/dom_radar.js (Shadow / slot / iframe + Tiered maxTokens)"]
  S --> R
  R -- "Stale Locator" --> H["0-Token Local Fingerprint Self-Heal (Dynamic Denominator + Margin Guard)"]
  H -- "Post-Verify Passed" --> W["core/healer.mjs -> ~/.websitegps/overlays/ (0700/0600)"]
  R -- "New Site Trace" --> C["core/compiler.mjs (Lean Path -> Draft -> Zero-Recovery Promote)"]
  S --> T["core/stats.mjs (Local Token, Time & Cost Receipt)"]
```

### Three-Artifact Separation
- **`GUIDE.md`**: concise human/agent operational caveats, quirks, endpoints, and verification rules.
- **`*.json`**: strictly schema-validated declarative map data (`v: 1`, unknown or misspelled fields rejected via JSON Schema) — URL routes, 4 robust locator primitives (`role_name`, `anchored`, `text_bounds`, `css`), W3C WebMCP 4 annotations (`readOnlyHint`, `untrustedContentHint`, `consequentialHint`, `debugging`), form constraints, and element fingerprints.
- **`runner.js`** *(optional)*: pure zero-dependency browser-native JS for `page_state`, `page_fetch`, and `page_bridge` (Vue Pinia / React Fiber / closed shadowRoot host methods).

---

## 📊 Benchmarks (Live Controlled A/B + Offline CI Gates)

### 1. Live Controlled A/B (Real Browser · Real Agent Telemetry)

Measured on **2026-12-15** across 4 public, read-only web tasks inside real **Ego Lite (`ego-browser` v2.3.1)** using identical fresh-context agent runs (**Gemini 4 Neon**, sequential execution, `100%` identical extracted JSON on both arms). **Arm A (Bare)** was unhandicapped (free to use `page.snapshot()` and `page.evaluate()`); **Arm B (WebsiteGPS)** honestly paid its full cold-start overhead (`SKILL.md` + `cli.mjs match` + `inspect`) on every single run. Token counts are raw provider-billed totals (`uncached_input + cache_read + output`) from session transcripts:

| Live Public Task | Bare `ego-browser` (Turns · Total Tok · Wall) | WebsiteGPS + `ego-browser` (Turns · Total Tok · Wall) | Delta (`GPS vs Bare`) |
| :--- | :--- | :--- | :--- |
| 🎬 **YouTube Watch 1x** (`watch?v=dQw4w9WgXcQ`) | 9 turns · 207,612 tok · 75s | **6 turns · 154,629 tok** · 102s | **−33.3% turns · −25.5% tokens** |
| 📺 **Bilibili Video 1x** (`video/BV1GJ411x7h7`) | 9 turns · **171,974 tok** · 67s | **8 turns** · 187,877 tok · 67s | **−11.1% turns · +9.2% tokens** *(1-page cold-start break-even)* |
| 📦 **GitHub Repos 3x Batch** (`node`, `react`, `vscode`) | 12 turns · 350,413 tok · 106s | **8 turns · 181,858 tok** · 130s | **−33.3% turns · −48.1% tokens** (`−55.5%` ctx growth) |
| 🧩 **Reddit Shadow DOM Thread** (`r/pics/92dd8` + 5 comments) | 9 turns · 211,613 tok · 84s | **7 turns · 167,858 tok · 83s** | **−22.2% turns · −20.7% tokens · −1.2% wall** |
| **Total (4 Live Public Tasks)** | **39 turns · 941,612 tok · 332s** | **29 turns · 692,222 tok · 382s** | **−25.6% turns · −26.5% tokens** (`−14.8%` uncached in) |

> **Honest Takeaways:**
> - **Where WebsiteGPS wins biggest**: Multi-page batches (`−48.1%` tokens, `−55.5%` context growth on GitHub 3x) and Shadow DOM / heavy SPA extraction (`−20.7%` to `−25.5%` tokens, `−22%` to `−33%` fewer LLM turns).
> - **Where bare agents break even**: On a single-page read of a famous site whose JS state (`window.__INITIAL_STATE__`) a frontier LLM already knows from pretraining (Bilibili 1x), cold-loading `SKILL.md` + `match` + `inspect` adds `+9.2%` tokens — confirming why [SKILL.md](SKILL.md) routes trivial 1-step pages to `light_radar` instead of loading full priors.
> - **Wall-clock latency**: In cold single-session runs with a heavy reasoning model, upfront CLI lookup + script reasoning offset fewer round-trips (`382s` vs `332s`); wall-clock speedups materialize on multi-step interactive workflows and repeated/scripted runs where prior lookup is amortized.

### 2. Offline Component Micro-Benchmarks (`npm run benchmark` · CI Regression Gates)

Run `npm ci && npm run benchmark` locally to reproduce every deterministic CI metric below (offline Happy-DOM synthetic HTML fixtures against real `core/dom_radar.js`, `core/matcher.mjs`, and `sites/`). _Note: these are **single-step payload micro-benchmarks vs. raw HTML** (`chars/4` estimate) for CI regression gating—row 3 (`86 tok`) measures the `audit()` return payload only and excludes upfront `match`/`inspect` prior overhead (see the Live A/B table above for full multi-turn end-to-end token counts)._

| Micro-Benchmark Scenario | Raw HTML Baseline | WebsiteGPS | Measured Result | CI Gate |
| :--- | ---: | ---: | :--- | :---: |
| 🧩 Complex Shadow DOM Feed (40 noisy cards) | 6,157 tok | **403 tok** | **−93.45% payload** | ✅ ≥ 85% |
| 📡 Creator Workbench (Zero-Prior Radar) | 1,346 tok | **529 tok** | **−60.70% payload** | — |
| 🗺️ Creator Workbench (Mapped Prior `audit()` Return Only) | 1,346 tok | **86 tok** | **−93.61% payload** | — |
| ⚡ Action-Coupled Delta Diff (`withDiff: true`) | 529 tok | **16 tok** | **−96.98% vs full snapshot** | — |
| 🩹 0-Token DOM Mutation Self-Healing | 4 mutations | **4 / 4 healed** | **100% healed** (100% live identity) | ✅ ≥ 85% |
| 🛡️ Cross-Locale Ambiguous Sibling Guard (`zh → ja`) | 1 pair | **0 mis-clicks** | **0% mis-click** (`ambiguous_margin`) | ✅ = 0% |

> Full 20-mutation regression suite (`npm test`) additionally verifies **100% (20/20)** local self-healing hit rate and **0% (0/4)** cross-locale sibling mis-clicks.

### 🧾 Sample Offline Efficiency Receipt (`npm run benchmark`)

_Run `npm run benchmark` or `node core/cli.mjs stats --receipt`. Offline benchmarks measure token savings only (`Time Saved: 0.0s (est. vs baseline)` since live network/LLM round-trip latency is not simulated); live runs record wall-clock deltas and deduct failed/unknown run overhead into net savings via `node core/cli.mjs stats --record ...`._

```text
========================================
     WebsiteGPS Token Savings Receipt   
========================================
Runs Recorded   : 3 (ok: 3, heals: 1)
Map Hit Rate    : 66.7%
Baseline Tokens : 8,372
Actual Tokens   : 712
Tokens Saved    : 7,660 (91.5%) (est. vs baseline)
Time Saved      : 0.0s (est. vs baseline)
Est. Cost Saved : $0.0230 (@ $3/1M, net est.)
----------------------------------------
Top Sites (Tokens Saved):
  - creator.example.com: 5,754
  - douyin.com/creator: 1,260
  - weixin.qq.com/channels: 646
========================================
```

---

## 🚀 Quick Start (Node >= 20, Zero Runtime Dependencies)

### 🤖 Install with Your AI Agent (Recommended)

Copy and paste this prompt directly to Claude Code, Codex, Cursor, Antigravity, Gemini CLI, Windsurf, Cline, or OpenClaw (see [INSTALL.md](INSTALL.md)):

```text
Read https://raw.githubusercontent.com/wllzhang/WebsiteGPS/main/INSTALL.md and install WebsiteGPS as a skill for me.
```

> Or install directly via `npx skills add wllzhang/WebsiteGPS`, or clone manually below (no `npm install` needed at runtime).

### Manual CLI & Contributor Setup

```bash
git clone https://github.com/wllzhang/WebsiteGPS.git
cd WebsiteGPS

# 1. Inspect progressive 3-tier site registry (no npm install required; compact single-line JSON by default, add --pretty for indented JSON)
node core/cli.mjs list
node core/cli.mjs list --site fanqienovel.com --pretty
node core/cli.mjs inspect douyin.com/creator/publish_video

# 2. Match a live browser URL (default compact ~400 tokens; use --selectors / --slots for slim runtime locators, or --full / --include-fingerprints)
node core/cli.mjs match "https://creator.douyin.com/creator-micro/content/upload"
node core/cli.mjs match "https://creator.douyin.com/creator-micro/content/upload" --selectors
node core/cli.mjs match "https://creator.douyin.com/creator-micro/content/upload" --slots title_input,save_draft_btn
node core/cli.mjs match "https://creator.douyin.com/creator-micro/content/upload" --full --pretty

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

> **CLI Token-Slimming Flags:**
> - **Compact-by-default JSON & `--pretty`**: All JSON subcommands emit compact single-line JSON by default to minimize LLM context overhead; pass `--pretty` when you want indented output.
> - **`--selectors` & `--slots <a,b>` (`match`)**: Progressive locator disclosure (`--include-fingerprints` > `--full` > `--selectors` > default compact). `--selectors` strips prose/metadata/fingerprints while keeping runtime fields (`primary`, `fallbacks`, `i18n`, `root_hint`, `allow_methods`, `depends_on`, `modes`, `overlays`, `has_fingerprint`); when token budget is tight on large pages, pass `--slots <a,b>` (which implies `--selectors`) to return only the exact slots you need across `locators`, `modes`, and `overlays`.

### Browser Integration (Playwright / Chrome DevTools MCP / Puppeteer / `agent-browser` / `ego-browser`)

> **Recommended Browser:** While WebsiteGPS is browser-agnostic, we recommend pairing it with **[Ego Lite](https://lite.ego.app/)** (`ego-browser`) for native logged-in session reuse and smooth human-agent collaboration.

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

## 🗺️ Cold-Start Site Coverage Matrix

> **Offline CI Benchmarks vs. Live-Browser Verified Maps**
> - **Offline CI Benchmarks** (`npm run benchmark` / `npm test`): Deterministic Happy-DOM fixtures used for reproducible CI compression, self-healing, and regression gates.
> - **Live-Browser Verified Maps** (`🟢` verified below): `status: "verified"` requires real logged-in browser zero-recovery replay (`{ selfHeal: false }`) plus live-captured element fingerprints—not fixture-only checks. Maps without live replay stay `🟡 Draft`.

<!-- websitegps:matrix:start -->
| Site (`eTLD+1`) | Slices & Capabilities | Strategies | Status / Health |
| :--- | :--- | :--- | :---: |
| **amazon.com** | **kdp/** `publish_ebook` | `slot_workflow` | 🟡 Draft |
| **bilibili.com** | **member/** `publish_video`, `read_creator_analytics`<br>**www/** `read_video` | `page_state` · `page_fetch` · `dom_extract` · `slot_workflow` | 🟢 0.98 |
| **douyin.com** | **creator/** `publish_video`, `read_creator_analytics`<br>**www/** `search_videos` | `page_fetch` · `dom_extract` · `slot_workflow` | 🟢 0.98 |
| **fanqienovel.com** | **reader/** `read_book_meta`<br>**writer/** `initiate_contract_sign`, `publish_short_story`, `read_hot_stories`, `read_writer_analytics` | `page_state` · `page_fetch` · `dom_extract` · `slot_workflow` | 🟢 0.97 |
| **github.com** | `read_repo_meta` | `dom_extract` | 🟢 1.00 |
| **google.com** | **flow/** `generate_image`, `generate_video`, `inspect_project`, `upscale_video`<br>**mail/** `compose_email` *(draft)* | `dom_extract` · `slot_workflow` | 🟢 0.95 |
| **letsign.com** | `sign_contract` | `slot_workflow` | 🟢 0.96 |
| **linux.do** | `publish_topic`, `read_topic` | `page_fetch` · `dom_extract` · `slot_workflow` | 🟢 0.95 |
| **qq.com** | **mail/** `compose_email` | `slot_workflow` | 🟢 0.97 |
| **reddit.com** | `read_thread` | `page_fetch` · `dom_extract` | 🟢 1.00 |
| **v2ex.com** | `read_topic` | `dom_extract` | 🟢 1.00 |
| **weixin.qq.com** | **article/** `read_article`<br>**channels/** `publish_post`, `read_creator_analytics`<br>**mp/** `publish_article`, `read_creator_analytics` | `page_state` · `page_fetch` · `dom_extract` · `slot_workflow` | 🟢 0.98 |
| **x.com** | `publish_post` | `slot_workflow` | 🟢 0.95 |
| **xiaohongshu.com** | **creator/** `publish_note`, `read_creator_analytics`<br>**www/** `read_note` | `page_state` · `page_fetch` · `page_bridge` · `dom_extract` · `slot_workflow` | 🟢 0.98 |
| **ximalaya.com** | `publish_audio` | `slot_workflow` | 🟡 Draft |
| **xueqiu.com** | `read_stock_quote` | `page_fetch` · `dom_extract` | 🟢 1.00 |
| **youtube.com** | **studio/** `publish_video` *(draft)*<br>**www/** `read_video_meta` | `page_state` · `dom_extract` · `slot_workflow` | 🟢 1.00 |
| **zhihu.com** | `read_question_or_article` | `dom_extract` | 🟢 1.00 |

> Auto-generated from `sites/registry.json`: **18** root domains / **26** site slices / **38** capabilities (**34** verified · **4** draft, 100% schema & security validated).
<!-- websitegps:matrix:end -->

---

## 🔒 Security & Privacy Guarantees

- **Read-Only Installed Skill Protection**: `core/healer.mjs`, `core/trace.mjs`, and `core/compiler.mjs` refuse to mutate protected skill trees (`.skills-manager`, `.gemini/config/skills`, `node_modules`) and lock user workspace files (`~/.websitegps/`) to `0700`/`0600`.
- **Fail-Closed Static Security Scanner (`core/validator.mjs`)**: 100% blocks embedded JWTs, cookies, Bearer/Basic auth headers, session tokens, API keys, private keys, mobile numbers, personal emails, personal filesystem paths, and CAPTCHA/anti-bot bypass patterns (`SECURITY_BLOCK`, exit `78`).
- **User-Driven Endpoints (Pure GPS Neutrality)**: Maps expose factual `modes` (`read`, `draft`, `ready_handoff`, `submit`, `checkpoint`), `checkpoints`, and W3C WebMCP annotations (`consequentialHint`, `readOnlyHint`, `untrustedContentHint`, `debugging`) without prescribing a hardcoded `default_mode` — the caller/user decides which steps to run and where to stop.

---

## 🌐 Community & Acknowledgments

- Supported and discussed in the **[LINUX DO](https://linux.do)** open-source developer community. Contributions, site map PRs, and feedback are always welcome!

---

## 📄 License

MIT — see [LICENSE](LICENSE).
