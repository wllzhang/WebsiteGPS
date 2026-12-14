# WebsiteGPS (`websitegps`)

**AI 浏览器的开源 JIT 确定性导航、0-Token 自愈先验与页内降噪雷达**——浏览器中立、模型中立、零运行时依赖。

[English](README.md) | [简体中文](README.zh-CN.md) | [完整技术规范](SPEC.md) | [Agent Skill 入口](SKILL.md) | [贡献指南](CONTRIBUTING.md) | [安全政策](SECURITY.md)

---

## 为什么需要 WebsiteGPS？

通用 A11y / 视觉浏览器 Agent 擅长**冷路径临时探索**陌生网站；但到了**高频、多步、高后果**的真实生产任务（多端创作者后台发布、数据巡检、电子签约、网页邮箱），每轮重吞整页 DOM 或截图既烧掉数千 Token，又极易在 Shadow DOM / iframe / 哈希类名和串行步骤上累加失误率。

WebsiteGPS 定位为已有浏览器 Agent（Playwright MCP、Chrome DevTools MCP、Puppeteer、`agent-browser`、`ego-browser`）的 **JIT 确定性加速与自愈层**：

1. **热路径（命中已收录地图）→ O(1) 路由 + 确定性直达**：直接按地址栏真实根域名（`eTLD+1`）定位切片，自动剥离多语言路径，按 **6 级策略降级链**执行（`webmcp_native → page_state → page_fetch → page_bridge → dom_extract → slot_workflow`），内置 `AUTH_REQUIRED` / `SECURITY_BLOCK` / `outcome: "unknown"` 防误操作护栏。
2. **UI 漂移（网站改版）→ 浏览器内 0-Token 自愈 + 视觉桥接兜底**：`core/dom_radar.js` 基于动态分母归一化 + `ancestorSig` LCS + Top1–Top2 Margin 护栏（常规 `≥ 0.65 / 0.08`，跨语言 `≥ 0.78 / 0.10`）原地完成 0-Token 自愈，仅在动作后 `verify` 通过后写入私密工作区覆盖层（`~/.websitegps/overlays/`，`0700`/`0600`）。遇到彻底重构或视觉歧义时，调用 `window.__gps.showOverlay()` 即可一键叠加与 `e0..eN` RefBook 对齐的 Set-of-Marks 编号框，无缝交由多模态视觉模型兜底。
3. **冷路径（陌生网站）→ 低 Token 雷达、被动 API 结构嗅探与轨迹蒸馏**：注入单文件纯 JS `core/dom_radar.js` 穿透 Shadow DOM / `<slot>` / 同源 iframe（**90%+ Token 压缩率**），配合动作耦合增量 Diff（`{ withDiff: true }`）与可选被动网络嗅探 `netTapStart()`（自动输出脱敏 URL 与精简 JSON Shape 摘要，不吐原始大响应），跑通后由 `core/compiler.mjs` 经 Lean Path 去噪与原子回滚编译为 `draft` 地图，零自愈干净复跑后晋升 `verified`。

### 启发式路由与 Token 边界

并非所有页面都该预加载完整站点先验——对简单短任务而言，重先验本身就是冗余开销。WebsiteGPS 明确划出三条执行路径的真实边界（详见 [SKILL.md](SKILL.md)）：

- **`direct_fast_path`（`runner.js` / `webmcp_native` / `page_state` / `page_fetch` / `page_bridge`）**：直连页面 API 或原生 WebMCP 工具，跳过 `GUIDE.md` 与 DOM 快照，实现 **~0 DOM Token** 与秒级执行。
- **`guided_ui`（复杂多步后台、Shadow DOM、多标签与弹窗/强约束表单）**：通过默认精简的 `match`（~400 Token）加单次 `inspect` 投入约 **~1.5k Token 先验**，避免多轮整页快照与重试雪球导致的 10 倍上下文膨胀。
- **`light_radar`（1–3 步简单页面或未收录站点）**：跳过先验文档，直接用 `core/dom_radar.js` 压缩快照与 `{ withDiff: true }` 增量 Diff 保持轻量。

---

## 架构总览

