# Google Flow (`google.com/flow`)

## 通用坑、风控与 `dom_hints`
- **多域名与多语言**：覆盖 `flow.google.com/project/:id` 与 `labs.google/fx/.../tools/flow/project/:id`，界面随浏览器语言变化（`multi_locale: true`）；`selectors.json#dom_hints` 声明 `cdk-overlay` 与 `mat-mdc-button-disabled`。
- **绝对非并发 & 零盲重试红线**：同一账号/会话严禁多客户端并发操作；遇 `accounts.google.com` 登录/2FA（`AUTH_REQUIRED`）、`/sorry`、CAPTCHA、异常活动（`SECURITY_BLOCK`）或点数不足，立刻中止（`retry_policy: "never"`）。点击付费生成/超分后若发生超时/网络不确定，必须返回 `outcome: "unknown"` 并先巡检画布网格再决定。
- **Flow Agent 侧栏/开关遮挡**：
  - 若 `flow-agent-panel` 打开，`flow-prompt-box` 会被卸载；先点 `flow_agent_panel_close_btn`（`right_panel_close`）。
  - 若 `flow_agent_toggle_btn` 带 `.checked`，必须先关闭它，手动 `settings_btn` 与点数预览才会出现。
- **点数预算门控**：`credit_preview`（`.cdk-overlay-pane span.credit-cost-label`，中英日多语 `N credits` / `N 个点数`）**仅在 Settings 弹窗打开期间挂载**，提交前必须核对 `<= max_credits`。
- **无静态 `<input type="file">`** & **首次上传版权弹窗**：点击 `add_media_btn`（注意勿点右上角 `header_add_media_menu_btn`）后，点 `upload_media_btn`（桌面端 `flow-add-menu-popover-content button.sidebar-upload-btn`，窄视口 `<flow-mobile-add-menu>` 内为 `button.upload-button`）动态唤起系统文件选择器，须提前挂 `waitForFileChooser()`。新账号首次上传会弹一次性 `"Rights to use this image"`（`overlays.upload_rights_consent_modal`），仅在素材有合法授权时点 `upload_rights_agree_btn`（`I agree` / `我同意`）。`zh-CN` 下素材列表 `aria-label` 为 `"资源列表"`。
- **ProseMirror 输入与真实指针点击**：`prompt_input`（`flow-prompt-box div.ProseMirror[role='textbox']`）用 `fillRichParagraphs`（`execCommand('insertText')`）或原生粘贴才能让 Angular 表单解除 `generate_btn` 的 `mat-mdc-button-disabled`；`generate_btn` 必须用真实指针坐标点击（非合成 `el.click()`）。

## 生图 (`project_canvas` — Image 模式)
- 打开 `settings_btn` → 选 `settings_mode_image_toggle`（`Image`）。
- **比例下拉（与视频不同）**：生图模式比例是下拉触发器 `settings_image_aspect_dropdown_btn`（`.cdk-overlay-pane button.aspect-ratio-menu-trigger`），展开 14 个 `role="menuitemradio"`（`8:1`..`1:1`）。
- 配置模型（`settings_model_selector_btn`）、分辨率（`1K`/`2K`）、Thinking 档位（`settings_image_thinking_high`）与张数（`x1`），读取 `credit_preview` 后关闭弹窗并生成。
- **成图验收防虚拟列表复用**：Flow 虚拟化网格滚动会复用旧上传图且参考图与成图 `alt` 相同，须结合 `flow-image-tile img.image[data-media-id]` 的生成标记（`redo` 图标）与 `naturalWidth > 0` 判定新图。

## 生视频 (`project_canvas` — Video 模式)
- 打开 `settings_btn` → 选 `settings_mode_video_toggle`（`Video`）→ 选子模式：
  - `Frames`（`settings_video_submode_frames`）：提示框切换为 `start_frame_slot`、`swap_frames_btn`、`end_frame_slot`。
  - `Ingredients`（`settings_video_submode_ingredients`）：显示 `add_media_btn` 参考素材入口。
- 选择行内比例单选（`16:9` / `9:16`）、模型、分辨率（`720p`）、张数（`x1`）与时长滑块。
- **时长滑块偏移公式（CRITICAL）**：`settings_video_length_slider`（`min="0"`, `max="12"`）是**以 3 秒为起点的 0 索引偏移**（`slider_value = duration_seconds - 3`：如 `3` → `6s` 18 点、`6` → `9s` 27 点、`12` → `15s` 60 点）。用 `setControlledValue` 设置后回读 `settings_summary` 与 `credit_preview`。
- **画布视频卡片无 `<video>` 标签**：`project_canvas` 上生成的视频渲染为 `flow-video-tile img.thumbnail`（`alt="Generated video thumbnail"`）叠 `mat-icon` `play_circle`，没有 `<video>` 或 `<a href*="/edit/">`；点击卡片经 Angular 路由进 `asset_edit`。

## 视频超分与下载 (`asset_edit`)
- **异步 `src` 水合与新版/窄视口编辑器 DOM**：进入 `/project/:project_id/edit/:edit_id` 后 `<video>` 先挂载、`src`（`https://flow-content.google/video/<uuid>`）稍后异步填充，必须等到 `video.currentSrc` 非空且就绪。实测新版/窄视口编辑器视频挂载在 `flow-video-editor video.main-video`，时间码挂载在 `flow-video-playback-controls span.time-display`（格式 `"0:00 / 0:05"`）。
- **无独立超分按钮**：超分藏在 `Download media` 菜单内：`270p Animated GIF` / `720p Original size` / `1080p Upscaled` / `4K Upscaled · 50 credits`。
- **窄视口折叠菜单（CRITICAL）**：窄窗下 `flow-editor-header` 会把 `download_btn` 折叠进 `more_options_btn`（`More options` / `more_vert`），须先点 `more_options_btn` → `more_options_download_item`（`Download media`）再选分辨率子菜单。
- **跨域下载**：直调 `fetch()` 拉取签名视频 URL 可能被 CORS 拦截，优先点击菜单项并捕获浏览器原生下载事件（`waitForEvent("download")`）。
