# WeChat Channels (`weixin.qq.com/channels`)

## 通用坑、Wujie Shadow DOM 与鉴权
- **同域登录页拦截（无 `<wujie-app>`）**：会话过期时同域跳转 `https://channels.weixin.qq.com/login.html` 或 `/platform/login`（`AUTH_REQUIRED`, exit 77）。登录页不挂载 `<wujie-app>`，切勿在未登录时查 Shadow DOM；交由用户扫码回到 `/platform/post/create` 后再继续。
- **Wujie 微前端架构 (`root_hint: "shadow:wujie-app"`)**：
  - `/platform/post/create`、`/platform/post/draftListManager`、`/platform/statistic/post`、`/platform/comment` 均挂载在 `<wujie-app>` 开放 `shadowRoot` 内，而其 JS 运行在隐藏 `0×0` 同源 `<iframe name="content" src="/empty.html">` 中。
  - 始终通过 `dom_radar.js` + `root_hint: "shadow:wujie-app"` 遍历（绝不用裸 `document.querySelector`）；`dom_radar.js#getShadowHostDocument` 会跳过 `0×0` 沙箱 iframe 裁切，返回真实顶层视口坐标。所有封面弹窗与 `原创权益` 弹窗也均挂载在 `shadow:wujie-app` 内。
- **隐藏 `.weui-desktop-dialog` 陷阱**：`shadow:wujie-app` 内预渲染了大量隐藏的 `.weui-desktop-dialog`（报错/扫码/带货模板），**严禁**裸查 `.weui-desktop-dialog` 判定弹窗存在，必须沿祖先链校验 `display !== 'none' && visibility !== 'hidden' && opacity > 0 && rect.width > 0`。
- **`dom_hints`**：通过 `selectors.json#dom_hints` 配置 `weui-desktop-*` 与 `ant-*` 弹窗/禁用/提示类。

## 视频/图文发表 (`post_create`, `draft_list`)
- **上传与就绪门控**：点 `.ant-upload.ant-upload-drag`（`video_upload_dropzone`）配 `waitForFileChooser`（或直挂 `video_file_input`）；封面生成与上传遮罩期间 `save_draft_btn` / `publish_btn` 带 `weui-desktop-btn_disabled`，必须等到 `.weui-desktop-btn_disabled` 消失且无可见 `[class*='mask-layer']` 再改封面或保存。
- **正文 `#话题` 与短标题符号白名单（P0）**：
  - `caption_editor`（`div.input-editor`）输入 `#<话题>` 后按原生 `Space` 即可自动转为 `<span class="hl topic" data-type="topic">`。
  - **短标题作用域**：必须用 `.post-short-title-wrap input, input[placeholder*='短标题']`（视频 `<= 16` 字，图文 `<= 22` 字）；**严禁**用宽松 `input[placeholder*='标题']`（会撞隐藏合集弹窗 `.create-collection-input input`）。
  - **严格符号白名单**：禁止 `!` / `！` 等非白名单符号（仅允许 `《》`、引号 `""`/`“”`、`:`、`+`、`?`、`%`、`℃` 与空格），违规会触发行内报错并**禁用橙色 `发表` 按钮**。
- **双封面工作台（`3:4` 个人主页 + `4:3` 分享卡片）**：
  - 封面卡片内 `.edit-btn` 为 `pointer-events: none`，必须直接点击 `.vertical-cover-wrap .vertical-img-wrap`（3:4）与 `.horizon-cover-wrap .horizon-img-wrap`（4:3）。
  - 第二张封面可能先弹出 `"使用此素材作为封面？"` 浮层（`.img-recommend-wrap`），点 `.btn-directly-edit`（`直接编辑`）进入弹窗。
  - 弹窗 `.edit-cover-dialog` 内点 `.single-cover-uploader-wrap .wrap`（`上传封面`）+ `waitForFileChooser`；原比例 `1080×1440` / `1440×1080` 会跳过裁剪子弹窗（`裁剪封面图`）。
  - **矮视口内滚坑**：`.edit-cover-dialog .weui-desktop-dialog__wrp`（`scrollHeight ~838px`）在 ~649px 矮视口下会把 `.cover-set-footer` 的 `确认` 推出屏外；必须对 `cover_dialog_confirm_btn` 调 `scrollIntoView({ block: 'center' })`（滚动外层主窗口无效）。
