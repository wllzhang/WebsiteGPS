# WebsiteGPS (`websitegps`) · 大工程实施总计划（Source-Verified Baseline v2.0）

> **状态**：**v2.0 Source-Verified**（已基于 `references/repos/` 16 个开源仓库源码拆解 + 4 个本地生产仓压测完成升级，详见 [reference-study.md](./reference-study.md)）  
> **更新日期**：2026-12-14  
> **品牌 / 仓库 / Skill 名**：**WebsiteGPS** / **`websitegps`**（无连字符，本地仓 `D:\code_spaces\websitegps`）  
> **一句话定位**：**AI 浏览器的开源高精导航仪（GPS for Browser Agents）**——独立于具体浏览器与模型；命中地图时极省/0-Token 直达，网站改版时自动重新规划路线（自愈回写），陌生网站也能靠浏览器内降噪外挂低 Token 跑通并沉淀新地图。

---

## 1. 核心卖点与设计原则

### 两大核心卖点
1. **自动治愈 + 零先验也能极省 Token**：装上 `websitegps` Skill 后，即使面对全新陌生网站或改版页面，也能通过纯浏览器侧 JS 外挂（`dom_radar.js`）实现多根穿透（Shadow DOM / `<slot>` / iframe）、分层 Token 预算降噪、动作耦合增量 Diff 与页面内 0-Token DOM 指纹自愈，并在跑通后沉淀新地图。
2. **海量站点先验能力直接复用**：用同一套顶层规范覆盖 **读（Read）+ 交互（Interact）+ 复杂写操作（Write）**，并由本地账本量化每次运行实打实节省的 Token 与时间。

### 四项核心设计原则
- **浏览器中立（Browser-Agnostic）**：仓库不自带浏览器内核或特定驱动，通过纯页面标准 JS 外挂 + 通用协议配合用户已有的任意浏览器工具（`ego-browser`、`agent-browser`、Playwright、Chrome DevTools 等）。
- **三件套各司其职（不拿 YAML 硬写逻辑）**：OpenCLI 放弃 YAML 管道与 `sitemaps/` 的源码历史进一步印证——**`GUIDE.md`**（人/AI 经验、避坑与积木说明）+ **`JSON`**（纯数据：带 schema 版本 `v` 的站点、路由、锚点、指纹与约束）+ **`JS`**（可选，纯浏览器原生代码，专治同源 `fetch`、框架状态/桥接、富文本与复杂交互）。
- **使用者主导的执行策略（User-Driven Policies）**：地图如实描述站点支持的终点与中断点（`draft`、`ready_handoff`、`submit`、`checkpoint`）及 WebMCP 注解（`consequentialHint` 等）；**停在哪一步、是否自动换页确认，由使用者或宿主 Agent 自主决定**，规范仅给出安全默认值提示。
- **清洁开源、只读技能目录与本地优先**：核心工具链纯本地运行；**已安装的 Skill 目录严格保持只读**，运行时本地自愈覆盖层、轨迹与省 Token 账本写入用户工作区（`~/.websitegps/` 或 `.websitegps/`，权限 `0700`/`0600`），绝不污染技能树或静默上报数据；社区贡献走标准 GitHub PR/Issue 流程。

---

## 2. 顶层五层抽象与「主域名 → 子应用」地图目录规范

> **架构模型**：站点（根域名/子应用） → 按需公共壳（`shared`） → 通用/参数路由页（`canonical` / `parameterized`）与页内子状态（`modes` / `overlays`） → 能力路线（`capabilities`，支持跨站点 `$ref` 接力）。

### 2.1 物理目录确定性法则（主域名 → 多端才拆子应用 / 单端平铺）
1. **一级目录 = 浏览器地址栏真实根域名（eTLD+1）**：如 `douyin.com`、`fanqienovel.com`、`xiaohongshu.com`、`weixin.qq.com`、`bilibili.com`、`google.com`、`zhihu.com`。拿到 URL 即可 **O(1)** 定位地图切片，彻底消灭起名分歧。
2. **二级子应用目录 = 多端才拆，单端平铺**：
   - **单端网站**（1 套前端/登录体系，如 `zhihu.com`、`x.com`、`xueqiu.com`）：直接平铺放 `site.json`。
   - **多端网站**（不同子域名或独立后台路径前缀）：优先用真实子域名（`www` / `creator` / `mp` / `channels` / `member` / `studio` / `flow`），同域按路径拆时用语义端名（`reader` / `writer` / `article`）。

