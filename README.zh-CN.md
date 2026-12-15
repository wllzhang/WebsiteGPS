<div align="center">

# 🧭 WebsiteGPS

### ⚡ 省 Token · ⏱️ 省时间 · 💰 省费用

**帮你和 AI 更快写出、更好维护确定性浏览器 CLI 脚本的实战 DOM 底座与避坑地图**  
*覆盖中文创作者平台真实坑位（Shadow DOM / Wujie / ProseMirror / 签名接口 406 / 离屏假 Tab）· 浏览器中立 · 模型中立 · 零运行时依赖*

[![Node >= 20](https://img.shields.io/badge/Node-%3E%3D20-339933?logo=node.js&logoColor=white)](package.json)
[![Zero Dependencies](https://img.shields.io/badge/Zero_Runtime_Deps-0-brightgreen)](package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![社区支持: LINUX DO](https://img.shields.io/badge/社区支持-LINUX_DO-0f172a?logo=linux&logoColor=white)](https://linux.do)

[English](README.md) · [简体中文](README.zh-CN.md) · [Agent 安装指南](INSTALL.md) · [完整技术规范](SPEC.md) · [Agent Skill 入口](SKILL.md) · [贡献指南](CONTRIBUTING.md) · [安全政策](SECURITY.md) · [LINUX DO](https://linux.do)

</div>

---

## 🎯 为什么需要 WebsiteGPS？

> **两阶段真实定位（开发 vs. 运行）**
> - **开发 / 修脚本阶段（AI 辅助）**：编码 Agent 查阅 `GUIDE.md`、`sites/` 避坑地图并调用 `core/dom_radar.js` DOM 零件，少走盲试弯路，更快写出或修复确定性自动化脚本。
> - **日常运行阶段（生产 CLI 直跑，0 大模型 Token）**：一旦固化成业务 CLI 脚本（运行时直接复用 `core/dom_radar.js` / `env_probe.js` / `human_motion.mjs` 与 `sites/` 定位器），每日重复任务实现 **0 大模型 Token**、秒级稳定执行；一次性普通浏览直接裸用浏览器即可，大众站通用命令可直接用 OpenCLI 等社区工具，不重复造轮子。

通用 A11y / 视觉浏览器 Agent 擅长**冷路径临时探索**陌生网站；但到了**高频、多步、高后果**的真实生产任务（多端创作者后台发布、数据巡检、电子签约、网页邮箱），每次都让大模型重吞整页 DOM 或截图不仅**白烧数千 Token、拉高费用**，还会因为多轮推理往返与反复试错**拖慢到分钟级耗时**，并反复踩进中文创作者平台的真实坑位——Shadow DOM、Wujie 微前端、ProseMirror 富文本、签名接口 406、离屏假 Tab、iframe 与哈希类名。

WebsiteGPS 定位为**帮你和 AI 更快写出、更好维护确定性浏览器 CLI 脚本的实战 DOM 底座与避坑地图**，可配合已有浏览器驱动（Playwright MCP、Chrome DevTools MCP、Puppeteer、`agent-browser`、`ego-browser`）使用，用可沉淀的确定性零件与站点地图替代每轮重复摸索：

1. **热路径（命中已收录地图）→ O(1) 路由 + 确定性直达**：直接按地址栏真实根域名（`eTLD+1`）定位切片，自动剥离多语言路径，按 **6 级策略降级链**执行（`webmcp_native → page_state → page_fetch → page_bridge → dom_extract → slot_workflow`），内置 `AUTH_REQUIRED` / `SECURITY_BLOCK` / `outcome: "unknown"` 防误操作护栏。
2. **UI 漂移（网站改版）→ 浏览器内 0-Token 自愈 + 视觉桥接兜底**：`core/dom_radar.js` 基于动态分母归一化 + `ancestorSig` LCS + Top1–Top2 Margin 护栏（常规 `≥ 0.65 / 0.08`，跨语言 `≥ 0.78 / 0.10`）原地完成 0-Token 自愈，仅在动作后 `verify` 通过后写入私密工作区覆盖层（`~/.websitegps/overlays/`，`0700`/`0600`）。遇到彻底重构或视觉歧义时，调用 `window.__gps.showOverlay()` 即可一键叠加与 `e0..eN` RefBook 对齐的 Set-of-Marks 编号框，无缝交由多模态视觉模型兜底。
3. **冷路径（陌生网站）→ 低 Token 雷达、被动 API 结构嗅探与轨迹蒸馏**：注入单文件纯 JS `core/dom_radar.js` 穿透 Shadow DOM / `<slot>` / 同源 iframe（**90%+ Token 压缩率**），配合动作耦合增量 Diff（`{ withDiff: true }`）与可选被动网络嗅探 `netTapStart()`（自动输出脱敏 URL 与精简 JSON Shape 摘要，不吐原始大响应），跑通后由 `core/compiler.mjs` 经 Lean Path 去噪与原子回滚编译为 `draft` 地图，零自愈干净复跑后晋升 `verified`。

### 启发式路由：Token 与耗时边界

并非所有页面都该预加载完整站点先验——对简单短任务而言，重先验本身就是冗余开销。WebsiteGPS 明确划出三条执行路径的真实边界（详见 [SKILL.md](SKILL.md)）：

- **`direct_fast_path`（`runner.js` / `webmcp_native` / `page_state` / `page_fetch` / `page_bridge`）**：直连页面 API 或原生 WebMCP 工具，跳过 `GUIDE.md` 与 DOM 快照，实现 **~0 DOM Token 与秒级执行**。
- **`guided_ui`（复杂多步后台、Shadow DOM、多标签与弹窗/强约束表单）**：通过默认精简的 `match`（~400 Token）加单次 `inspect` 投入约 **~1.5k Token 先验**，避免多轮整页快照、LLM 往返耗时与重试雪球导致的 10 倍上下文膨胀。
- **`light_radar`（1–3 步简单页面或未收录站点）**：跳过先验文档，直接用 `core/dom_radar.js` 压缩快照与 `{ withDiff: true }` 增量 Diff 保持轻快。

---

## 🏗️ 架构总览

```mermaid
flowchart LR
  U["浏览器 URL"] --> M["core/matcher.mjs (O(1) eTLD+1 + URLPattern + 工作区 Overlay)"]
  M -- "命中地图" --> S["6 级策略降级链 (WebMCP / State / Fetch / Bridge / DOM / Slots)"]
  M -- "未收录站" --> R["core/dom_radar.js (Shadow / slot / iframe + 分层 maxTokens)"]
  S --> R
  R -- "主锚点失效" --> H["0-Token 本地指纹自愈 (动态分母 + Margin 护栏)"]
  H -- "Verify 通过" --> W["core/healer.mjs -> ~/.websitegps/overlays/ (0700/0600)"]
  R -- "新站轨迹" --> C["core/compiler.mjs (Lean Path -> Draft -> 零自愈晋升 Verified)"]
  S --> T["core/stats.mjs (本地效能账本：省 Token / 省时间 / 省费用)"]
```

### 三件套各司其职
- **`GUIDE.md`**：人/AI 精简避坑手册、前置条件、可选终点与验收口径。
- **`*.json`**：结构化地图数据（带版本 `v: 1` 与严格 JSON Schema 校验，自动拦截拼写错误与未知字段）——声明 URL 路由、4 类高鲁棒定位原语（`role_name` / `anchored` / `text_bounds` / `css`）、W3C WebMCP 权限注解、字数/Emoji/互斥约束与元素指纹。
- **`runner.js`** *（可选）*：纯浏览器原生零依赖 JS，专治 `page_state`、`page_fetch` 与 `page_bridge`（Vue Pinia / React Fiber / closed shadowRoot 宿主方法）。

---

## 📊 基准评测（真机实测对照 + 离线 CI 回归门控）

### 1. 真机受控 A/B 对照实测（真浏览器 · 真实 Agent 账单）

实测日期：**2026-12-15**，在真实 **Ego Lite（`ego-browser` v2.3.1）** 浏览器中对 4 个完全公开的只读网页任务做同台对照（同一模型 **Gemini 4 Neon**、每次全新空上下文会话、顺序串行执行，两组提取结果 JSON 100% 一致）。**裸跑组不设任何限制**（可自由使用 `page.snapshot()` 与 `page.evaluate()`）；**WebsiteGPS 组每次都老实承担完整的冷启动先验开销**（读 `SKILL.md` + `cli.mjs match` + `inspect`）。Token 为会话日志直接记录的模型真实账单总计（`uncached_input + cache_read + output`）：

| 真机公开任务 | 裸跑 `ego-browser`（轮次 · 总 Token · 耗时） | WebsiteGPS + `ego-browser`（轮次 · 总 Token · 耗时） | 实测变化（`GPS vs 裸跑`） |
| :--- | :--- | :--- | :--- |
| 🎬 **YouTube 单页提取**（`watch?v=dQw4w9WgXcQ`） | 9 轮 · 207,612 tok · 75s | **6 轮 · 154,629 tok** · 102s | **↓ 33.3% 轮次 · ↓ 25.5% Token** |
| 📺 **Bilibili 单页提取**（`video/BV1GJ411x7h7`） | 9 轮 · **171,974 tok** · 67s | **8 轮** · 187,877 tok · 67s | **↓ 11.1% 轮次 · ↑ 9.2% Token** *（单页冷启动盈亏平衡案例）* |
| 📦 **GitHub 3 仓库批量提取**（`node`、`react`、`vscode`） | 12 轮 · 350,413 tok · 106s | **8 轮 · 181,858 tok** · 130s | **↓ 33.3% 轮次 · ↓ 48.1% Token**（上下文增量 **↓ 55.5%**） |
| 🧩 **Reddit Shadow DOM 长帖 + 5 条评论**（`r/pics/92dd8`） | 9 轮 · 211,613 tok · 84s | **7 轮 · 167,858 tok · 83s** | **↓ 22.2% 轮次 · ↓ 20.7% Token · ↓ 1.2% 耗时** |
| **4 项公开任务合计** | **39 轮 · 941,612 tok · 332s** | **29 轮 · 692,222 tok · 382s** | **↓ 25.6% 轮次 · ↓ 26.5% 总 Token**（非缓存输入 **↓ 14.8%**） |

> **诚实复盘：**
> - **真正大幅省 Token 的场景**：多页批量任务（GitHub 3 仓库总 Token **↓ 48.1%**、上下文增量 **↓ 55.5%**）以及 Shadow DOM / 重型 SPA（Reddit / YouTube 轮次 **↓ 22%–33%**、总 Token **↓ 20.7%–25.5%**）。
> - **单页冷启动的真实边界**：对于 B 站这种大模型预训练阶段早已背熟 `window.__INITIAL_STATE__` 的单页读任务，单次冷加载 `SKILL.md` + `match` + `inspect` 会多花 `+9.2%` Token——这也印证了 [SKILL.md](SKILL.md) 明确要求「1–3 步简单页跳过先验、直接走 `light_radar`」的路由边界。
> - **壁钟耗时说明**：在重推理模型的单次冷启动会话里，前置 CLI 查询与写脚本思考时间会抵消部分往返节省（`382s` vs `332s`）；真正的提速主要体现在多步复杂交互（避免盲摸返工）与批量/脚本化复用场景。

### 2. 离线核心组件微基准（`npm run benchmark` · CI 回归门控）

在本地执行 `npm ci && npm run benchmark` 可 100% 复现以下离线指标（基于 Happy-DOM 合成 HTML 夹具实跑 `core/dom_radar.js`、`core/matcher.mjs` 与正式 `sites/` 地图）。_注：下表为**单步载荷对比原始 HTML**（`chars/4` 估算）的 CI 防退化门控——其中第 3 行（`86 tok`）仅统计单次 `audit()` 返回体，不含前置 `match`/`inspect` 起步先验（完整多轮端到端账单见上方真机实测表）。_

| 微基准场景 | 原始 HTML 基线 | WebsiteGPS | 实测结果 | CI 门控 |
| :--- | ---: | ---: | :--- | :---: |
| 🧩 复杂 Shadow DOM 列表（40 张噪声卡片） | 6,157 tok | **403 tok** | **↓ 93.45% 载荷** | ✅ ≥ 85% |
| 📡 创作者工作台（零先验 `dom_radar` 快照） | 1,346 tok | **529 tok** | **↓ 60.70% 载荷** | — |
| 🗺️ 创作者工作台（命中地图单次 `audit()` 返回体） | 1,346 tok | **86 tok** | **↓ 93.61% 载荷** | — |
| ⚡ 动作耦合增量 Diff（`withDiff: true`） | 529 tok | **16 tok** | **↓ 96.98% vs 全量快照** | — |
| 🩹 0-Token 本地 DOM 突变自愈 | 4 项突变 | **4 / 4 命中** | **100% 自愈**（零误配） | ✅ ≥ 85% |
| 🛡️ 跨语言歧义同级按钮防护（`zh → ja`） | 1 组歧义对 | **0 误点** | **0% 误点**（`ambiguous_margin`） | ✅ = 0% |

> `npm test` 中的 20 项完整 DOM 突变回归测试进一步验证了 **100%（20/20）** 本地 0-Token 自愈命中率与 **0%（0/4）** 跨语言歧义误点率。

### 🧾 离线实测效能小票样例（`npm run benchmark`）

_通过 `npm run benchmark` 或 `node core/cli.mjs stats --receipt` 查看。离线基准仅统计实测 Token 节省（因未模拟线上网络与 LLM 往返耗时，`Time Saved` 显示 `0.0s (est. vs baseline)`）；线上真实执行时通过 `node core/cli.mjs stats --record ...` 会记录真实耗时差，并将失败/未知结果的消耗扣除计入净节省。_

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

## 🚀 5 分钟快速上手（Node >= 20，零运行时依赖）

### 🤖 直接让你的 AI Agent 自动安装（推荐）

把下面这句话直接发给 Claude Code、Codex、Cursor、Antigravity、Gemini CLI、Windsurf、Cline 或 OpenClaw 即可自动完成安装与体检（完整机器可读步骤见 [INSTALL.md](INSTALL.md)）：

```text
请阅读 https://raw.githubusercontent.com/wllzhang/WebsiteGPS/main/INSTALL.md 并按其中的步骤帮我安装和校验 WebsiteGPS skill。
```

> 也可以直接运行 `npx skills add wllzhang/WebsiteGPS`，或按下方手动克隆使用（运行时**无需** `npm install`）。

### 手动体验与开发自测

```bash
git clone https://github.com/wllzhang/WebsiteGPS.git
cd WebsiteGPS

# 1. 3 级渐进式浏览站点目录（无需 npm install；默认输出紧凑单行 JSON 以省 Token，加 --pretty 输出缩进 JSON）
node core/cli.mjs list
node core/cli.mjs list --site fanqienovel.com --pretty
node core/cli.mjs inspect douyin.com/creator/publish_video

# 2. 按浏览器 URL O(1) 匹配地图（默认精简 ~400 tokens；用 --selectors / --slots 获取精简运行时定位器，或 --full / --include-fingerprints）
node core/cli.mjs match "https://creator.douyin.com/creator-micro/content/upload"
node core/cli.mjs match "https://creator.douyin.com/creator-micro/content/upload" --selectors
node core/cli.mjs match "https://creator.douyin.com/creator-micro/content/upload" --slots title_input,save_draft_btn
node core/cli.mjs match "https://creator.douyin.com/creator-micro/content/upload" --full --pretty

# 3. 安装仅开发依赖（happy-dom）并运行全套离线测试、Schema/脱敏门控、体检与基准评测
npm ci
npm test
npm run validate
npm run doctor
npm run benchmark:ci

# 4. 将陌生网站探索 JSONL 轨迹编译为 draft 地图，零自愈复跑后晋升 verified
node core/cli.mjs compile --trace ~/.websitegps/traces/new-site.jsonl --cap-id submit_item
node core/cli.mjs promote --site example.org --capability submit_item --replay replay.json --write-registry
```

> **CLI 省 Token 参数说明：**
> - **默认紧凑 JSON 与 `--pretty`**：所有 JSON 子命令默认输出紧凑单行 JSON 以减少 Agent 上下文开销；人工阅读或排障时加 `--pretty` 启用缩进美化。
> - **`--selectors` 与 `--slots <a,b>`（`match`）**：支持逐级按需展开定位器（优先级 `--include-fingerprints` > `--full` > `--selectors` > 默认精简）。`--selectors` 剥离说明文案、统计字段与指纹，仅保留运行时定位器与结构字段（`primary`、`fallbacks`、`i18n`、`root_hint`、`allow_methods`、`depends_on`、`modes`、`overlays`、`has_fingerprint`）；大页面预算紧张时建议直接加 `--slots <a,b>`（自动隐含 `--selectors`），跨 `locators` / `modes` / `overlays` 仅返回所需槽位。

### 跨浏览器通用接入（Playwright / Chrome DevTools MCP / Puppeteer / `agent-browser` / `ego-browser`）

> **推荐搭配浏览器：** WebsiteGPS 保持浏览器中立，日常使用推荐搭配 **[Ego Lite](https://lite.ego.app/)**（`ego-browser`）浏览器，可无缝复用已登录会话并与 Agent 顺畅协作。

在任意浏览器标签页中评估一次 `core/dom_radar.js` 即可挂载 `window.__gps`（默认不可枚举挂载，不污染 `Object.keys(window)`）：

```js
await window.__gps.probeWebMCP();                                   // 严格探测 document.modelContext + <form toolname>
window.__gps.audit(page.locators, { selfHeal: false });             // 隔离回放主锚点
window.__gps.audit(page.locators);                                  // 0-Token 指纹自愈（在已采集真实指纹的控件上触发）
window.__gps.snapshot({ maxTokens: 1200 });                         // 分层 Token 压缩 + 弹窗收窄 + 密码脱敏

// 视觉兜底与被动同源 API 结构发现：
window.__gps.showOverlay();                                         // 叠加与 e0..eN 对齐的 Set-of-Marks 截图标注（hideOverlay() 清除）
window.__gps.netTapStart();                                         // 被动记录 fetch/XHR -> netTapDump() 输出脱敏 URL 与精简 JSON Shape

// 强风控平台推荐：只读瞄准 + 用完即卸 + 交给宿主通过 core/human_motion.mjs 原生输入
window.__gps.setReadOnly(true);
const aimed = window.__gps.aim(page.locators);                      // 输出精确视口坐标 rect
window.__gps.dispose();                                             // 卸载 window.__gps（同步清除标注、恢复 fetch/XHR，页面零残留）
```

### 可选无侵入切片（跨 OS / 跨浏览器驱动）
- **只读环境自检与风险报告（`core/env_probe.js` + `core/env_guard.mjs`）**：零 DOM 变更、零 `window` 属性残留的一次性探针 + 评估器（`node core/cli.mjs env-check --signals signals.json --report`），检测 `webdriver`、CDP 泄漏、自动化全局变量、标签可见性/焦点、WebGL 软渲染与区域/代理一致性。
- **驱动无关的拟人化轨迹与节奏切片（`core/human_motion.mjs`）**：零依赖纯数学规划器与轻量适配器 `createMotionDriver(adapter)`，提供 Fitts' Law 贝塞尔鼠标弧线、过冲微调、目标矩形自然落点采样、跨 OS 整格滚轮物理（macOS 40px / Windows 100px / Linux 120px）与 CHI 2018 按键/中文 IME 短语节奏，可喂给任意支持 `isTrusted: true` 原生输入的驱动（Ego Lite / Playwright / Puppeteer / CDP）。

---

## 🗺️ 冷启动站点覆盖与健康度矩阵

> **离线 CI 基准评测 vs. 真浏览器实测验证地图**
> - **离线 CI 基准评测**（`npm run benchmark` / `npm test`）：基于确定性 Happy-DOM 夹具运行，用于可复现的 CI 压缩率、自愈与回归门控。
> - **真浏览器实测验证地图**（下表 `🟢` 已验证条目）：`status: "verified"` 必须经过真实已登录浏览器的零自愈回放（`{ selfHeal: false }`）并采集真实元素指纹，绝非仅靠离线夹具校验；未经真浏览器复跑的地图保持 `🟡 草案`。

<!-- websitegps:matrix:start -->
| 站点 (`eTLD+1`) | 子应用与能力 | 策略阶梯 | 状态 / 健康分 |
| :--- | :--- | :--- | :---: |
| **amazon.com** | **kdp/** `publish_ebook` | `slot_workflow` | 🟡 草案 |
| **bilibili.com** | **member/** `publish_video`, `read_creator_analytics`<br>**www/** `read_video` | `page_state` · `page_fetch` · `dom_extract` · `slot_workflow` | 🟢 0.98 |
| **douyin.com** | **creator/** `publish_video`, `read_creator_analytics`<br>**www/** `search_videos` | `page_fetch` · `dom_extract` · `slot_workflow` | 🟢 0.98 |
| **fanqienovel.com** | **reader/** `read_book_meta`<br>**writer/** `initiate_contract_sign`, `publish_short_story`, `read_hot_stories`, `read_writer_analytics` | `page_state` · `page_fetch` · `dom_extract` · `slot_workflow` | 🟢 0.97 |
| **github.com** | `read_repo_meta` | `dom_extract` | 🟢 1.00 |
| **google.com** | **flow/** `generate_image`, `generate_video`, `inspect_project`, `upscale_video`<br>**mail/** `compose_email` *(草案)* | `dom_extract` · `slot_workflow` | 🟢 0.95 |
| **letsign.com** | `sign_contract` | `slot_workflow` | 🟢 0.96 |
| **linux.do** | `publish_topic`, `read_topic` | `page_fetch` · `dom_extract` · `slot_workflow` | 🟢 0.95 |
| **qq.com** | **mail/** `compose_email` | `slot_workflow` | 🟢 0.97 |
| **reddit.com** | `read_thread` | `page_fetch` · `dom_extract` | 🟢 1.00 |
| **v2ex.com** | `read_topic` | `dom_extract` | 🟢 1.00 |
| **weixin.qq.com** | **article/** `read_article`<br>**channels/** `publish_post`, `read_creator_analytics`<br>**mp/** `publish_article`, `read_creator_analytics` | `page_state` · `page_fetch` · `dom_extract` · `slot_workflow` | 🟢 0.98 |
| **x.com** | `publish_post` | `slot_workflow` | 🟢 0.95 |
| **xiaohongshu.com** | **creator/** `publish_note`, `read_creator_analytics`<br>**www/** `read_note` | `page_state` · `page_fetch` · `page_bridge` · `dom_extract` · `slot_workflow` | 🟢 0.98 |
| **ximalaya.com** | `publish_audio` | `slot_workflow` | 🟡 草案 |
| **xueqiu.com** | `read_stock_quote` | `page_fetch` · `dom_extract` | 🟢 1.00 |
| **youtube.com** | **studio/** `publish_video` *(草案)*<br>**www/** `read_video_meta` | `page_state` · `dom_extract` · `slot_workflow` | 🟢 1.00 |
| **zhihu.com** | `read_question_or_article` | `dom_extract` | 🟢 1.00 |

> 自动编译自 `sites/registry.json`：共 **18** 个根域名 / **26** 个子应用切片 / **38** 项能力（**34** 项已验证 · **4** 项草案，100% 通过 Schema 与脱敏校验）。
<!-- websitegps:matrix:end -->

---

## 🔒 安全、隐私与使用者主导策略

- **只读技能目录铁律**：`core/healer.mjs`、`core/trace.mjs` 与 `core/compiler.mjs` 拒绝修改受保护的技能安装目录（`.skills-manager`、`.gemini/config/skills`、`node_modules`），所有运行时数据以 `0700`/`0600` 权限写入用户工作区 `~/.websitegps/`。
- **Fail-Closed 静态脱敏扫描（`core/validator.mjs`）**：100% 阻断 JWT、Cookie、Bearer/Basic 头、Session 凭据、API Key、私钥、手机号、个人邮箱、本机用户路径以及 CAPTCHA/反爬绕过黑产模式（`SECURITY_BLOCK`，退出码 `78`）。
- **使用者主导终点（纯 GPS 中立原则）**：地图只如实声明站点支持的操作节点 `modes`（`read` / `draft` / `ready_handoff` / `submit` / `checkpoint`）、`checkpoints` 与 W3C WebMCP 4 注解，**不强绑 `default_mode`**——走哪一步、在哪一步停，完全由调用方或用户自己决定。

---

## 🌐 社区与致谢

- 感谢 **[LINUX DO](https://linux.do)** 社区的支持、交流与开源共建，欢迎通过 PR 一起补充与维护更多站点地图！

---

## 📄 开源协议

MIT License — 详见 [LICENSE](LICENSE)。
