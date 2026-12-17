# Bilibili Creator Studio (`bilibili.com/member`)

## 通用坑与鉴权
- **跨域登录预检必须带 `credentials: "include"`**：在 `member.bilibili.com` 调 `fetch('https://api.bilibili.com/x/web-interface/nav', { credentials: 'include' })` 校验 `data.isLogin === true`；漏传会发无 Cookie 请求导致误判未登录。
- **鉴权跳转**：未登录跳转至 `passport.bilibili.com` 或同域 `/login`（`AUTH_REQUIRED`, exit 77）。
- **路由区分**：`/platform/upload-manager/article?group=draft` 用于草稿验收（`video_upload`），`/platform/upload-manager/article` 用于稿件列表（`content_manage`）。
- **假 `[role="dialog"]` 陷阱**：B 站外层容器常带 `[role="dialog"]` 属性，**切勿**用裸 `[role="dialog"]` 拦截点击 `立即投稿`。

## 视频发布与草稿 (`video_upload`)
- **统一「* 创作声明」下拉（在 `* 标题` 下方，不在 `更多设置` 里）**：
  - 底部 `更多设置（含声明与权益…）` 仅含水印/可见性/二创/互动开关。
  - 真正的 `* 创作声明` 在 `.statement-main`：点 `creator_declaration_input`（`input[placeholder="请选择符合您视频内容的创作声明"]` 或 `.statement-main .bcc-select-input-wrap`）展开 `.statement-main li.bcc-option`，选 **`含AI生成内容`**（`creator_declaration_opt_ai`，其余选项：`内容无需标注` / `含虚构演绎内容` / `内容为转载` / `内容为自制：未经作者允许，禁止转载`），验证 `.statement-main .bcc-select-input-inner` 的 `.value === '含AI生成内容'`。
- **双比例封面弹窗 (`overlays.cover_crop_modal`)**：
  - 点击 `cover_add_trigger`（优先 `.cover-empty-pill, .cover-empty, .cover-slot`，窄视口下勿点外层 `div` 祖先否则易被左侧栏遮挡）后弹窗才挂载 `#editor_4_3`（`cover_4_3_tab`）与 `#editor_16_9`（`cover_16_9_tab`）。
  - 弹窗内点 `上传封面`（`cover_modal_upload_tab`）配 `waitForFileChooser()`（或直挂 `cover_modal_file_input`），按需勾选 **`双比例同步改动`**（`cover_dual_sync_toggle`），最后点 **`<div class="button submit">完成</div>`**（`cover_confirm_btn` 是 `<div>`，非 `<button>`）。
- **标签 (`<= 10`) — 双输入框消歧与自动注入默认标签清理**：
  - `input.input-val[placeholder*="回车键Enter"]` 命中 2 个输入框；始终锚定 `*标签` 取首个 `rect.width > 40` 的可见输入框（`tag_input`）。
  - 视频解析完后 B 站会自动注入无关默认标签（如 `校园` / `生活记录` / `记录`），其 `.label-item-v2-container` 内联 `<svg>` 关闭图标缺少原生 `.click()`；先用 `svgEl.dispatchEvent(new MouseEvent('click', { bubbles: true }))` 清空再回车写入目标标签。
- **Quill 简介与定时发布**：`desc_editor`（`div.ql-editor`）聚焦后用 `insertText` / 富文本写入；定时发布开关为 `.time-switch-wrp .switch-container`（激活态 `.switch-container-active`）；**时区框陷阱**：`.d-time-container` 内第一个 `<input>` 是时区 `(UTC+08:00)...`，真实日期/时间控件是 `div.date-picker-date > p.date-show` 与 `div.date-picker-timer > p.date-show`（展开 `.time-picker-panel-select-wrp` 需真实 CDP 鼠标点击提交）。
- **草稿、投稿与极验检查点**：
  - **存草稿**：点 `save_draft_btn`（`<span class="submit-draft">`）后跳 `/platform/upload-manager/article?group=draft`，可见 `draft_edit_link`（`a.bcc-cmadc-btn.edit`）。
  - **立即投稿**：`publish_btn`（`span.submit-add`）点击后同时监听 **`.geetest_panel` / `.geetest_box`**（`overlays.geetest_captcha_gate` — 遇验证码立刻暂停交人工，严禁绕过）和 **`稿件投递成功`**（`submit_success_banner`）。

## 数据巡检 (`home`, `content_manage`)
- **优先同源/带凭证 JSON 接口（HTTP 200, `code: 0`）**：
  - `GET https://api.bilibili.com/x/web-interface/nav`（`credentials: "include"`）— 登录态与账号身份。
  - `GET https://member.bilibili.com/x/web/data/index/stat` — 首页总览与日增量（`total_click`, `total_fans`, `total_like`, `total_coin`, `total_fav`, `total_reply`, `total_dm`, `total_share`, `incr_click`, `incr_fans`）。
  - `GET https://member.bilibili.com/x/web/archives?status=<status>&pn=<page>&ps=<page_size>` — 分页稿件与单稿数据。
- **DOM 活动扫描与兜底**：
  - `/platform/home` 已无 `有奖征稿` 顶栏文案，改读 `.cc-header`、`.data-card`、**`热门活动`**（`.notice-txt`）与侧栏 **`创作激励`**（`.bcc-nav-slider-item__wrap.group-item`）。
  - `/platform/upload-manager/article` 读 `.article-list_wrap` / `.article-card` / `.meta-footer`。

## 评论管理 (`comment_manage`)
- **入口 URL**：`https://member.bilibili.com/platform/comment/article`。
- **语义定位器**：`.comment-list-item`（单条评论项）、`.ci-content`（评论内容）、`.ci-action .reply.action a`（回复触发按钮）、`textarea`（回复输入框）。
- **只读 API 与旧接口避坑**：
  - `GET https://api.bilibili.com/x/v2/reply/up/fulllist?order=1&filter=-1&type=1&pn=1&ps=25&charge_plus_filter=false`（必须带 `credentials: 'include'`，通过 `up_action.reply` 字段精确判重）；
  - **避坑**：旧接口 `/x/web/replies` 返回空数组，切勿使用。
