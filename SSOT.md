# WebsiteGPS — 项目重新定义与维护 SSOT

> **状态**：Active Single Source of Truth（项目定位、架构分级、兼容契约与维护纪律的最高事实源）  
> **适用范围**：`wllzhang/WebsiteGPS`（`v0.1.x` 主线及后续演进）  
> **技术细则配合**：底层 JSON Schema、定位原语、自愈公式、错误码与 WebMCP 协议细则见 [SPEC.md](SPEC.md)（当产品边界或投入优先级有冲突时，以本文件为准）。

---

## 1. 重新定义：WebsiteGPS 到底是什么？

**一句话定义：**  
WebsiteGPS 是一个**零运行时依赖的浏览器 DOM 实战底座 + 高价值后台避坑地图**，用来帮助开发者与编码 Agent **更快写出、更好维护确定性浏览器 CLI 脚本**。

### 两阶段工作模型（开发期 vs. 运行期）

| 阶段 | 谁在执行 | 用到 WebsiteGPS 的什么 | 成本与速度 |
| :--- | :--- | :--- | :--- |
| **开发 / 改版修脚本期** | 开发者 / 编码 Agent | `sites/**/GUIDE.md` 踩坑笔记、`*.json` 定位器、`core/dom_radar.js` 调试能力（`snapshot` / `showOverlay` / `netTapStart` / `audit`） | 一次查清避坑，省去多轮盲试 |
| **日常生产运行期** | 业务侧确定性 CLI 脚本 | `core/dom_radar.js`、`core/env_probe.js`、`core/env_guard.mjs`、`core/human_motion.mjs`、`core/matcher.mjs`、`core/cli.mjs` 与 `sites/` 定位器/runner | **0 大模型 Token**，秒级稳定执行 |

### 明确不做什么（反定位与防膨胀护栏）

1. **不做“AI 每次上网都现场查地图”的实时导航平台**：单次简单网页探索交给裸浏览器即可，不强行前置查表。
2. **不做大众公开站的现成查询命令合集**：知乎/B 站/微博/GitHub 等大众公开读命令优先复用现成社区 CLI（如 OpenCLI），不与社区重复造轮子。
3. **不做面向浏览器侧栏聊天的第三方 WebMCP 注入插件**：`dom_radar.js` 仅按 W3C `document.modelContext` 规范做被动兼容探测，不为外部站点代维护第三方 WebMCP 工具集。
4. **不做黑产/反爬绕过**：严禁在地图或代码里提交任何验证码破解、人机绕过、Cookie/凭据/Token 泄漏或个人路径。

---

## 2. 下游生产兼容契约（Breaking-Change 红线）

外部确定性生产流水线（创作者发布/电子签约/多平台图文视频草稿与数据巡检/生成工作流等）以**只读依赖**方式消费本仓库（通常安装于 `~/.skills-manager/skills/websitegps` 或本地路径）。

以下**稳定契约面**在未发布显式大版本迁移方案前，**禁止删除、破坏性改名或更改返回结构**：

- **稳定模块文件**：
  - `core/cli.mjs`（子命令：`list`、`match`、`inspect`、`radar`、`env-check`、`stats`、`validate`、`doctor` 及退出码语义）
  - `core/dom_radar.js`（顶层注入后非枚举挂载 `window.__gps`，包含 `resolveLocator`、`audit`、`aim`、`setReadOnly`、`dispose`、`snapshot`、`showOverlay`、`hideOverlay`、`netTapStart`、`netTapDump`、`netTapStop`、`probeWebMCP` 与交互原语）
  - `core/env_probe.js` + `core/env_guard.mjs`（零 DOM 变更、零 `window` 残留环境探针与风险评估）
  - `core/human_motion.mjs`（`createMotionDriver` 及轨迹/滚轮/按键规划导出）
  - `core/matcher.mjs`、`core/errors.mjs`、`core/bridge_utils.mjs`、`core/stats.mjs`（保留导出与 `--record` 兼容）
- **稳定目录结构**：
  - `sites/<eTLD+1>/[subapp/]pages/**`
  - `sites/<eTLD+1>/[subapp/]capabilities/<cap_id>/{GUIDE.md,capability.json[,runner.js]}`
  - `sites/registry.json`
- **只读技能目录铁律**：所有运行时状态、覆盖层与日志只能写入 `~/.websitegps/`（或显式非受保护 `--workspace`），权限锁定 `0700`/`0600`。