| 根域名一级目录 | 组织方式 | 子应用目录 | 匹配 URL 边界 | 职责定位 |
| :--- | :--- | :--- | :--- | :--- |
| `fanqienovel.com/` | 多端拆二级 | `reader/` · `writer/` | `fanqienovel.com/*` vs `/main/writer/*` | 读者主站（读）vs 作家后台（写/管） |
| `douyin.com/` | 多端拆二级 | `www/` · `creator/` | `www.douyin.com/*` vs `creator.douyin.com/*` | 刷视频/热榜 vs 创作者中心发布 |
| `xiaohongshu.com/` | 多端拆二级 | `www/` · `creator/` | `www.xiaohongshu.com/*` vs `creator.xiaohongshu.com/*` | 笔记搜索/读详情 vs 创作平台发布 |
| `weixin.qq.com/` | 多端拆二级 | `mp/` · `channels/` · `article/` | `mp.weixin.qq.com/cgi-bin/*` · `channels.weixin.qq.com/*` · `/s/*` | 公众号后台、视频号助手（`wujie-app` shadowRoot）、文章阅读 |
| `bilibili.com/` | 多端拆二级 | `www/` · `member/` | `www.bilibili.com/*` vs `member.bilibili.com/*` | 主站查询 vs 创作中心 |
| `google.com/` | 多端拆二级 | `flow/` · `mail/` | `flow.google.com/*` · `mail.google.com/*` | Google Flow（`page_fetch` 直通）vs Gmail |
| `youtube.com/` | 多端拆二级 | `www/` · `studio/` | `www.youtube.com/*` vs `studio.youtube.com/*` | 观看检索 vs Studio 后台 |
| `amazon.com/` | 多端拆二级 | `kdp/` | `kdp.amazon.com/*` | Amazon KDP 电子书后台 |
| `letsign.com/`（第三方合同等） | 单端平铺 | *(独立站，供跨站 `$ref` 引用)* | 第三方电子签约域名 | 被 `fanqienovel.com/writer` 签约能力跨域名接力引用 |
| `zhihu.com/` · `x.com/` · `xueqiu.com/` · `ximalaya.com/` | 单端平铺 | *(无二级目录)* | 整站直接建模 | 零多余嵌套 |

### 2.2 站点内部结构
```text
<site-app>/
├── site.json                     # v、域名边界、auth_redirect_hosts、能力索引与 health_score
├── shared/                       # [可选] 多页公共壳：登录检测、导航、组件库 Toast、通用弹窗
│   └── shell.json
├── pages/                        # 页面地图：显式区分「通用固定页」vs「带后缀参数页」
│   ├── canonical/                # 固定路径入口/列表/总览页（支持多入口 URL 变体）
│   └── parameterized/            # 含 :id 路径段或 ?draft_id= 查询参数的模板页
│       └── <page>.json           # url_patterns、root_hint、overlays/modes、locators(含 depends_on/allow_methods)+指纹
└── capabilities/                 # 任务路线（可跨页、可跨站点 $ref 接力）
    └── <cap_id>/
        ├── GUIDE.md              # 精简手册：避坑 Quirks、必填/可选积木、终点/中断点、验收口径
        ├── capability.json       # v、WebMCP对齐元数据/4注解、策略降级链、constraints、retry_policy、risk_control、verify
        └── runner.js             # [可选] 纯浏览器原生 JS（page_state / page_fetch / page_bridge / 复杂交互）
```

### 2.3 八项核心底层规范（经 16 仓源码级校准）