```mermaid
flowchart LR
  U["浏览器 URL"] --> M["core/matcher.mjs (O(1) eTLD+1 + URLPattern + 工作区 Overlay)"]
  M -- "命中地图" --> S["6 级策略降级链 (WebMCP / State / Fetch / Bridge / DOM / Slots)"]
  M -- "未收录站" --> R["core/dom_radar.js (Shadow / slot / iframe + 分层 maxTokens)"]
  S --> R
  R -- "主锚点失效" --> H["0-Token 本地指纹自愈 (动态分母 + Margin 护栏)"]
  H -- "Verify 通过" --> W["core/healer.mjs -> ~/.websitegps/overlays/ (0700/0600)"]
  R -- "新站轨迹" --> C["core/compiler.mjs (Lean Path -> Draft -> 零自愈晋升 Verified)"]
  S --> T["core/stats.mjs (本地省钱小票账本)"]
```

### 三件套各司其职
- **`GUIDE.md`**：人/AI 精简避坑手册、前置条件、可选终点与验收口径。
- **`*.json`**：严格 Draft 2020-12 版本化（`v: 1`、`additionalProperties: false`）纯数据：URL 路由、4 类高鲁棒定位原语（`role_name` / `anchored` / `text_bounds` / `css`）、W3C WebMCP 4 布尔注解、字数/Emoji/互斥约束与指纹。
- **`runner.js`** *（可选）*：纯浏览器原生零依赖 JS，专治 `page_state`、`page_fetch` 与 `page_bridge`（Vue Pinia / React Fiber / closed shadowRoot 宿主方法）。

---

## 可复现离线基准评测

在本地直接执行 `npm ci && npm run benchmark` 即可 100% 复现以下实测指标（基于离线 Happy-DOM 实跑 `core/dom_radar.js`、`core/matcher.mjs` 与正式 `sites/` 地图）：

| 基准项 | 基线 | WebsiteGPS | 实测提升 / 结果 | CI 门控 |
| :--- | ---: | ---: | ---: | :---: |
| 复杂 Shadow DOM 列表页（40 张噪声卡片） | 6,157 tok | 403 tok | **93.45% 压缩** | >= 85% |
| 创作者工作台（零先验 `dom_radar` 快照） | 1,370 tok | 127 tok | **90.73% 压缩** | — |
| 创作者工作台（命中地图先验 Audit） | 1,370 tok | 86 tok | **93.72% 压缩** | — |
| 动作耦合增量 Diff（`{ withDiff: true }`） | 127 tok | 16 tok | **较全量快照再省 87.4%** | — |
| 0-Token 本地 DOM 突变自愈 | 4 项突变 | 4/4 命中 | **100%**（100% 实时唯一性） | >= 85% |
| 跨语言歧义同级按钮防护（`zh → ja`） | 1 组歧义按钮 | 0 误点（`ambiguous_margin`） | **0% 误点率** | = 0% |

> `npm test` 中的 20 项完整 DOM 突变回归测试进一步验证了 **100%（20/20）** 本地 0-Token 自愈命中率与 **0%（0/4）** 跨语言歧义误点率。

### 离线实测省钱小票样例（`npm run benchmark` / `node core/cli.mjs stats --receipt`）

_离线基准小票仅统计实测 Token 节省（因未模拟线上网络与 LLM 往返耗时，`Time Saved` 为 `0.0s`）；线上真实运行可通过 `node core/cli.mjs stats --record ...` 记录实际耗时。_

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

## 5 分钟快速上手（Node >= 20，零运行时依赖）

