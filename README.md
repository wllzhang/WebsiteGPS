# WebsiteGPS

> **100% 站点无关的纯 W3C/CDP 浏览器 DOM 实战底座 (`core/`) + 9×2 纯静态站点选择器与避坑图谱 (`sites/`)**  
> 零运行时依赖 · 浏览器驱动无关 · 专为确定性 0-Token 浏览器 CLI 脚本打造

[English README](README.en.md) · [项目 SSOT](SSOT.md) · [Agent 技能手册](SKILL.md) · [安装指南](INSTALL.md)

---

## WebsiteGPS 是什么？

WebsiteGPS 分成严格解耦的两层：

1. **`core/` — 100% 纯 W3C / CDP 浏览器工具集（站点无关、框架无关、业务无关）**
   - `core/dom_radar.js`：单文件零依赖浏览器内注入雷达（非枚举挂载 `window.__gps`），提供防 DOM Clobbering 的 `domGet`/`domCall`、跨 open ShadowRoot / `<slot>` / 同源 `<iframe>` 遍历与精确坐标计算、4 类确定性定位原语（`css`、`role_name`、`anchored`、`text_bounds`）、精简 `snapshot`（含 `indexed_text`）/ `find`、正交零魔法交互原语（`setControlledValue`、`fillRichParagraphs`、`selectOption`、`dispatchMouseSequence`、`waitVisible`、`waitGone`、`waitEnabled`、`settle`、`probeFloatingFeedback`）、视觉编号遮罩 `showOverlay` 与被动网络探测 `netTapStart` / `inferShape`。
   - `core/bridge_utils.mjs`：零依赖只读桥接层（`loadSite`、`loadSiteGuide`、`listSites`、纯内存 `isAuthRedirectUrl` 精确退出码 `77` 鉴权检测、路径防逃逸加载、顶层 CDP 注入 `injectDomRadar` / `injectScriptSource`、原生 `createCdpMotionAdapter` 与敏感日志脱敏）。
   - `core/env_probe.js` & `core/env_guard.mjs`：零 DOM 变更、零 `window` 残留环境风险探针与评估器。
   - `core/human_motion.mjs`：拟人轨迹、滚轮刻度与按键/CJK IME 节奏规划器。
   - `core/radar_loader.mjs`、`core/errors.mjs`：ASI 安全压缩器与结构化错误码。

2. **`sites/` — 9 个真实生产验证的纯静态站点图谱（9 × 2 = 18 个文件，0 个 `.js`）**
   - 每个站点目录严格只有 2 个静态文件：`GUIDE.md`（合并后的全部实测踩坑笔记）+ `selectors.json`（紧凑的 `domains` / `auth` / `dom_hints` / `shared_locators` / `pages` 选择器与 `rejected` 护栏，零 `fingerprint`/`description`/`hits`/`status` 膨胀）。

---

## 核心防耦合铁律（Three Iron Rules）

> 由永久 CI 门控 [`tests/core_purity.test.mjs`](tests/core_purity.test.mjs) 强制执行：

1. **绝不为单个站点修补 `core/`**：`core/` 中**严禁**出现任何网站域名（0 例外）、UI 组件库类名（`semi-`、`weui-`、`ant-`、`el-`、`byte-`、`cdk-` 等）或脆弱的启发式模糊自愈打分权重。
2. **站点差异全部数据驱动下沉到 `sites/`**：任何组件库怪癖仅在对应 `sites/<domain>/selectors.json#dom_hints` 声明，运行时经 `window.__gps.configure(dom_hints)` 按需开启，并在 `dispose()` 时彻底清零恢复纯 W3C 默认行为。
3. **`sites/` 100% 纯静态数据**：所有业务/提取脚本由各自业务仓拥有，`sites/` 只保留 9 个生产后台的 `GUIDE.md` + `selectors.json`。

---

## 当前活跃站点（9 个 × 2 文件）

| 站点 / 子应用 | 页面切片 | 备注 |
| :--- | :--- | :--- |
| `bilibili.com/member` | `video_upload`, `home`, `content_manage` | B 站创作中心 |
| `douyin.com/creator` | `upload_publish`, `home`, `content_manage`, `arithmetic_index` | 抖音创作者中心 |
| `fanqienovel.com/writer` | `publish_short`, `short_manage`, `short_sign`, `inspiration_hot_stories`, `short_data`, `short_income` | 番茄作家专区 |
| `google.com/flow` | `project_canvas`, `asset_edit` | Google Flow |
| `letsign.com` | `contract_sign` | 电子牵签约页 |
| `qq.com/mail` | `home`, `compose`, `drafts_list` | QQ 邮箱 Web（含超大附件） |
| `weixin.qq.com/channels` | `post_create`, `draft_list`, `platform_home`, `statistic_post` | 微信视频号助手 (`shadow:wujie-app`) |
| `weixin.qq.com/mp` | `mp_home`, `article_editor`, `draft_box`, `appmsg_analysis` | 微信公众号后台 |
| `xiaohongshu.com/creator` | `publish_note`, `creator_home`, `data_analysis`, `inspiration`, `events` | 小红书创作服务平台 |

---

## 快速开始

```js
import { listSites, loadSite, loadSiteGuide, injectDomRadar, isAuthRedirectUrl } from './core/bridge_utils.mjs';

console.log(listSites());                                    // 9 个活跃站点 ID
const guide = await loadSiteGuide(null, 'douyin.com/creator');
const site  = await loadSite(null, 'douyin.com/creator');    // domains / auth / dom_hints / pages / locators
const auth  = isAuthRedirectUrl(currentUrl, site);           // 纯内存鉴权跳页检测 (exitCode: 77)
await injectDomRadar(page);                                  // 顶层 CDP 注入 + 按需自动 configure(dom_hints)
```

```bash
# 运行仓库自检与离线测试
npm run doctor
npm test
```

## 许可

[MIT](LICENSE)
