# WebsiteGPS

> **100% 站点无关的纯 W3C / CDP 浏览器 DOM 工具库（`core/`）+ 9×2 纯静态站点选择器与避坑图谱（`sites/`）**  
> 零运行时依赖 · 浏览器驱动无关 · 专为确定性 0-Token 浏览器自动化脚本打造

[English README](README.en.md) · [项目 SSOT](SSOT.md) · [Agent 技能手册](SKILL.md) · [安装指南](INSTALL.md) · [贡献指南](CONTRIBUTING.md)

---

## WebsiteGPS 是什么，不是什么？

### 它是：
1. **`core/`（7 个零依赖纯库模块）**：一套完全站点无关、框架无关、浏览器驱动无关的 W3C / CDP 工具集，解决真实复杂网页自动化里最耗时的共性难题——Shadow DOM / `<slot>` / 同源 `<iframe>` 穿透、精确视口坐标换算、防 DOM Clobbering、受控表单/富文本输入、拟人轨迹与 CJK IME 输入节奏、只读环境体检、以及页内实时 DOM/接口探查。
2. **`sites/`（9 × 2 = 18 个纯静态文件，0 行 `.js`）**：9 个真实生产后台长期验证过的纯静态选择器与踩坑图谱，每个站点目录严格只有：
   - `GUIDE.md`：合并后的全部实战避坑手册（组件库怪癖、DPI 遮挡、弹窗/验证码护栏、接口雷区）；
   - `selectors.json`：紧凑的 `domains` / `auth` / `dom_hints` / `shared_locators` / `pages` 选择器与 `rejected` 负例护栏。

### 它**不是**：
- **不是浏览器驱动**：不自带 Playwright / Puppeteer / Chrome 启动逻辑，由下游脚本按需通过任意驱动注入 `core/dom_radar.js`；
- **不是“万能 AI 探索框架”或模糊自愈引擎**：永久剔除了启发式打分自愈、WebMCP 探测、统计埋点与包装 CLI，不假装能用一套通用模板替代不同网站的业务逻辑（如搜视频、回评论、发布编排）；
- **不托管业务脚本**：所有站点的发布/采集/数据提取脚本都归各自业务仓库维护，日常运行消耗 **0 LLM Token**；遇到平台 UI 改版时，再借助 `core/dom_radar.js` 定位失效槽位并更新对应 `sites/<domain>/` 静态图谱。

---

## 核心防耦合铁律（Three Iron Rules）

> 由永久 CI 门控 [`tests/core_purity.test.mjs`](tests/core_purity.test.mjs) 与 [`tests/sites_integrity.test.mjs`](tests/sites_integrity.test.mjs) 强制执行：

1. **绝不为单个站点修补 `core/`**：`core/` 中**严禁**出现任何网站域名（0 例外）、UI 组件库类名（`semi-`、`weui-`、`ant-`、`el-`、`byte-`、`arco-`、`mui-`、`cdk-` 等）或启发式模糊自愈打分权重，杜绝“修 A 站坏 B 站”。
2. **站点怪癖全部数据驱动下沉到 `sites/`**：任何组件库差异仅在 `sites/<siteId>/selectors.json#dom_hints` 中声明，运行时经 `window.__gps.configure(dom_hints)` 按需开启，并在 `dispose()` 时彻底复位回纯 W3C 默认行为。
3. **`sites/` 100% 纯静态、零膨胀**：每个活跃站点目录严格只允许 `GUIDE.md` + `selectors.json`，禁止 `.js`/`.mjs` 脚本、禁止哈希类名、禁止 `fingerprint`/`description`/`hits`/`status` 等元数据膨胀，严禁任何凭据、Cookie 或本地路径。

---

## 模块总览

### `core/`（7 个纯库模块，Node `>= 20` ESM，0 第三方运行时依赖）

