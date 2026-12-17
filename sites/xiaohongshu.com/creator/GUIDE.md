# Xiaohongshu Creator Platform (`xiaohongshu.com/creator`)

## 通用坑与鉴权
- **鉴权跳转**：同域 `/login` 与 `/creator/login` 确定性触发 `AUTH_REQUIRED`（exit 77）。
- **Pinia 状态桥**：线上页面 `has_pinia: false`，不要依赖 Vue/Pinia 私有 store，纯靠 DOM 与未签名身份接口。

## 图文/视频笔记发布 (`publish_note`)
- **两阶段懒加载状态机与离屏假 Tab 坑（P0）**：
  1. 初始 `/publish/publish` 默认落在 **`上传视频`**，二级表单控件（标题/正文/话题/开关/`<xhs-publish-btn>`）全部未挂载。
  2. **离屏复制 Tab 陷阱**：DOM 同时渲染一个离屏的 `div.creator-tab`（`"上传图文"`，位于 **`left: -9726px`**）以及 `.header-tabs` 内真正的可见 Tab（`left > 0`），且 `.creator-tab` 可能带 `aria-hidden="true"`。必须加视口边界约束（`rect.inView && rect.left > 0`）或使用 `.header-tabs .creator-tab[data-hp-kind='creator-tab-上传图文']`，绝不裸点 `.creator-tab`。
  3. 切到 `上传图文` 后 `input.upload-input` 切换为图片多选；上传图片后才挂载二级表单（加图用 `add_more_img_input` = `.img-list .top input[type='file']`）。
- **标题、TipTap 话题与 `#xxx新建话题` 零流量坑（P0）**：
  - `note_title_input` 限 20 加权字。
  - 点 `#topicBtn` 输入关键词，从 `#creator-editor-topic-container .item`（`.tippy-content` 内）点选以绑定 `<a class="tiptap-topic">` 平台话题 ID。
  - **严禁选中 `#xxx新建话题`**：短词（如 `#AI`）下拉首项常为零流量自建话题，必须过滤 `/新建话题/`，优先选带真实流量（`/浏览|讨论/`）的官方蓝标话题。
- **多路 `.d-select` 与 `.d-switch` 严格作用域**：
  - 页内 5 个下拉共用 `.d-select`，必须按容器锚定：`content_type_select`（`.declaration-control .d-select` → `.d-options` 选 **`笔记含AI合成内容`**）、`location_select`（`.address-card-wrapper .d-select`）、`visibility_select`（`.permission-card-wrapper .d-select`）。
  - 页内 3 个开关共用 `.d-switch`：原创限定 `.original-wrapper .d-switch`（注意 `.original-wrapper` 内部包裹 `.custom-switch-card`，`rejected` 不可宽泛排 `.custom-switch-card .d-switch`，仅排 `.post-time-switch-container .d-switch`；弹窗 `.originalContainer` 勾 `.d-checkbox-simulator` 点 `声明原创`）；定时限定 `.post-time-switch-container .d-switch`，时间输入框为 `.post-time-wrapper input.d-text`（实测省略 `type="text"` 属性且 `placeholder=""` 为空，旧版回退在 `.post-time-switch-container` 内）。
- **Closed Shadow DOM (`<xhs-publish-btn>`) 与「定时发布」消歧（P0）**：
  - 底部 **`暂存离开`**、**`发布`**（或开启定时后的 **`定时发布`**）封装在 `<xhs-publish-btn>` 的 **closed `shadowRoot`** 内，light-DOM `dom_radar.js` 无法穿透，必须通过浏览器无障碍角色调用：
    - 存草稿：`role:button[name="暂存离开"]`
    - 立即发布：`role:button[name="发布"]`
    - 定时发布：**`role:button[name="定时发布"]`**（`schedule_publish_btn`）。**CRITICAL**：严禁按裸 `text="定时发布"` 点击——表单开关文字 `.post-time-switch-container .custom-switch-text-content` 同名，误点会把定时开关**关掉**！
- **验收与配额**：
  - 草稿：点击 `暂存离开` 后右上角 `.header-draft`（`草稿箱(N)`）数字递增，按视口坐标点击打开 `.d-drawer.draft-drawer` 核验 `.draft-title-text`；注意 **100 条草稿上限**（`XHS_DRAFT_QUOTA_FULL`）。
  - 发布：核验跳转 `https://creator.xiaohongshu.com/publish/success?...` 显示 **`发布成功`**。

## 数据巡检 (`creator_home`, `data_analysis`, `inspiration`, `events`)
- **HTTP 406 签名接口黑名单（CRITICAL — 禁止裸 `fetch`）**：
  - `GET /api/galaxy/v2/creator/datacenter/account/base` → **HTTP 406**（需 `x-s`/`x-t` 请求签名）
  - `GET /api/galaxy/creator/datacenter/note/analyze/list` → **HTTP 406**（需 `x-s`/`x-t` 请求签名）
  - 严禁对上述数据中心接口直接无签名 `fetch()`，一律改从已渲染 DOM 提取（或被动旁听页面自带签名响应）。
- **可用无签名 HTTP 200 身份接口**：
  - `GET /api/galaxy/user/info`
  - `GET /api/galaxy/creator/home/personal_info`
  - 可选活动/灵感接口（若触发签名拦截图则降级 DOM）：`/api/galaxy/creator/select/topic/detail`、`/api/galaxy/v2/creator/activity_center/list?sort=&source=&topic_activity=&type=`。
- **已验证零哈希 DOM 表面**：
  - `/new/home`：`.user-info`、`.home-card-wrapper`、`近7日` KPI 卡片。
  - `/statistics/data-analysis`：`table.d-new-table`（`table.d-new-table.d-table-fixed`）与 `table tbody tr`。
  - `/new/inspiration`：点 `知识`（`div.d-tabs-header.d-clickable`）读 `.classic-topics-container`。
  - `/new/events`：`全部活动` 页签与 `.card-box` 活动卡片。

## 评论与 @ 管理入口避坑（主站通知页）
- **创作平台 404 坑**：`https://creator.xiaohongshu.com/new/comment-manage` 返回 **404**；真实评论与 `@` 管理入口位于主站 `https://www.xiaohongshu.com/notification`（「评论和@」Tab `.reds-tab-item.active.tab-item`）。
- **身份核验 406 坑**：`edith.xiaohongshu.com/api/sns/web/v2/user/me` 裸调返回 **HTTP 406**；身份核验走创作者端无签名 HTTP 200 接口 `GET https://creator.xiaohongshu.com/api/galaxy/user/info`。
- **主站通知页已验证零哈希 DOM 表面**：
  - 评论列表项：`.tabs-content-container .container`
  - 关键字段：`.user-info a`（评论者）、`.interaction-hint`（互动类型）、`.interaction-time`（相对时间）、`.interaction-content`（评论正文）、`.quote-info`（引用笔记/原评）、`.action-reply`（回复操作）。
- **已删评论与去重坑**：已删除评论显示为 `原评论已删除` 且不渲染 `.action-reply`；`.interaction-time` 为相对时间，须结合评论者与内容做内容哈希去重。