1. **多根穿透与浏览器内工业级降噪引擎（`core/dom_radar.js`）**：
   - **DOM Clobbering 防护**：内置 `DOM_ACCESS_JS` 原型安全属性/方法读取，防 `<form><input name="action">` 遮蔽原生 DOM API（对标 `agent-browser`）。
   - **递归多根穿透 + 精确坐标变换**：穿透 `document` + `open shadowRoot` + `<slot>.assignedNodes({flatten:true})` + 同源 `iframe`，坐标累加精确计入 `border`、`padding` 与 CSS `scaleX`/`scaleY`。
   - **智能交互过滤 & 控件增强**：`cursor:pointer` 继承去重、`display:contents` 用 `Range` 测框、**隐藏 `<input type="radio|checkbox">` 提升至外层 `<label>`**（专治 Arco/AntD/抖音/微信单选卡片）、`HINT_FUNCTION` 同名/无字按钮行级消歧、`COMPOUND_INFO` 复合控件侧边信息（`select` 选项与总数、`date/time` 格式、`file` `accept`/`multiple`）。
   - **稳定页内 RefBook + 分层 Token 预算 + 脱敏**：通过 `WeakMap<Element, string>` + `Map<string, WeakRef<Element>>` + `epochId` 绑定短号 `e0..eN`（零 DOM 污染、跨 `snapshot`/`find`/`diff` 稳定）；`snapshot` 按 `actionable → context(heading/cell/header) → remainder` 分层装入 `maxTokens` 并按文档序输出；顶层可见 `<dialog>:modal` / `[aria-modal="true"]` 自动收窄作用域（支持 `ignoreModal: true`）；`password` 输入框强制掩码 `••••••••`。
   - **动作耦合 Diff + 70% 回退门控**：交互原子支持 `{ withDiff: true }` 顺手返回 `[+]/[~]/[- ref]` 增量变化（省 20–30% 轮次），若序列化 delta 超过全量 70% 自动回退全量；注明后台标签页 `content-visibility:auto` 渲染边界。

2. **四类高鲁棒定位原语 + 依赖元数据（`schemas/locators.schema.json`）**：
   - 定位原语：`role_name`、`anchored`（稳定文本锚点 → 向上行容器约束 → 内部目标，专治哈希 class 与重复单选框）、`text_bounds`（文案 + 叶节点/尺寸约束）、`css`（仅允许稳定语义类，`validator` 告警疑似哈希类名）。
   - 附加元数据：`root_hint`、`allow_methods`、`depends_on`（前置展开/激活依赖，如须先点开抽屉）、`status`（`draft`/`verified`）及返回 `match_level: 'exact'|'stable'|'reidentified'`。

3. **0-Token 本地指纹自愈精确算法与防误写状态机（`dom_radar.js` + `healer.mjs`）**：
   - **多维稳定指纹**：`tag`、`role`、`id`（滤哈希）、`stableAttrs`（过滤 14 项易变事件/样式属性）、`semanticClasses`（去哈希后缀）、`text`、`anchorLabel`、`iconSig`、`siblingIndex`、`bboxNorm`（归一化视口坐标）与 **`ancestorSig[]`**（`tag + role/semanticClass/id`，修复 Healenium 纯 `tag+id` LCS 在 React/Arco 页面失效的问题）。
   - **动态分母归一化 + 双模式评分 + Top1–Top2 Margin 护栏**（修复 Healenium 空字段白拿 0.43 分的缺陷）：
     - *常规模式*：通过阈值 `>= 0.65` 且 `top1 - top2 >= 0.08`（权重：`tag+role 0.22`、`ancestorLCS 0.20`、`stableAttrs 0.20`、`text/ariaName 0.16`、`semanticClasses 0.10`、`siblingIndex+bbox 0.07`、`iconSig 0.05`）。
     - *跨语言（i18n）模式*：页面 `lang` 未收录时将 `text/ariaName` 归零、其余结构权重归一化为 `1.0`，同时收紧阈值至 **`>= 0.78`** 且 Margin **`>= 0.10`**（防止误点相邻的「取消」与「发布」）。
   - **原生原语重生成与防污染回写**：按优先级合成新锚点并强制实时检验 **`matches.length === 1 && matches[0] === targetEl`**；主锚点回放阶段强制关闭静默自愈；仅在 `verify` 通过后由 `healer.mjs` 写入（先入 `fallbacks`/试用期，跨语言或低裕度自愈需 2 次干净命中再晋升主锚点）；失败候选记入定长 `rejected[]` 负面黑名单；严格剥离真实参数仅留 `%var%` 占位符。

