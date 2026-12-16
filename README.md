<div align="center">

# 🧭 WebsiteGPS

**帮你和 AI 更快写出、更好维护确定性浏览器 CLI 脚本的实战 DOM 底座与避坑地图**  
*覆盖中文创作者后台真实坑位（Shadow DOM / Wujie / ProseMirror / 签名接口 406 / 离屏假 Tab）· 浏览器中立 · 模型中立 · 零运行时依赖*

[![Node >= 20](https://img.shields.io/badge/Node-%3E%3D20-339933?logo=node.js&logoColor=white)](package.json)
[![Zero Dependencies](https://img.shields.io/badge/Zero_Runtime_Deps-0-brightgreen)](package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![社区支持: LINUX DO](https://img.shields.io/badge/社区支持-LINUX_DO-0f172a?logo=linux&logoColor=white)](https://linux.do)

[简体中文](README.md) · [English](README.en.md) · [项目 SSOT](SSOT.md) · [Agent 安装指南](INSTALL.md) · [技术规范](SPEC.md) · [Agent Skill 入口](SKILL.md) · [贡献指南](CONTRIBUTING.md) · [安全政策](SECURITY.md) · [LINUX DO](https://linux.do)

</div>

---

## 🎯 这是什么？什么时候该用？

WebsiteGPS **不是**让大模型每次上网都现场查地图的“实时 AI 导航平台”，也不是大众网站的现成命令合集。

它的真实定位分两个阶段：
- **开发 / 修脚本阶段（AI 辅助）**：当你要针对复杂网站（尤其是中文创作者后台）写或修自动化脚本时，让编码 Agent 查阅这里的 `GUIDE.md` 避坑手册和 `sites/` 定位器，直接复用 `core/dom_radar.js` 等实战 DOM 零件，少走盲试弯路。
- **日常运行阶段（确定性 CLI 直跑，0 大模型 Token）**：脚本写好之后，日常发稿、签约、数据巡检直接跑你自己的业务 CLI——运行时只调浏览器驱动 + WebsiteGPS 的纯 JS 底座，**完全不经过大模型，0 LLM Token、几秒跑完**。

### 什么场景该用什么工具？

| 你的场景 | 推荐做法 | 原因 |
| :--- | :--- | :--- |
| **一次性随便逛 / 简单查个网页** | 直接裸用浏览器（如 [Ego Lite](https://lite.ego.app/) / Playwright） | 查文档反而是多余开销，裸跑最快 |
| **大众站现成查询（知乎 / B 站 / 微博 / 小红书查帖等）** | 优先直接用现成社区 CLI（如 OpenCLI） | 已经有现成命令，不用重复造轮子 |
| **高频重复后台业务（发小说、签约、多平台发稿/拉数据）** | **写/修脚本时**用 WebsiteGPS 避坑写死成确定性 CLI；**日常**直接跑脚本 | 避开 Shadow DOM / Wujie / ProseMirror / 406 等真坑；日常运行 **0 大模型 Token** |

---

## 🧰 仓库里提供什么？

整个仓库保持**零运行时依赖**（Node `>= 20`，ESM），核心就是 4 样可直接复用的实战组件：

1. **`sites/` 站点避坑手册与定位器地图（三件套）**
   - **`GUIDE.md`**：人/AI 都能直接读的实测踩坑笔记（比如小红书签名接口 406 陷阱、微信视频号 Wujie 微前端 Shadow DOM、抖音/公众号富文本编辑器机制、番茄小说/爱签多步签约流程）。
   - **`*.json`**：经过 JSON Schema 严格校验与安全脱敏的页面路由与定位器配置（`role_name` / `anchored` / `text_bounds` / `css` 与真实采集的元素指纹），**不硬编码终态动作**，走哪一步由你的脚本自己决定。
   - **`runner.js`** *（可选）*：纯浏览器原生零依赖 JS，封装 `page_state` / `page_fetch` / `page_bridge` 读取逻辑。
2. **`core/dom_radar.js` 单文件浏览器内 DOM 引擎**
   - 无任何第三方依赖，可在 Playwright / Puppeteer / Chrome DevTools MCP / `ego-browser` / `agent-browser` 中直接注入。
   - 穿透多层 Shadow DOM、`<slot>` 与同源 iframe；内置 4 类定位原语、遇到轻度改版时的本地指纹自愈、只读坐标瞄准 `aim()` + 零残留卸载 `dispose()`，以及视觉兜底标注 `showOverlay()` 与被动同源接口结构嗅探 `netTapStart()`。
3. **`core/env_probe.js` + `core/env_guard.mjs` 只读环境体检**
   - 零 DOM 变更、零 `window` 残留的一次性探针与评估器，检测 `webdriver`、CDP 泄漏、自动化全局变量、标签可见性/焦点、WebGL 软渲染与区域/代理一致性。
4. **`core/human_motion.mjs` 驱动无关的拟人化输入规划器**
   - 纯数学实现 Fitts' Law 贝塞尔鼠标轨迹、自然落点采样、跨 OS 整格滚轮物理（macOS 40px / Windows 100px / Linux 120px）与打字/中文 IME 节奏，通过 `createMotionDriver(adapter)` 喂给任意支持 `isTrusted: true` 原生输入的浏览器驱动。

---

## 🚀 怎么用？（Node >= 20，零运行时依赖）

### 安装为 Agent Skill（供编码 Agent 写/修脚本时查阅）

把下面这句话直接发给 Claude Code、Codex、Cursor、Antigravity、Gemini CLI、Windsurf 或 OpenClaw 即可自动安装与体检（详细步骤见 [INSTALL.md](INSTALL.md)）：

```text
请阅读 https://raw.githubusercontent.com/wllzhang/WebsiteGPS/main/INSTALL.md 并按其中的步骤帮我安装和校验 WebsiteGPS skill。
```

> 也可以直接运行 `npx skills add wllzhang/WebsiteGPS`，或直接 `git clone` 本地使用（运行时**无需** `npm install`）。

### 用法一：写脚本 / 修脚本前查避坑手册与定位器

```bash
# 查看已收录的站点与能力目录（默认紧凑单行 JSON，人工阅读加 --pretty）
node core/cli.mjs list
node core/cli.mjs list --site xiaohongshu.com --pretty

# 只读某个能力的 GUIDE.md 避坑手册
node core/cli.mjs inspect xiaohongshu.com/creator/read_creator_analytics --guide-only --raw

# 按真实页面 URL 查定位器（--selectors 仅保留运行时选择器，--slots 只取所需字段）
node core/cli.mjs match "https://creator.douyin.com/creator-micro/content/upload" --selectors
node core/cli.mjs match "https://creator.douyin.com/creator-micro/content/upload" --slots title_input,save_draft_btn --pretty
```

### 用法二：在你的确定性生产 CLI 脚本里直接调用 DOM 底座（0 大模型 Token）

> **推荐搭配浏览器：** WebsiteGPS 保持浏览器中立，日常本地脚本推荐搭配 **[Ego Lite](https://lite.ego.app/)**（`ego-browser`）直接复用已登录会话；也完全兼容 Playwright / Puppeteer / CDP。

你的 Node / Python 业务脚本直接从磁盘读取 `core/dom_radar.js` 并在目标标签页求值，挂载不可枚举的 `window.__gps`（不污染 `Object.keys(window)`）：

```js
// 在页面中定位、自愈回放或只读瞄准（全程纯代码直跑，不调用大模型）
window.__gps.resolveLocator(pageLocators.title_input);   // -> { found, el, ref, source }
window.__gps.audit(pageLocators, { selfHeal: false });   // 严格回放主定位器（省略 selfHeal 可触发本地指纹自愈）

// 强风控后台推荐：只读瞄准视口坐标 + 用完即卸 + 交给宿主通过 core/human_motion.mjs 触发原生输入
window.__gps.setReadOnly(true);
const aimed = window.__gps.aim(pageLocators);
window.__gps.dispose();                                  // 彻底卸载，恢复环境，页面零残留

// 写/修脚本调试时可选辅助：
window.__gps.snapshot({ maxTokens: 1200, interactiveOnly: true }); // 穿透 Shadow DOM / iframe 的精简交互快照
window.__gps.showOverlay();                              // 在页面叠加 e0..eN 编号框方便视觉核对（hideOverlay() 清除）
window.__gps.netTapStart();                              // 被动嗅探 fetch/XHR -> netTapDump() 输出脱敏 URL 与精简 JSON 结构
```

可选切片调用：
- **公共只读桥接工具**：在业务脚本里 `import { resolveWebsiteGpsHome, loadSiteBundle, injectDomRadar, runPageEnvCheck, createCdpMotionAdapter } from 'websitegps/bridge-utils'`，复用技能目录发现、防越界加载、顶层 CDP 注入与日志脱敏。
- **只读环境自检**：在页面求值 `core/env_probe.js` 获取信号 JSON，运行 `node core/cli.mjs env-check --signals signals.json --report`。
- **拟人化输入**：在脚本里 `import { createMotionDriver } from 'websitegps/human-motion'`，接管你浏览器驱动的原生鼠标/键盘事件。

### 贡献与本地校验

修改 `sites/` 地图或 `core/` 代码后，安装仅开发依赖（`happy-dom`）并跑全套离线测试与安全门控：

```bash
npm ci
npm run validate:registry
npm run matrix:check
npm run doctor
npm test
```

---

## 🗺️ 站点覆盖与验证状态

> **验证口径说明**：下表标记 `🟢` 的地图均经过真实已登录浏览器的零自愈回放（`{ selfHeal: false }`）并采集了真实元素指纹；尚未在真浏览器复跑的地图保持 `🟡 草案`。

<!-- websitegps:matrix:start -->
| 站点 (`eTLD+1`) | 子应用与能力 | 策略阶梯 | 状态 / 健康分 |
| :--- | :--- | :--- | :---: |
| **amazon.com** | **kdp/** `publish_ebook` | `slot_workflow` | 🟡 草案 |
| **bilibili.com** | **member/** `manage_comments`, `publish_video`, `read_creator_analytics`<br>**www/** `read_video` | `page_state` · `page_fetch` · `dom_extract` · `slot_workflow` | 🟢 0.98 |
| **douyin.com** | **creator/** `manage_comments`, `publish_video`, `read_creator_analytics`<br>**www/** `search_videos` | `page_fetch` · `dom_extract` · `slot_workflow` | 🟢 0.98 |
| **fanqienovel.com** | **reader/** `read_book_meta`<br>**writer/** `initiate_contract_sign`, `publish_short_story`, `read_hot_stories`, `read_writer_analytics` | `page_state` · `page_fetch` · `dom_extract` · `slot_workflow` | 🟢 0.97 |
| **github.com** | `read_repo_meta` | `dom_extract` | 🟢 1.00 |
| **google.com** | **flow/** `generate_image`, `generate_video`, `inspect_project`, `upscale_video`<br>**mail/** `compose_email` *(草案)* | `dom_extract` · `slot_workflow` | 🟢 0.95 |
| **letsign.com** | `sign_contract` | `slot_workflow` | 🟢 0.96 |
| **linux.do** | `publish_topic`, `read_topic` | `page_fetch` · `dom_extract` · `slot_workflow` | 🟢 0.95 |
| **qq.com** | **mail/** `compose_email` | `slot_workflow` | 🟢 0.97 |
| **reddit.com** | `read_thread` | `page_fetch` · `dom_extract` | 🟢 1.00 |
| **v2ex.com** | `read_topic` | `dom_extract` | 🟢 1.00 |
| **weixin.qq.com** | **article/** `read_article`<br>**channels/** `manage_comments`, `publish_post`, `read_creator_analytics`<br>**mp/** `manage_comments`, `publish_article`, `read_creator_analytics` | `page_state` · `page_fetch` · `dom_extract` · `slot_workflow` | 🟢 0.98 |
| **x.com** | `engage_post` *(草案)*, `publish_post`, `read_timeline_and_notifications` *(草案)* | `dom_extract` · `slot_workflow` | 🟢 0.95 |
| **xiaohongshu.com** | **creator/** `manage_comments`, `publish_note`, `read_creator_analytics`<br>**www/** `read_note` | `page_state` · `page_fetch` · `page_bridge` · `dom_extract` · `slot_workflow` | 🟢 0.98 |
| **ximalaya.com** | `publish_audio` | `slot_workflow` | 🟡 草案 |
| **xueqiu.com** | `read_stock_quote` | `page_fetch` · `dom_extract` | 🟢 1.00 |
| **youtube.com** | **studio/** `publish_video` *(草案)*<br>**www/** `read_video_meta` | `page_state` · `dom_extract` · `slot_workflow` | 🟢 1.00 |
| **zhihu.com** | `read_question_or_article` | `dom_extract` | 🟢 1.00 |

> 自动编译自 `sites/registry.json`：共 **18** 个根域名 / **26** 个子应用切片 / **45** 项能力（**34** 项已验证 · **11** 项草案，100% 通过 Schema 与脱敏校验）。
<!-- websitegps:matrix:end -->

---

## 🔒 安全、隐私与中立原则

- **只读技能目录铁律**：运行时覆盖层、轨迹与状态文件绝不写入受保护的技能安装目录（`.skills-manager`、`.gemini/config/skills`、`node_modules`），仅以 `0700`/`0600` 权限写入 `~/.websitegps/`。
- **Fail-Closed 静态脱敏扫描（`core/validator.mjs`）**：自动阻断 JWT、Cookie、Bearer/Basic 头、Session 凭据、API Key、私钥、手机号、个人邮箱、本机用户路径与验证码/反爬绕过模式（`SECURITY_BLOCK`，退出码 `78`）。
- **纯地图中立原则**：地图只声明站点客观支持的操作节点（`read` / `draft` / `ready_handoff` / `submit` / `checkpoint`），不强绑默认终点——提交还是存草稿，完全由调用脚本和使用者决定。

---

## 🌐 社区与开源协议

- 感谢 **[LINUX DO](https://linux.do)** 社区的支持与交流，欢迎通过 PR 补充或修正更多站点的实测避坑笔记与定位器地图。
- MIT License — 详见 [LICENSE](LICENSE)。
