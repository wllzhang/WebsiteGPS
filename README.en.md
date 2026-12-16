<div align="center">

# 🧭 WebsiteGPS

**A battle-tested DOM toolkit & site-quirk map for building and maintaining deterministic browser CLI scripts**  
*Real-world Chinese creator-portal traps documented (Shadow DOM / Wujie / ProseMirror / signed-API 406 / off-screen tabs) · Browser-agnostic · Model-agnostic · Zero runtime dependencies*

[![Node >= 20](https://img.shields.io/badge/Node-%3E%3D20-339933?logo=node.js&logoColor=white)](package.json)
[![Zero Dependencies](https://img.shields.io/badge/Zero_Runtime_Deps-0-brightgreen)](package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Community: LINUX DO](https://img.shields.io/badge/Community-LINUX_DO-0f172a?logo=linux&logoColor=white)](https://linux.do)

[简体中文](README.md) · [English](README.en.md) · [Project SSOT](SSOT.md) · [Agent Install Guide](INSTALL.md) · [Specification](SPEC.md) · [Agent Skill](SKILL.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [LINUX DO](https://linux.do)

</div>

---

## 🎯 What Is This & When Should You Use It?

WebsiteGPS is **not** a live AI-browsing navigation framework, nor is it a general catalog of prebuilt public-site CLI commands.

Its real role splits cleanly across two phases:
- **Build / Repair time (AI-assisted)**: When writing or fixing automation scripts for complex portals (especially Chinese creator dashboards), developers and coding agents read the `GUIDE.md` quirk notes and `sites/` selectors here and reuse `core/dom_radar.js` primitives instead of burning rounds on blind trial-and-error.
- **Daily run time (deterministic CLI, 0 LLM tokens)**: Once codified into your own business CLI script, repeated daily jobs (publishing, analytics collection, e-signing) run directly against your browser driver + WebsiteGPS's pure JS DOM primitives — **0 LLM tokens, seconds-level execution**.

### Choosing the Right Tool for the Job

| Your Scenario | Recommended Approach | Why |
| :--- | :--- | :--- |
| **One-off casual browsing / quick lookup** | Use a bare browser directly (e.g., [Ego Lite](https://lite.ego.app/) / Playwright) | Loading site maps adds overhead; bare browsing is fastest |
| **Ready-made queries on mainstream sites (Zhihu / Bilibili / Weibo / etc.)** | Use an existing community CLI catalog (e.g., OpenCLI) directly | Ready-made commands already exist; don't reinvent them |
| **High-frequency portal workflows (publishing, e-signing, multi-platform drafts & analytics)** | Use WebsiteGPS **while building/repairing** deterministic CLI scripts; **run those scripts directly** every day | Avoids Shadow DOM / Wujie / ProseMirror / HTTP 406 traps when coding; runs at **0 LLM tokens** in production |

---

## 🧰 What's Inside?

Zero runtime dependencies (Node `>= 20`, ESM), organized into four practical, reusable building blocks:

1. **`sites/` Site-Quirk Guides & Locator Maps (Three-Artifact Layout)**
   - **`GUIDE.md`**: Concise, live-verified operational notes (e.g., Xiaohongshu signed datacenter HTTP 406 trap, WeChat Channels Wujie micro-frontend Shadow DOM, Douyin / WeChat MP rich-text editors, Fanqie Novel / LetSign multi-step signing workflows).
   - **`*.json`**: Schema-validated, privacy-scanned URL routes and robust locators (`role_name` / `anchored` / `text_bounds` / `css` plus live-captured element fingerprints), exposing factual `modes` without hardcoding a default terminal action.
   - **`runner.js`** *(optional)*: Zero-dependency browser-native JS helpers for `page_state`, `page_fetch`, and `page_bridge` extraction.
2. **`core/dom_radar.js` Single-File In-Page DOM Engine**
   - Zero dependencies; drop directly into Playwright, Puppeteer, Chrome DevTools MCP, `ego-browser`, or `agent-browser`.
   - Traverses nested Shadow DOM, `<slot>`, and same-origin iframes; includes 4 locator primitives, local fingerprint self-healing for minor UI drift, read-only viewport coordinate aiming (`aim()`) + zero-footprint teardown (`dispose()`), Set-of-Marks overlay (`showOverlay()`), and passive same-origin API shape capture (`netTapStart()`).
3. **`core/env_probe.js` + `core/env_guard.mjs` Read-Only Environment Check**
   - Zero-DOM-mutation, zero-`window`-footprint diagnostic probe + evaluator checking `webdriver`, CDP leaks, automation globals, tab visibility/focus, WebGL software rendering, and locale/proxy alignment.
4. **`core/human_motion.mjs` Driver-Agnostic Humanized Input Planner**
   - Pure math Fitts' Law Bezier pointer trajectories, natural target-rect sampling, cross-OS whole-notch wheel physics (macOS 40px / Windows 100px / Linux 120px), and keystroke / CJK IME pacing via `createMotionDriver(adapter)` for any `isTrusted: true` native browser driver.

---

## 🚀 Usage (Node >= 20, Zero Runtime Dependencies)

### Install as an Agent Skill (for AI-Assisted Script Building & Repair)

Send this prompt directly to Claude Code, Codex, Cursor, Antigravity, Gemini CLI, Windsurf, or OpenClaw (full steps in [INSTALL.md](INSTALL.md)):

```text
Read https://raw.githubusercontent.com/wllzhang/WebsiteGPS/main/INSTALL.md and install WebsiteGPS as a skill for me.
```

> Or install via `npx skills add wllzhang/WebsiteGPS`, or clone manually (no `npm install` needed at runtime).

### Workflow 1: Inspect Site Quirks & Locators Before Writing/Fixing Scripts

```bash
# Browse mapped sites and capabilities (compact single-line JSON by default; add --pretty to indent)
node core/cli.mjs list
node core/cli.mjs list --site xiaohongshu.com --pretty

# Read only the operational GUIDE.md for a specific capability
node core/cli.mjs inspect xiaohongshu.com/creator/read_creator_analytics --guide-only --raw

# Look up runtime selectors for a live URL (--selectors drops prose/fingerprints; --slots picks specific fields)
node core/cli.mjs match "https://creator.douyin.com/creator-micro/content/upload" --selectors
node core/cli.mjs match "https://creator.douyin.com/creator-micro/content/upload" --slots title_input,save_draft_btn --pretty
```

### Workflow 2: Use the DOM Toolkit Directly in Production CLI Scripts (0 LLM Tokens)

> **Recommended Browser:** WebsiteGPS is browser-agnostic; for local deterministic scripts reusing logged-in sessions, we recommend pairing it with **[Ego Lite](https://lite.ego.app/)** (`ego-browser`), and it works identically with Playwright, Puppeteer, or raw CDP.

Your Node or Python automation script loads `core/dom_radar.js` from disk and evaluates it in the target tab to attach a non-enumerable `window.__gps` handle (`Object.keys(window)` stays clean):

```js
// Resolve locators, verify, or aim read-only inside your deterministic script (0 LLM tokens)
window.__gps.resolveLocator(pageLocators.title_input);   // -> { found, el, ref, source }
window.__gps.audit(pageLocators, { selfHeal: false });   // Strict replay (omit selfHeal for local fingerprint self-heal)

// Recommended for strict portals: read-only aiming + clean unmount + native input via core/human_motion.mjs
window.__gps.setReadOnly(true);
const aimed = window.__gps.aim(pageLocators);
window.__gps.dispose();                                  // Clean unmount, zero window trace

// Helpful while building or repairing a script:
window.__gps.snapshot({ maxTokens: 1200, interactiveOnly: true }); // Shadow DOM / iframe interactive snapshot
window.__gps.showOverlay();                              // Set-of-Marks badges aligned with e0..eN (hideOverlay() to clear)
window.__gps.netTapStart();                              // Passive fetch/XHR tap -> netTapDump() redacted JSON shapes
```

Optional slices:
- **Shared read-only bridge helpers**: `import { resolveWebsiteGpsHome, loadSiteBundle, injectDomRadar, runPageEnvCheck, createCdpMotionAdapter } from 'websitegps/bridge-utils'` for safe skill discovery, traversal-safe asset loading, top-level CDP injection, and log redaction.
- **Read-only environment probe**: evaluate `core/env_probe.js` in page and run `node core/cli.mjs env-check --signals signals.json --report`.
- **Humanized motion**: `import { createMotionDriver } from 'websitegps/human-motion'` and wrap your driver's native mouse/keyboard primitives.

### Contributing & Local Verification

After editing `sites/` maps or `core/` modules, install the dev-only dependency (`happy-dom`) and run the full offline verification suite:

```bash
npm ci
npm run validate:registry
npm run matrix:check
npm run doctor
npm test
```

---

## 🗺️ Site Coverage Matrix

> **Verification Standard**: Entries marked `🟢` below have passed live logged-in browser zero-recovery replay (`{ selfHeal: false }`) with live-captured element fingerprints. Maps not yet replayed in a real browser stay `🟡 Draft`.

<!-- websitegps:matrix:start -->
| Site (`eTLD+1`) | Slices & Capabilities | Strategies | Status / Health |
| :--- | :--- | :--- | :---: |
| **amazon.com** | **kdp/** `publish_ebook` | `slot_workflow` | 🟡 Draft |
| **bilibili.com** | **member/** `manage_comments`, `publish_video`, `read_creator_analytics`<br>**www/** `read_video` | `page_state` · `page_fetch` · `dom_extract` · `slot_workflow` | 🟢 0.98 |
| **douyin.com** | **creator/** `manage_comments`, `publish_video`, `read_creator_analytics`<br>**www/** `search_videos` | `page_fetch` · `dom_extract` · `slot_workflow` | 🟢 0.98 |
| **fanqienovel.com** | **reader/** `read_book_meta`<br>**writer/** `initiate_contract_sign`, `publish_short_story`, `read_hot_stories`, `read_writer_analytics` | `page_state` · `page_fetch` · `dom_extract` · `slot_workflow` | 🟢 0.97 |
| **github.com** | `read_repo_meta` | `dom_extract` | 🟢 1.00 |
| **google.com** | **flow/** `generate_image`, `generate_video`, `inspect_project`, `upscale_video`<br>**mail/** `compose_email` *(draft)* | `dom_extract` · `slot_workflow` | 🟢 0.95 |
| **letsign.com** | `sign_contract` | `slot_workflow` | 🟢 0.96 |
| **linux.do** | `publish_topic`, `read_topic` | `page_fetch` · `dom_extract` · `slot_workflow` | 🟢 0.95 |
| **qq.com** | **mail/** `compose_email` | `slot_workflow` | 🟢 0.97 |
| **reddit.com** | `read_thread` | `page_fetch` · `dom_extract` | 🟢 1.00 |
| **v2ex.com** | `read_topic` | `dom_extract` | 🟢 1.00 |
| **weixin.qq.com** | **article/** `read_article`<br>**channels/** `manage_comments`, `publish_post`, `read_creator_analytics`<br>**mp/** `manage_comments`, `publish_article`, `read_creator_analytics` | `page_state` · `page_fetch` · `dom_extract` · `slot_workflow` | 🟢 0.98 |
| **x.com** | `engage_post` *(draft)*, `publish_post`, `read_timeline_and_notifications` *(draft)* | `dom_extract` · `slot_workflow` | 🟢 0.95 |
| **xiaohongshu.com** | **creator/** `manage_comments`, `publish_note`, `read_creator_analytics`<br>**www/** `read_note` | `page_state` · `page_fetch` · `page_bridge` · `dom_extract` · `slot_workflow` | 🟢 0.98 |
| **ximalaya.com** | `publish_audio` | `slot_workflow` | 🟡 Draft |
| **xueqiu.com** | `read_stock_quote` | `page_fetch` · `dom_extract` | 🟢 1.00 |
| **youtube.com** | **studio/** `publish_video` *(draft)*<br>**www/** `read_video_meta` | `page_state` · `dom_extract` · `slot_workflow` | 🟢 1.00 |
| **zhihu.com** | `read_question_or_article` | `dom_extract` | 🟢 1.00 |

> Auto-generated from `sites/registry.json`: **18** root domains / **26** site slices / **45** capabilities (**34** verified · **11** draft, 100% schema & security validated).
<!-- websitegps:matrix:end -->

---

## 🔒 Security, Privacy & Neutrality

- **Read-Only Installed Skill Protection**: Runtime overlays, traces, and local state never mutate protected skill directories (`.skills-manager`, `.gemini/config/skills`, `node_modules`); all local writes go to `~/.websitegps/` with `0700`/`0600` permissions.
- **Fail-Closed Static Security Scanner (`core/validator.mjs`)**: Blocks embedded JWTs, cookies, Bearer/Basic auth headers, session tokens, API keys, private keys, mobile numbers, personal emails, local filesystem paths, and CAPTCHA/anti-bot bypass patterns (`SECURITY_BLOCK`, exit `78`).
- **Pure Map Neutrality**: Site maps declare factual `modes` (`read`, `draft`, `ready_handoff`, `submit`, `checkpoint`) without prescribing a hardcoded `default_mode` — the calling script and user decide which steps to run and where to stop.

---

## 🌐 Community & License

- Supported and discussed in the **[LINUX DO](https://linux.do)** open-source developer community. PRs adding or updating real-world site quirk notes and verified locator maps are welcome.
- MIT — see [LICENSE](LICENSE).