4. **六种有序策略降级链（`strategies: [...]`）**：
   - `webmcp_native` → `page_state`（`__INITIAL_STATE__` / `__NEXT_DATA__`）→ `page_fetch`（同源页内 `fetch`）→ **`page_bridge`**（框架/组件桥接：Vue Pinia `$pinia._s`、React `__reactFiber$`/`__reactProps$`、closed shadowRoot 宿主方法如小红书 `<xhs-publish-btn>`）→ `dom_extract` → `slot_workflow`（必填主干 + 可选积木 + 未收录项单步补位）。
   - 执行信封诚实记录 `strategy_used`、`fell_back_from` 与 `match_level`。

5. **页内子状态、通用页面交互原子库与前置约束（`constraints`）**：
   - 同一 URL 支持声明多 `url_patterns` 与页内 `modes`（视频/图文模式）及 `overlays`（弹窗/抽屉/倒计时确认框）。
   - `dom_radar.js` 内置通用页面交互原子：`setControlledValue`（React/Arco 原型 setter）、`fillRichParagraphs`（ProseMirror `<p>`）、`dispatchMouseSequence`（`mousedown→mouseup→click`）、`waitEnabled`、`probeFloatingFeedback`（仅采浮层 Toast/Modal，自动排除 `contenteditable` 编辑区正文防误判）。
   - `capability.json` 声明 `constraints`（字数/Emoji 权重/数量上限/互斥参数）与可选 `risk_control`（如 `max_retries: 1`、`cooldown_ms`）。

6. **W3C WebMCP 精确对齐与防注入安全契约**：
   - 严格探测 **`document.modelContext`**（非 `navigator.modelContext`），通过 `await document.modelContext.getTools()` 获取即时 `Tool` 快照（绝不跨 `toolchange`/导航缓存），通过 `await document.modelContext.executeTool(toolObj, args, { signal })` 调用并 `JSON.parse()` 返回的 `DOMString`；同时在 `dom_radar.js` 中嗅探声明式 `<form toolname tooldescription toolautosubmit>` 作为陌生站 0-地图结构化发现信号。
   - `capability.schema.json` 对齐 WebMCP：`id` 符合 `[A-Za-z0-9_.-]{1,128}`，支持 `inputSchema` / `outputSchema`（JSON Schema 2020-12）与官方 4 布尔注解 **`readOnlyHint`、`untrustedContentHint`、`consequentialHint`、`debugging`**。
   - 安全防线：默认过滤 `debugging: true`、校验 `tool.origin === location.origin`、截断超长元数据描述；`untrustedContentHint: true` 提示宿主 Agent 隔离 UGC 返回内容；`consequentialHint: true` 映射安全默认终点并要求明确重试语义。

7. **跨站引用、可选终点模式与标准错误/重试契约**：
   - 支持跨站点 `$ref` 接力（如 `fanqienovel.com/writer` → `letsign.com`）与 `auth_redirect_hosts` 登录跳转识别；能力声明支持的 `modes`（`draft` / `ready_handoff` / `submit`）与 `checkpoints`（如 `otp_required`）。
   - CLI 与验证信封采用 5 类结构化错误码（`ARGUMENT_ERROR` / `EMPTY_RESULT` / `AUTH_REQUIRED` / `SECURITY_BLOCK` / `EVAL_ERROR` 含 `body_head`，严禁以空列表或 `-` 掩盖故障），写操作显式标注 `retry_policy: 'as_is'|'check_first'|'never'`，状态不明时标 `outcome: 'unknown'` 禁止自动重试。

8. **多语言界面免疫与渐进式发现（`i18n` + 3 级 `registry.json`）**：
   - 定位链优先语言无关属性（`data-testid`/`name`/`id`/`href`/`data-icon`），文案字段原生支持多语言字典 `{ "en": [...], "zh": [...], "ja": [...] }`，配合跨语言 0-Token 结构自愈验收后自动追加新语言条目；`matcher.mjs` 自动剥离 `/en-US/`、`/zh-CN/`、`?hl=` 语言路由段。
   - `registry.json` 与 `cli.mjs list` 支持 3 级渐进披露（`site → subapp → capability` + 分页 `--limit/--offset` + 大列表截断摘要），大幅压缩初始上下文；`validator.mjs` 强制所有能力与参数具备非空说明，并启用防误删门控 `--allow-removals=N`。

---

## 3. 参考项目与本地资产对标清单

完整 16 仓源码级索引见 [references/INDEX.md](../references/INDEX.md)，详细拆解与代码路径见 [docs/reference-study.md](./reference-study.md)。