```bash
git clone https://github.com/wllzhang/WebsiteGPS.git
cd WebsiteGPS

# 1. 3 级渐进式浏览站点目录（无需 npm install 即可直接跑）
node core/cli.mjs list
node core/cli.mjs list --site fanqienovel.com
node core/cli.mjs inspect douyin.com/creator/publish_video

# 2. 按浏览器 URL O(1) 匹配地图（默认精简 ~400 tokens；加 --full 输出完整定位器）
node core/cli.mjs match "https://creator.douyin.com/creator-micro/content/upload"
node core/cli.mjs match "https://creator.douyin.com/creator-micro/content/upload" --full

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

### 跨浏览器通用接入（Playwright / Chrome DevTools MCP / Puppeteer / `agent-browser` / `ego-browser`）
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

## 冷启动站点覆盖与健康度矩阵

<!-- websitegps:matrix:start -->
| 根域名 (`eTLD+1`) | 目录形态 | 子应用切片 | 能力列表 | 策略阶梯 | 健康分 |
| :--- | :---: | :--- | :--- | :--- | :---: |
| `amazon.com` | 多端二级 | `kdp/` | `publish_ebook` | `slot_workflow` | — |
| `bilibili.com` | 多端二级 | `member/`, `www/` | `publish_video`, `read_creator_analytics`, `read_video` | `slot_workflow`, `page_fetch`, `dom_extract`, `page_state` | 0.98 |
| `douyin.com` | 多端二级 | `creator/`, `www/` | `publish_video`, `read_creator_analytics`, `search_videos` | `slot_workflow`, `page_fetch`, `dom_extract` | 0.98 |
| `fanqienovel.com` | 多端二级 | `reader/`, `writer/` | `read_book_meta`, `initiate_contract_sign`, `publish_short_story`, `read_hot_stories`, `read_writer_analytics` | `page_state`, `dom_extract`, `slot_workflow`, `page_fetch` | 0.97 |
| `github.com` | 单端平铺 | *(平铺)* | `read_repo_meta` | `dom_extract` | 1.00 |
| `google.com` | 多端二级 | `flow/`, `mail/` | `generate_image`, `generate_video`, `inspect_project`, `upscale_video`, `compose_email` | `slot_workflow`, `dom_extract` | 0.95 |
| `letsign.com` | 单端平铺 | *(平铺)* | `sign_contract` | `slot_workflow` | 0.96 |
| `qq.com` | 多端二级 | `mail/` | `compose_email` | `slot_workflow` | 0.97 |
| `reddit.com` | 单端平铺 | *(平铺)* | `read_thread` | `page_fetch`, `dom_extract` | 1.00 |
| `v2ex.com` | 单端平铺 | *(平铺)* | `read_topic` | `dom_extract` | 1.00 |
| `weixin.qq.com` | 多端二级 | `article/`, `channels/`, `mp/` | `read_article`, `publish_post`, `read_creator_analytics`, `publish_article`, `read_creator_analytics` | `dom_extract`, `slot_workflow`, `page_fetch`, `page_state` | 0.98 |
| `x.com` | 单端平铺 | *(平铺)* | `publish_post` | `slot_workflow` | — |
| `xiaohongshu.com` | 多端二级 | `creator/`, `www/` | `publish_note`, `read_creator_analytics`, `read_note` | `page_bridge`, `slot_workflow`, `page_fetch`, `dom_extract`, `page_state` | 0.98 |
| `ximalaya.com` | 单端平铺 | *(平铺)* | `publish_audio` | `slot_workflow` | — |
| `xueqiu.com` | 单端平铺 | *(平铺)* | `read_stock_quote` | `page_fetch`, `dom_extract` | 1.00 |
| `youtube.com` | 多端二级 | `studio/`, `www/` | `publish_video`, `read_video_meta` | `slot_workflow`, `page_state`, `dom_extract` | 1.00 |
| `zhihu.com` | 单端平铺 | *(平铺)* | `read_question_or_article` | `dom_extract` | 1.00 |

> 自动编译自 `sites/registry.json`：共 **17** 个根域名 / **25** 个子应用切片 / **36** 项能力（全部通过 Schema + 脱敏校验）。
<!-- websitegps:matrix:end -->

---

## 安全、隐私与使用者主导策略

- **只读技能目录铁律**：`core/healer.mjs`、`core/trace.mjs` 与 `core/compiler.mjs` 拒绝修改受保护的技能安装目录（`.skills-manager`、`.gemini/config/skills`、`node_modules`），所有运行时数据以 `0700`/`0600` 权限写入用户工作区 `~/.websitegps/`。
- **Fail-Closed 静态脱敏扫描（`core/validator.mjs`）**：100% 阻断 JWT、Cookie、Bearer/Basic 头、Session 凭据、API Key、私钥、手机号、个人邮箱、本机用户路径以及 CAPTCHA/反爬绕过黑产模式（`SECURITY_BLOCK`，退出码 `78`）。
- **使用者主导终点（纯 GPS 中立原则）**：地图只如实声明站点支持的操作节点 `modes`（`read` / `draft` / `ready_handoff` / `submit` / `checkpoint`）、`checkpoints` 与 W3C WebMCP 4 注解，**不强绑 `default_mode`**——走哪一步、在哪一步停，完全由调用方或用户自己决定。

---

## 开源协议

MIT License — 详见 [LICENSE](LICENSE)。