- **位置、账号分级原创声明、AI 标注与定时互斥**：
  - **位置隐私**：视频号默认自动填本机所在城市！除非明确需要，务必点 `location_trigger`（优先内部 `.post-position-wrap .position-display-wrap` / `.weui-desktop-form__dropdown`，窄视口下外层 `.post-position-wrap` 可能点不展开）改选 **`不显示位置`**（`location_no_location_option`）。
  - **原创声明（账号权限分级 + 两步弹窗）**：`.declare-original-checkbox` 仅对开通原创权限的账号渲染，缺失时记 `original_not_unlocked` 继续而非报错。存在时：① 点 `original_checkbox` 弹 `原创权益` 弹窗（`overlays.original_declaration_modal`）；② 勾选 `original_modal_agree_checkbox` 解除 `声明原创` 禁用；③ 点 `original_modal_confirm_btn`。
  - **视频标注（AI 声明）**：在原创下方点 `.mark-tag-select`（`video_annotation_trigger`）展开 `.mark-tag-options`，精确点叶子 `.mark-tag-option` 文本 **`含AI生成内容`**（`video_annotation_ai_option`）；切勿点父容器 `.mark-tag-options`（几何中心会误中 `内容包含营销广告`）。
  - **定时发表与草稿互斥（CRITICAL）**：选 `schedule_radio_timed`（`定时发表`）并填 `schedule_time_input` 后，**`save_draft_btn`（`保存草稿`）会自动置灰禁用**！且 `<dl>` 日期时间弹窗若仅改隐藏态 `<ol><li>` 会导致提交值回落默认时间，需打开可见 `<dl>` 对内层可写 `HH:MM` 输入框用原生 CDP 输入提交；完成后点 Shadow DOM 内安全标签 + `Escape` 收起日历浮层。定时模式只能停在页面交接或点 `publish_btn`（`发表`）。
- **验收**：点 `保存草稿` 不会自动跳页且 Toast 不可靠，需进 `/platform/post/draftListManager`（`draft_list`）核验 `.post-draft-item`；点 `发表` 后验证跳转 `https://channels.weixin.qq.com/platform/post/list`。

## 数据巡检 (`platform_home`, `statistic_post`)
- **DOM 提取**：`/platform` 在顶层文档读 `.account-info` / `.data-name`；`/platform/statistic/post` 在 `shadow:wujie-app` 内点 `单篇视频`（`li.weui-desktop-tab__nav`）等 `li.weui-desktop-tab__nav_current`，提取 `table.ant-table-fixed` / `tbody tr.ant-table-row`（列：`发布时间`、`完播率`、`平均播放时长`）。
- **同源 POST 接口**：
  - `POST /cgi-bin/mmfinderassistant-bin/auth/auth_data`
  - `POST /cgi-bin/mmfinderassistant-bin/auth/get_auth_info`
  - `POST /cgi-bin/mmfinderassistant-bin/notification/notification_list`

## 评论管理 (`comment_manage`)
- **入口与 Shadow 根**：`https://channels.weixin.qq.com/platform/comment`（`root_hint: "shadow:wujie-app"`）。
- **语义定位器（`shadow:wujie-app`）**：`.feeds .scroll-list`（评论列表滚动容器）、`.weui-desktop-tab__nav`（页签导航）、`.weui-desktop-dropdown__list-ele`（筛选下拉项）。
- **同源只读 POST API**：
  - `POST /cgi-bin/mmfinderassistant-bin/post/post_list`
  - `POST /cgi-bin/mmfinderassistant-bin/comment/comment_list`（通过 `levelTwoComment` 内 `@finder` 作者回复实现精确判重）。
