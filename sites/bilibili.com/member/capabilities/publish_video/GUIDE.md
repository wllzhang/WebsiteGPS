# Publish or Draft Bilibili Video (`bilibili.com/member`)

## Pre-Flight Session Check (`credentials: "include"`)
- Before uploading large video files, verify `https://api.bilibili.com/x/web-interface/nav` from `member.bilibili.com` using **`fetch('https://api.bilibili.com/x/web-interface/nav', { credentials: 'include' })`** and confirm `data.isLogin === true`.
- **Cross-origin pitfall**: omitting `credentials: "include"` sends a cookie-less request from `member.bilibili.com` to `api.bilibili.com` and falsely reports `isLogin: false`.

## Verified Controls & Drift Fixes
- **Unified 「* 创作声明」 Dropdown (upper form below `* 标题` — NOT inside `更多设置`!)**:
  - Do **not** look for AI declaration inside the bottom `更多设置（含声明与权益…）` drawer (that section only holds watermark, visibility, derivative/re-creation, and interaction toggles).
  - The real **`* 创作声明`** lives in the upper form right below `* 标题` inside **`.statement-main`**: click `creator_declaration_input` (`input[placeholder="请选择符合您视频内容的创作声明"]` or `.statement-main .bcc-select-input-wrap`) to open the menu (`<article class="vu-hover-tips option-hover-tips">` inside `.statement-main li.bcc-option`), select **`含AI生成内容`** (`creator_declaration_opt_ai`; other options: `内容无需标注`, `含虚构演绎内容`, `内容为转载`, `内容为自制：未经作者允许，禁止转载`), and verify `.statement-main .bcc-select-input-inner`'s `.value` becomes **`含AI生成内容`**.
- **Modal-Scoped Dual Covers (`overlays.cover_crop_modal`)**:
  - `#editor_4_3` (`cover_4_3_tab`) and `#editor_16_9` (`cover_16_9_tab`) only mount inside `overlays.cover_crop_modal` after clicking `cover_add_trigger` (`添加封面` / `更改封面`).
  - Inside `cover_crop_modal`, click `上传封面` (`cover_modal_upload_tab`) paired with `waitForFileChooser()` (or attach to `cover_modal_file_input`), inspect or toggle **`双比例同步改动`** (`cover_dual_sync_toggle`) so 4:3 and 16:9 crops match intent, and confirm via **`<div class="button submit">完成</div>`** (`cover_confirm_btn` — a `<div>`, **not** a native `<button>`).
- **Tags (`<= 10`) — Duplicate Input Filter & Auto-Injected Default Tag Cleanup**:
  - `input.input-val[placeholder*="回车键Enter"]` matches **2** inputs on the page; always anchor to `*标签` and pick the **first visible input with `rect.width > 40`** (`tag_input`).
  - After video parsing finishes, Bilibili **auto-injects unrelated default tags** (e.g. `校园` / `生活记录` / `记录`) as `.label-item-v2-container` chips whose inline `<svg>` close icons lack a native `.click()` method in some DOM bindings. Always remove all stale chips via `svgEl.dispatchEvent(new MouseEvent('click', { bubbles: true }))` before inserting target tags with `Enter`.
- **Quill Description (`desc_editor`) & Scheduled Publishing**:
  - Focus `div.ql-editor` and use `insertText` / rich fill rather than setting `.value`.
  - For scheduled release, toggle `schedule_switch` (`定时发布`) and set `schedule_time_input` (`YYYY-MM-DD HH:MM`).

## Draft Verification, Submit, Geetest Checkpoint & GPS Neutrality
- **Draft (`存草稿`)**: Clicking **`存草稿`** (`save_draft_btn`, `<span class="submit-draft">`) redirects to `/platform/upload-manager/article?group=draft`, where the saved draft appears alongside existing drafts without disturbing them and exposes `draft_edit_link` (`a.bcc-cmadc-btn.edit`).
- **Submit (`立即投稿`) & False `[role="dialog"]` Trap**: Terminal **`立即投稿`** (`publish_btn`, `<div class="submit-actions">` / **`span.submit-add`**) stays strictly in `slots.optional` (`consequentialHint: true`, no `default_mode`). Outer page containers on Bilibili may carry `[role="dialog"]` attributes — **never block clicking `立即投稿` on a generic `[role="dialog"]` check**.
- **Geetest Checkpoint & Success Verification**: After clicking `立即投稿`, simultaneously watch for **`.geetest_panel` / `.geetest_box`** (`checkpoints[0]: geetest_captcha_gate` — halt immediately for human completion, never automate bypass) and confirmation text **`稿件投递成功`** (`submit_success_banner`).
