# WebsiteGPS

> **100% 站点无关的纯 W3C/CDP 浏览器 DOM 实战底座 (`core/`) + 精简实测站点避坑图谱 (`sites/`)**  
> 零运行时依赖 · 浏览器驱动无关 · 专为确定性 0-Token 浏览器 CLI 脚本打造

[English README](README.en.md) · [项目 SSOT](SSOT.md) · [Agent 技能手册](SKILL.md) · [安装指南](INSTALL.md)

---

## WebsiteGPS 是什么？

WebsiteGPS 分成严格解耦的两层：

1. **`core/` — 100% 纯 W3C / CDP 浏览器工具集（站点无关、框架无关、业务无关）**
   - `core/dom_radar.js`：单文件零依赖浏览器内注入雷达（非枚举挂载 `window.__gps`），提供防 DOM Clobbering 的 `domGet`/`domCall`、跨 open ShadowRoot / `<slot>` / 同源 `<iframe>` 遍历与精确坐标计算、4 类确定性定位原语（`css`、`role_name`、`anchored`、`text_bounds`）、分级 Token 预算 `snapshot`（含 `indexed_text`）/ `diff` / `find`、正交零魔法交互原语（`setControlledValue`、`fillRichParagraphs`、`selectOption`、`dispatchMouseSequence`、`waitVisible`、`waitGone`、`waitEnabled`、`settle`、`probeFloatingFeedback`）、视觉编号遮罩 `showOverlay` 与被动网络探测 `netTapStart` / `inferShape`。
   - `core/bridge_utils.mjs`：零依赖只读桥接层（`loadSiteBundle`、纯内存 `isAuthRedirectUrl` 精确退出码 `77` 鉴权检测、路径防逃逸加载、顶层 CDP 脚本注入、原生 `createCdpMotionAdapter` 与敏感日志脱敏）。
   - `core/env_probe.js` & `core/env_guard.mjs`：零 DOM 变更、零 `window` 残留环境风险探针与评估器。
   - `core/human_motion.mjs`：拟人轨迹、滚轮刻度与按键/CJK IME 节奏规划器。
   - `core/radar_loader.mjs`、`core/errors.mjs`、`core/cli.mjs`：ASI 安全压缩器、结构化错误码与极简 CLI。

2. **`sites/` — 13 个真实生产验证的精简站点选择器与避坑图谱**
   - 每个站点仅保留实测有效的 `GUIDE.md`（踩坑笔记）、精简 `pages/**/*.json`（`primary` + `fallbacks` + `rejected` 护栏，**零 `fingerprint` 膨胀、零重型 Schema、零虚假统计**）及按需纯浏览器 `runner.js`。

---

## 核心防耦合铁律（Three Iron Rules）

> 由永久 CI 门控 [`tests/core_purity.test.mjs`](tests/core_purity.test.mjs) 强制执行：

1. **绝不为单个站点修补 `core/`**：`core/` 中**严禁**出现任何网站域名（0 例外）、UI 组件库类名（`semi-`、`weui-`、`ant-`、`el-`、`byte-`、`cdk-` 等）或脆弱的启发式模糊自愈打分权重（杜绝「修好 A 站、搞坏 B 站」）。
2. **站点差异全部数据驱动下沉到 `sites/`**：任何组件库怪癖仅在对应 `sites/<domain>/site.json` 的可选 `dom_hints` 声明，运行时经 `window.__gps.configure(dom_hints)` 按需开启，并在 `dispose()` 时彻底清零恢复纯 W3C 默认行为。
3. **只保留生产真正在用的站点**：不堆砌僵尸草稿站；只有高频/高后果且经真实浏览器验证的后台才收入 `sites/`。

---

## 当前活跃站点（13 个）

| 站点 / 子应用 | 典型能力 | 备注 |
| :--- | :--- | :--- |
| `douyin.com/creator` | `publish_video`, `read_creator_analytics`, `manage_comments` | 抖音创作者中心 |
| `douyin.com/www` | `search_videos` (`runner.js`) | 抖音公开检索 |
| `bilibili.com/member` | `publish_video`, `read_creator_analytics`, `manage_comments` | B 站创作中心 |
| `bilibili.com/www` | `read_video` (`runner.js`) | B 站公开视频读取 |
| `xiaohongshu.com/creator` | `publish_note`, `read_creator_analytics` (`runner.js`), `manage_comments` | 小红书创作服务平台 |
| `xiaohongshu.com/www` | `read_note` (`runner.js`) | 小红书笔记读取 |
| `weixin.qq.com/mp` | `publish_article`, `read_creator_analytics`, `manage_comments` | 微信公众号后台 |
| `weixin.qq.com/channels` | `publish_post`, `read_creator_analytics`, `manage_comments` | 微信视频号助手 (`shadow:wujie-app`) |
| `fanqienovel.com/writer` | `publish_short_story`, `initiate_contract_sign`, `read_hot_stories` (`runner.js`), `read_writer_analytics` (`runner.js`) | 番茄作家专区 |
| `letsign.com` | `sign_contract` | 电子牵签约页 |
| `google.com/flow` | `generate_image`, `generate_video`, `upscale_video`, `inspect_project` (`runner.js`) | Google Flow |
| `qq.com/mail` | `compose_email` | QQ 邮箱 Web（含大附件中转站） |
| `zhihu.com` | `read_question_or_article` (`runner.js`) | 知乎问答/专栏读取 |

---

## 快速开始

```bash
# 查看当前活跃站点与能力
node core/cli.mjs list

# 读取某能力的踩坑笔记 GUIDE.md
node core/cli.mjs inspect douyin.com/creator/publish_video --guide-only --raw

# 获取 dom_radar.js 路径或压缩源码（可选附带站点 dom_hints）
node core/cli.mjs radar --path --raw
node core/cli.mjs radar --print --minify --site google.com/flow

# 评估环境探针信号
node core/cli.mjs env-check --signals signals.json --report

# 运行仓库自检与离线测试
npm run doctor
npm test
```

## 许可

[MIT](LICENSE)
