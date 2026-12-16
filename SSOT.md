# WebsiteGPS — Single Source of Truth (SSOT)

> **定位**：100% 站点无关的纯 W3C/CDP 浏览器 DOM 工具集 (`core/`) + 精简实测站点选择器与避坑图谱 (`sites/`)  
> **适用范围**：`wllzhang/WebsiteGPS`（Route Y 精简主线 `v0.2.x`）

---

## 1. 产品边界与定位

WebsiteGPS 只做两件高价值的事，绝不膨胀：

1. **纯 W3C/CDP 浏览器底座 (`core/`)**：为确定性 0-Token 浏览器 CLI 脚本提供零依赖的 DOM 穿透、确定性定位、交互原语、环境体检、拟人输入与只读桥接工具。
2. **实测站点避坑图谱 (`sites/`)**：仅保留真实生产流水线高频使用的 13 个站点切片（`GUIDE.md` + 精简定位器 JSON + 活跃 `runner.js`）。

### 明确删除与永久禁止的官僚/膨胀层
- **永久禁止**启发式模糊自愈打分引擎（`fingerprint` / `scoreCandidate` / `healer.mjs`）——脆弱的跨站权重会引发“修好 A 站、搞坏 B 站”。
- **永久禁止**重型 Draft 2020-12 Schema 引擎、离线编译蒸馏管线、虚假省 Token 统计账本、合成基准脚本、自动生成 `sites/registry.json` 与 W3C WebMCP 探测层。
- **永久禁止**无真实消费者的僵尸/草稿站点。

---

## 2. `core/` 架构铁律（Three Iron Rules）

由 [`tests/core_purity.test.mjs`](tests/core_purity.test.mjs) 在每次 CI 中强制门控：

1. **零网站域名（0 例外）**：`core/` 任意 `.js`/`.mjs` 源码不得硬编码任何网站域名。
2. **零 UI 框架类名**：`core/` 不得硬编码 `semi-`、`weui-`、`ant-`、`el-`、`byte-`、`arco-`、`mui-`、`cdk-` 等任何厂商组件类名。
3. **站点差异数据驱动**：组件库差异仅在 `sites/<domain>/site.json` 的可选 `dom_hints` 声明，通过 `window.__gps.configure(dom_hints)` 注入，并在 `dispose()` 时完全重置回纯 W3C 默认状态。
4. **`O(1)` 原语稳定契约**：已验证的交互原语默认行为冻结，不为了迎合单一站点而修改默认语义；显式通过 `fill_strategy` 等数据字段声明差异。

---

## 3. 活跃模块清单

### `core/`（8 个精简零依赖模块）
| 模块 | 职责 |
| :--- | :--- |
| `core/dom_radar.js` | 纯 W3C 浏览器内雷达：prototype-safe `domGet`/`domCall`、多根遍历（Shadow DOM / `<slot>` / 同源 `<iframe>`）、4 类确定性定位原语、`audit`/`aim`、分级 `snapshot`/`diff`/`find`、正交交互原语、`settle`、`showOverlay`、`netTap*` |
| `core/bridge_utils.mjs` | 只读桥接层：`resolveWebsiteGpsHome`、路径防逃逸加载、`loadSiteBundle`、纯内存 `isAuthRedirectUrl`（精确 `exit 77`）、顶层 CDP 注入、`createCdpMotionAdapter`、敏感信息脱敏 |
| `core/env_probe.js` & `core/env_guard.mjs` | 零 DOM 变更、零 `window` 残留环境探针与风险评估器 |
| `core/human_motion.mjs` | Bezier 轨迹、跨 OS 滚轮刻度、按键与 CJK IME 节奏规划 |
| `core/radar_loader.mjs` | 磁盘加载、SHA-256 校验与 ASI 安全压缩器 |
| `core/errors.mjs` | 5 类结构化错误码与 Unix sysexits 退出码映射 |
| `core/cli.mjs` | 极简 CLI：`list` / `inspect` / `radar` / `env-check` / `doctor` / `--help` |

### `sites/`（13 个活跃生产站点）
- 创作者与内容运营：`douyin.com/creator`, `douyin.com/www`, `bilibili.com/member`, `bilibili.com/www`, `xiaohongshu.com/creator`, `xiaohongshu.com/www`, `weixin.qq.com/mp`, `weixin.qq.com/channels`, `zhihu.com`
- 网文上架与签约：`fanqienovel.com/writer`, `letsign.com`
- 云端生成与邮件投递：`google.com/flow`, `qq.com/mail`

---

## 4. 事件驱动维护 SOP

1. 业务脚本遇到平台改版 → 先读 `GUIDE.md` 并用 `window.__gps.audit()` + `snapshot({ format: 'indexed_text' })` 定位失效槽位。
2. 更新对应 `sites/<domain>/` 的 `GUIDE.md` 与 `pages/**/*.json`（禁哈希类名、禁 `fingerprint` 字段、禁凭据或本地路径）。
3. 本地执行 `npm run doctor && npm test`，通过后提交推送 `main` 并经 Skills Manager 同步。
4. 若修改了 `core/dom_radar.js` 或 `core/bridge_utils.mjs`，结案时必须提醒在真实浏览器会话中做一次端到端冒烟验证。