---

## 3. 资产三级划分（决定资源往哪投、哪块冻结）

### 3.1 `core/` 与 `scripts/` 模块分级

| 分级 | 模块 | 定位与职责 | 维护策略 |
| :---: | :--- | :--- | :--- |
| **Tier A · 核心底座** *(高优先保护)* | `core/dom_radar.js`, `core/radar_loader.mjs`<br>`core/env_probe.js`, `core/env_guard.mjs`<br>`core/human_motion.mjs`<br>`core/bridge_utils.mjs`<br>`core/matcher.mjs`, `core/cli.mjs`, `core/errors.mjs` | 直接被生产 CLI 与开发调试高频调用的硬核基础设施 | **持续维护与保护**：只做真站 Bug 修复、兼容性增强与精简优化；严守零运行时依赖 |
| **Tier B · 质量门控** *(按需维护)* | `core/validator.mjs`, `core/schema_engine.mjs`, `schemas/*.json`<br>`scripts/generate-matrix.mjs`, `scripts/run-tests.mjs`, `scripts/build-skill-bundle.mjs` | 静态防泄密、哈希类名拦截、Schema 校验、`registry.json` 编译、README 矩阵同步与单测 | **按需维护**：保障仓内地图干净、CI 稳定，不主动加复杂度 |
| **Tier C · 历史冻结区** *(只保兼容 · 禁止扩写)* | `core/compiler.mjs`, `core/trace.mjs`<br>`core/healer.mjs`<br>`core/stats.mjs`<br>`scripts/benchmark.mjs` | 早期“AI 自动探索蒸馏 / 2-hit 投票落盘自愈 / 省 Token 小票 / 合成基准”构想遗留模块 | **严格冻结**：保留以维持测试与下游容错调用兼容；**禁止再投入新特性或拿来对外宣传**；`benchmark.mjs` 仅降级为 CI 内部回归单测 |

### 3.2 `sites/` 站点地图分级

| 分级 | 站点切片 | 维护策略 |
| :---: | :--- | :--- |
| **Tier 1 · 主力护城河** *(高后果写操作 + 中文创作者后台)* | `fanqienovel.com/writer`、`letsign.com`、`xiaohongshu.com/creator`、`weixin.qq.com/mp`、`weixin.qq.com/channels`、`douyin.com/creator`、`bilibili.com/member`、`google.com/flow`（及高频写操作 `qq.com/mail`、`linux.do/publish_topic`、`x.com`） | **第一优先级**：生产脚本一旦遇到平台改版，第一时间更新此处的 `GUIDE.md`、`*.json` 定位器与真实指纹 |
| **Tier 2 · 历史公开只读** *(大众站信息提取)* | `github.com`、`reddit.com`、`v2ex.com`、`zhihu.com`、`xueqiu.com`、`youtube.com/www`、`bilibili.com/www`、`douyin.com/www`、`xiaohongshu.com/www`、`weixin.qq.com/article`、`fanqienovel.com/reader`、`linux.do/read_topic` | **维持现状**：CI 持续校验，不主动花时间巡检或扩写（日常公开读交给裸浏览器或 OpenCLI） |
| **Tier 3 · 历史草案** *(未验证)* | `amazon.com/kdp`、`google.com/mail`、`ximalaya.com`、`youtube.com/studio` | **搁置不碰**：除非出现真实高频业务需求，否则不投入人力补齐 |

---

## 4. 近期高 ROI 优化清单（严格收敛）

遵循“**先解决真实痛点，再谈抽象；没业务痛点就不动代码**”，当前只保留 4 项明确高价值优化：

1. **P0 · 修复已实测暴露的 Tier 1 地图/脚本陈旧点** *(已完成首轮小红书 406 校准，后续随改版持续触发)*
   - `xiaohongshu.com/creator/read_creator_analytics` 已移除会触发 HTTP 406 的两个无签名 datacenter 接口，补齐纯浏览器只读 `runner.js`（仅走已验证 HTTP 200 身份接口 + `/new/home` 与 `/statistics/data-analysis` DOM 提取）并同步校准 `capability.json` 与 `GUIDE.md`。
   - 对其他 Tier 1 后台，每逢下游真实执行遇到改版，即刻将新坑位沉淀进 `GUIDE.md` 并更新真实元素指纹。