- **01 · DOM 降噪（3 仓）**：`agent-browser`（纯 JS `dom_walk.rs` 蓝本、clobber 防护、隐式 radio 提升、行级消歧、70% delta 门控）、`pinchtab`（RefBook/DomEpoch、分层 `maxTokens`、密码脱敏、动作耦合 diff）、`playwright-mcp`（及上游 `microsoft/playwright` ARIA 序列化与 `find` 契约）。
- **02 · 自愈与缓存（5 仓）**：`healenium-{tree-comparing,web,backend,selector-imitator}`（动态分母归一化修复、负面黑名单、DOM 同一性校验、避开正则/哈希类污染）、`stagehand` v4.5（严格回放隔离 `selfHeal:false`、`%var%` 剥离、共识阈值、网络静默等待）。
- **03 · 目录与适配器（4 仓）**：`OpenCLI`（证实放弃 YAML、中文站 closed shadowRoot/Pinia/Fiber 实操、`COMPOUND_INFO`、5 类错误码与 fail-closed manifest）、`browserbase-skills`（只读 Skill 目录、`0700`/`0600` 权限、两遍路径模板化）、`unbrowse`（版本化严格 Schema、`fell_back`/`retry_policy`、验证门控）、`actionbook`（3 级渐进披露、`depends_on`/`allow_methods`/`health_score`）。
- **04 · 轨迹蒸馏与标准（4 仓）**：`Trace2Skill`（Lean Path、冻结快照原子补丁 + 跨文件配对 + 回滚）、`agent-workflow-memory`（`scroll/noop` 清洗、避开全量覆盖坑）、`SkillWeaver`（动态数字 `(\d+)` 泛化、静态检查、`draft→verified` 零自愈晋升门控）、W3C `webmcp`（精确 `document.modelContext`、4 注解、声明式表单与防注入安全模型）。
- **本地 4 项生产资产**：`creator-publish`、`novel-studio`、`agent-capabilities/skills/google-flow`、`ego-browser`（严格只抽离纯网站地图知识，剥离个人业务胶水）。

---

## 4. 分阶段实施总路线图（Phase 0 → Phase 5）

### Phase 0 · 规范冻结与 Schema 基线（已完成仓库初始化与 16 仓源码对标）
- **目标**：冻结 `WebsiteGPS` 顶层规范与 JSON Schema 基线。
- **关键任务**：
  1. 编写 `SPEC.md`（完整沉淀第 2 节全部 8 项底层规范、评分公式与信封契约）；
  2. 编写 4 份正式 JSON Schema（Draft 2020-12，带 `"v"` 版本与严格未知字段检查）：`schemas/site.schema.json`、`page.schema.json`、`locators.schema.json`、`capability.schema.json`（对齐 WebMCP 4 注解与 `inputSchema`/`outputSchema`）；
  3. 建立初始测试夹具规范。
- **验收标准**：4 份 Schema 可无损表达番茄双端（含 `letsign.com` `$ref`）、抖音双端（锚点定位 + 字数约束）、视频号（`wujie-app` shadowRoot）、小红书（`page_state` + `page_bridge` closed shadowRoot）与 Google Flow（`page_fetch` 降级链）。

### Phase 1 · 零浏览器依赖核心层 MVP（`core/`）
- **目标**：跑通“多根穿透降噪 + 0-Token 本地指纹自愈 + 通用交互原子 + 验收回写 + 脱敏校验 + 省 Token 账本”。
- **关键任务**：
  1. 实现 **`core/dom_radar.js`**（零依赖单文件，含 `DOM_ACCESS_JS`、递归 Shadow/`<slot>`/iframe 穿透与精确坐标、4 类定位原语、`__gps.audit/snapshot/find/diff/fingerprint`、分层 `maxTokens`、密码脱敏、Modal 自动收窄、`COMPOUND_INFO` sidecar、`HINT_FUNCTION` 消歧、双模式动态分母自愈评分 + Margin 护栏、通用交互原子 `{ withDiff }` 与声明式 WebMCP 嗅探）；
  2. 实现 **`core/matcher.mjs`**（根域名 `O(1)` 定位 → 子应用 → `auth_redirect_hosts` → 语言路由剥离 → `canonical/parameterized` 匹配与抽参 → `shared` 合并）；
  3. 实现 **`core/healer.mjs`**（post-verify 回写、DOM 同一性要求、试用期/共识晋升、`rejected[]` 黑名单、跨语言 `i18n` 追加、只读 Skill 目录保护写入用户工作区）；
  4. 实现 **`core/validator.mjs`**（4 份 Schema + 哈希类告警 + 敏感信息拦截 + 非空描述检查 + `--allow-removals=N` + `registry.json` 3 级索引自动编译）；
  5. 实现 **`core/stats.mjs`**（`0700`/`0600` 本地账本与省 Token 小票）与 **`core/cli.mjs`**（5 类错误码 + 分页 `list` / `match` / `inspect` / `heal-apply` / `validate` / `stats`）；
  6. 编写完整离线单测（Shadow DOM / `<slot>` / iframe、DOM Clobbering、锚点相对定位、跨语言 0-Token 自愈 + Margin 防误点、DOM 改版突变回归测试）。