| 模块 | 职责 |
| :--- | :--- |
| [`core/dom_radar.js`](core/dom_radar.js) | 单文件零依赖浏览器内雷达（非枚举挂载 `window.__gps`）：防 DOM Clobbering 的 `domGet`/`domCall`、跨 open ShadowRoot / `<slot>` / 同源 `<iframe>` 遍历与精确坐标计算、4 类确定性定位原语（`css`、`role_name`、`anchored`、`text_bounds`）、`audit`/`aim`、精简 `snapshot`（含 `indexed_text`）/`find`、正交交互原语（`setControlledValue`、`fillRichParagraphs`、`selectOption`、`dispatchMouseSequence`、`waitVisible`、`waitGone`、`waitEnabled`、`settle`、`probeFloatingFeedback`）、视觉编号遮罩 `showOverlay` 与被动网络探测 `netTapStart`/`netTapDump`/`inferShape` |
| [`core/bridge_utils.mjs`](core/bridge_utils.mjs) | 只读 Node ESM 桥接层：`resolveWebsiteGpsHome`、`listSites`、`loadSite`、`loadSiteGuide`、`collectPageLocators`、`extractRejectedSelectors`、纯内存 `isAuthRedirectUrl`（精确退出码 `77`）、防路径逃逸资产读取、顶层 CDP 注入 `injectDomRadar`/`injectScriptSource`、`waitForDomSettle`、`runPageEnvCheck`、`createCdpMotionAdapter` 与敏感日志脱敏 |
| [`core/env_probe.js`](core/env_probe.js) & [`core/env_guard.mjs`](core/env_guard.mjs) | 零 DOM 变更、零 `window` 残留的只读环境信号探针与风险评估器 |
| [`core/human_motion.mjs`](core/human_motion.mjs) | Bezier 指针轨迹、跨 OS 滚轮刻度、按键与 CJK IME 输入节奏规划器 |
| [`core/radar_loader.mjs`](core/radar_loader.mjs) | 磁盘加载、SHA-256 校验、ASI 安全压缩器与 `dom_hints` 注入脚本构建 |
| [`core/errors.mjs`](core/errors.mjs) | 5 类结构化错误码（`ARGUMENT_ERROR` `2`、`EMPTY_RESULT` `66`、`AUTH_REQUIRED` `77`、`SECURITY_BLOCK` `78`、`EVAL_ERROR` `1`） |

### `sites/`（9 个生产验证站点 × 2 静态文件 = 18 文件）

| 站点 / 子应用 | 页面切片 | 说明 |
| :--- | :--- | :--- |
| [`bilibili.com/member`](sites/bilibili.com/member) | `video_upload`, `home`, `content_manage` | B 站创作中心 |
| [`douyin.com/creator`](sites/douyin.com/creator) | `upload_publish`, `home`, `content_manage`, `arithmetic_index` | 抖音创作者中心 |
| [`fanqienovel.com/writer`](sites/fanqienovel.com/writer) | `publish_short`, `short_manage`, `short_sign`, `inspiration_hot_stories`, `short_data`, `short_income` | 番茄作家专区 |
| [`google.com/flow`](sites/google.com/flow) | `project_canvas`, `asset_edit` | Google Flow |
| [`letsign.com`](sites/letsign.com) | `contract_sign` | 电子牵签约页 |
| [`qq.com/mail`](sites/qq.com/mail) | `home`, `compose`, `drafts_list` | QQ 邮箱 Web（含超大附件） |
| [`weixin.qq.com/channels`](sites/weixin.qq.com/channels) | `post_create`, `draft_list`, `platform_home`, `statistic_post` | 微信视频号助手（`shadow:wujie-app`） |
| [`weixin.qq.com/mp`](sites/weixin.qq.com/mp) | `mp_home`, `article_editor`, `draft_box`, `appmsg_analysis` | 微信公众号后台 |
| [`xiaohongshu.com/creator`](sites/xiaohongshu.com/creator) | `publish_note`, `creator_home`, `data_analysis`, `inspiration`, `events` | 小红书创作服务平台 |

---

## 快速开始

### Node.js（ESM）直接加载

```js
import {
  listSites,
  loadSite,
  loadSiteGuide,
  injectDomRadar,
  isAuthRedirectUrl,
} from './core/bridge_utils.mjs';

console.log(listSites());                                    // 9 个活跃站点 ID
const guide = await loadSiteGuide(null, 'douyin.com/creator');
const site  = await loadSite(null, 'douyin.com/creator');    // domains / auth / dom_hints / pages / locators
const auth  = isAuthRedirectUrl(currentUrl, site);           // 纯内存鉴权跳页检测 (exitCode: 77)
await injectDomRadar(page);                                  // 顶层 CDP 注入 + 按需自动 configure(dom_hints)
```

### 页内探索与排障（注入 `core/dom_radar.js` 后）

```js
window.__gps.audit(site.pages.upload_publish.locators);      // 批量验活，精准定位失效槽位
window.__gps.snapshot({ format: 'indexed_text' });           // ~2KB 跨 Shadow/iframe 交互控件表
window.__gps.find('定时发布');                                // 按文案/role/原语检索并拿视口坐标
window.__gps.showOverlay();                                  // 页内贴 e0..eN 视觉编号框（hideOverlay 清除）
window.__gps.netTapStart();                                  // 旁路录 fetch/XHR -> netTapDump() 脱敏结构
```

### 本地校验与打包

```bash
npm ci                # 仅安装开发测试依赖 happy-dom
npm run doctor        # 校验 7 个核心库文件、9×2 纯静态站点、零哈希类名/凭据泄漏
npm test              # 运行全量离线测试（含 core_purity 与 sites_integrity 门控）
npm run skill:bundle  # 生成干净的只读技能包到 .cache/skill-bundle/
```

## 许可

[MIT](LICENSE)