2. **P1 · 沉淀一层极薄的公共桥接助手（消除多业务仓复制粘贴）** *(底座已完成，待下游业务仓按需切换)*
   - 已在 `core/bridge_utils.mjs`（导出 `websitegps/bridge-utils`）提供零依赖、驱动无关的共享桥接底座（安全技能目录发现、防越界/防符号链接逃逸加载、`loadSiteBundle()`、精确 `AUTH_REQUIRED (77)` 路由匹配、日志/URL 脱敏、顶层 CDP 注入与 `createCdpMotionAdapter`）。
   - 下游业务仓迁移时只需保留本仓业务配置表，不再重复维护 ~250–300 行通用桥接胶水。
3. **P1 · 固化“站点改版 5 分钟排错 SOP”** *(已写入 [SKILL.md](SKILL.md))*
   - 已固化 5 步标准排错流程：`cli.mjs inspect --guide-only --raw` → 注入 `dom_radar.js` 跑 `audit({ selfHeal: false })` + `showOverlay()` → 更新 `sites/` → 跑 4 条本地门控 → 同步 Skills Manager 并回归业务脚本。
4. **P2 · 远期 `v1.0` 瘦身窗口（非当前必做）**
   - 仅当所有下游业务仓均已移除 `stats --record` 调用、且确认不再需要 `compiler`/`healer` 时，再在大版本中成片移除 Tier C 冻结代码；在此之前，**稳定压倒洁癖**。

---

## 5. 长期维护规范（业务驱动，拒绝刷存在感）

WebsiteGPS 的维护模式是 **Event-Driven（事件驱动 / 被动演进）**，而不是定时全网巡检或盲目堆站点数量。

### 5.1 日常维护闭环（改版修复 SOP）

```text
业务 CLI 报错 / 新站点要写脚本
  │
  ▼
1. 查地图：先看 GUIDE.md 和现有 locators，注入 dom_radar.js 跑 audit() / showOverlay() / netTapStart() 定位真实变更
  │
  ▼
2. 先改地图再改业务：把新坑位写进 GUIDE.md，更新 *.json（只用真实 DOM 采集的指纹，禁止手造与哈希类名）
  │
  ▼
3. 本地 4 项必过门控：
   npm run validate:registry && npm run matrix:check && npm run doctor && npm test
  │
  ▼
4. 推送 main → 通过 Skills Manager 同步全局副本 → 回到业务仓回归确定性脚本（0 Token 直跑）
```

### 5.2 新增站点 / 能力准入门槛（3 条同时满足才收录）

1. **高频或高后果**：属于反复执行的生产后台流程（发布、签约、草稿、数据巡检、生成任务），不是一次性顺手浏览。
2. **不可替代**：现成社区工具（如 OpenCLI）尚未覆盖，或写操作/反爬/DOM 嵌套（Shadow DOM / Wujie / iframe / 富文本）踩坑明显。
3. **真浏览器实测**：已在真实登录态浏览器跑通，能沉淀出具体踩坑笔记（`GUIDE.md`）与稳定定位器（非草稿空架子）。

### 5.3 防膨胀三问（任何非 Bug 修复改动前必答）

1. **哪个真实业务场景现在就卡在这里？**（答不上来就不做）
2. **能不能通过改文档、修定位器或删代码解决，而不是加新框架/新状态机？**
3. **会不会破坏第 2 节列出的下游生产兼容契约？**

---

## 6. 仓库文档职责分工（杜绝多头真相）

| 文档 | 唯一职责 | 变更频率 |
| :--- | :--- | :--- |
| **[SSOT.md](SSOT.md)**（本文件） | 项目定位、反定位、下游兼容契约、资产分级、高 ROI 优化清单与维护纪律 | 战略或边界调整时更新 |
| **[SPEC.md](SPEC.md)** | 底层技术协议细则（JSON Schema、定位原语、自愈数学、WebMCP、错误码） | 仅底层协议变更时更新 |
| **[README.md](README.md)** / **[README.en.md](README.en.md)** | 对外首页简介、场景分工表、快速用法与自动同步站点矩阵 | 随 `SSOT.md` / `registry.json` 同步 |
| **[SKILL.md](SKILL.md)** | 给编码 Agent 快速加载的精简操作手册与安全红线 | CLI/规则变化时更新 |
| **[AGENTS.md](AGENTS.md)** | 给修改本仓库的代码 Agent 看的工程约束、冻结区提醒与校验命令 | 仓库结构或约束变更时更新 |