- **验收标准**：离线突变测试中典型小改版 0-Token 本地自愈命中率 ≥ 85%、跨语言误点率 = 0%；复杂页（含 Shadow DOM）Token 压缩率 ≥ 85%；`validator.mjs` 100% 拦截测试敏感样本并告警哈希类。

### Phase 2 · 顶层 `SKILL.md` + 首批高难标杆站点实战闭环
- **目标**：用最能考验规范的真实站点跑通端到端实战、破坏性自愈与跨浏览器通用性验证。
- **关键任务**：
  1. 编写精炼顶层 `SKILL.md`（渐进式披露流程 + 可选执行策略指引 + 验证后再自愈原则）；
  2. 首批抽离 **5 个标杆地图切片**：`fanqienovel.com/{reader,writer}` + `letsign.com`、`douyin.com/{www,creator}`、`xiaohongshu.com/www`；
  3. 执行**破坏性自愈实战演练**（故意改坏 3 个主选择器，实测 0-Token 自愈 → 验收回写 → 次日 0-Token 命中），产出真实省 Token 小票数据。
- **验收标准**：不改地图文件，同一套先验同时兼容 `ego-browser` 与 Playwright/`agent-browser`，并有真实对比数据。

### Phase 3 · 陌生网站「探索 → 轨迹蒸馏 → 自动沉淀新地图」（`compiler.mjs`）
- **目标**：打通“陌生网站第 1 次低 Token 跑通 → 第 2 次自动升级成 0-Token 先验站”的自进化闭环。
- **关键任务**：定义本地 JSONL 轨迹格式（`0600`）；实现 `core/compiler.mjs`（Lean Path 去噪、两遍路径模板化自动区分通用/参数页、动态数字 `(\d+)` 泛化、冻结快照原子补丁 + 跨文件配对校验 + 失败回滚、`draft → verified` 零自愈晋升门控）。
- **验收标准**：任选 1 个未收录新网站，走通「零先验探索 → `compile`（`draft`）→ `validate` → 零自愈干净复跑晋升 `verified`」全闭环。

### Phase 4 · 冷启动 15–20+ 独立站点地图大迁移
- **目标**：建立覆盖主流创作写操作 + 常见站高频查询的冷启动护城河。
- **迁移清单**：`weixin.qq.com/{mp,channels,article}`（`wujie-app` shadowRoot 验证）、`xiaohongshu.com/creator`（closed shadowRoot `page_bridge` 验证）、`bilibili.com/{www,member}`、`google.com/{flow,mail}`、`youtube.com/{www,studio}`、`amazon.com/kdp`、`ximalaya.com`、`x.com`、`zhihu.com`、`xueqiu.com`、`reddit.com`。
- **验收标准**：全部地图 100% 通过 `validator.mjs`，自动编译 `registry.json` 与 README 健康矩阵。

### Phase 5 · 开源包装、透明基准评测与社区治理
- **目标**：以高星开源项目标准正式 Public 发布。
- **关键任务**：可复现 Token Savings Benchmark 脚本与报告、中英双语 README（GPS 对比动图 + 省钱小票 + 完整站点矩阵）、`CONTRIBUTING.md`、GitHub Actions CI、接入本地 Skills Manager 实测 dogfooding（验证只读技能目录零污染）后正式开源发布。
