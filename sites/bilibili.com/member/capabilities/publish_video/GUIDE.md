# Publish or Draft Bilibili Video (`bilibili.com/member`)

## Pre-Flight Session Check (`credentials: "include"`)
- Before uploading large video files, verify `https://api.bilibili.com/x/web-interface/nav` from `member.bilibili.com` using **`fetch('https://api.bilibili.com/x/web-interface/nav', { credentials: 'include' })`** and confirm `data.isLogin === true`.
- **Cross-origin pitfall**: omitting `credentials: "include"` sends a cookie-less request from `member.bilibili.com` to `api.bilibili.com` and falsely reports `isLogin: false`.

## Verified Controls & Drift Fixes
- **Unified 「创作声明」 Dropdown (replaces legacy `自制` / `转载` radios)**:
  - Click `creator_declaration_input` (`input[placeholder="请选择符合您视频内容的创作声明"]`) to open the unified declaration menu containing `<article class="vu-hover-tips option-hover-tips">` options: `内容无需标注`, `含AI生成内容` (`creator_declaration_opt_ai`), `含虚构演绎内容`, `内容为转载` (`creator_declaration_opt_repost`), and `内容为自制：未经作者允许，禁止转载` (`creator_declaration_opt_original`).
- **Modal-Scoped Dual Covers (`overlays.cover_crop_modal`)**:
  - `#editor_4_3` (`cover_4_3_tab`) and `#editor_16_9` (`cover_16_9_tab`) only mount inside `overlays.cover_crop_modal` after clicking `cover_add_trigger` (`添加封面` / `更改封面`).
  - Inside `cover_crop_modal`, switch to `上传封面` (`cover_modal_upload_tab`) / `cover_modal_file_input`, inspect or toggle **`双比例同步改动`** (`cover_dual_sync_toggle`) so 4:3 and 16:9 crops match intent, and confirm via **`<div class="button submit">完成</div>`** (`cover_confirm_btn` — a `<div>`, **not** a native `<button>`).
- **Tags (`<= 10`) — Duplicate Input Filter & `<svg>` Close Event**:
  - `input.input-val[placeholder*="回车键Enter"]` matches **2** inputs on the page; always anchor to `*标签` and pick the **first visible input with `rect.width > 40`** (`tag_input`).
  - Auto-generated default tags (`.label-item-v2-container`) use inline `<svg>` close icons that lack a native `.click()` method in some DOM bindings; remove stale chips via `svgEl.dispatchEvent(new MouseEvent('click', { bubbles: true }))` before inserting new tags with `Enter`.
- **Quill Description (`desc_editor`)**: focus `div.ql-editor` and use `insertText` / rich fill rather than setting `.value`.

## Draft Verification & GPS Neutrality
- Clicking **`存草稿`** (`save_draft_btn`, `<span class="submit-draft">`) redirects to `/platform/upload-manager/article?group=draft`, where the saved draft appears alongside existing drafts without disturbing them and exposes `draft_edit_link` (`a.bcc-cmadc-btn.edit`).
- Terminal **`立即投稿`** (`publish_btn`, `<div class="submit-actions">`) stays strictly in `slots.optional` (`consequentialHint: true`, no `default_mode`); caller/user decides whether to save draft (`draft`), reopen for review (`ready_handoff`), or submit (`submit`).
