# Publish or Draft Fanqie Short Story (`fanqienovel.com/writer`)

## Single-Page Architecture & Modal State Machine
`/main/writer/publish-short` (and `/main/writer/publish-short/:draft_id`) is a single-page editor combining the ProseMirror editor and the right-hand configuration panel (`publish-short-config`):

1. **Title & Body**: wait for `/main/writer/publish-short` to redirect to `/main/writer/publish-short/:draft_id` and finish initial draft hydration before filling `story_title_input` (`textarea[placeholder*='短故事名称']`), otherwise late empty-draft hydration can reset the title to `""`; then fill `story_body_editor` (`.ProseMirror[contenteditable='true']`).
2. **Right Config Panel**:
   - **AI Declaration**: click `ai_yes_radio_label` (`是`) or `ai_no_radio_label` (`否`) inside `.publish_short_config_use_ai`.
   - **Primary Category**: click `category_select_trigger` (`.publish-short-category-select`) → wait for `category_dropdown_popup` → match exact label among `category_option_item` (`.publish-short-category-select-item`). **Important**: the multi-select category dropdown stays open after clicking an option, ignores `Escape`, and obscures `trial_ratio_btn` directly underneath; explicitly dismiss it (click `category_select_trigger` or a neutral area) and confirm `category_dropdown_popup` is closed before proceeding.
   - **Lazy Cover Drawer** (`cover_file_input` is NOT mounted on initial load; image must be `jpg/jpeg/png` and `<= 5 MB`, recommended `600×800` 3:4):
     1. Click `cover_config_trigger` (`封面制作`) to open `.byte-drawer-wrapper`.
     2. Click `cover_drawer_local_upload_tab` (`本地上传`) to mount `cover_file_input`.
     3. Upload image (`<= 5 MB`) to `cover_file_input` (`.byte-drawer-wrapper input[type='file']`).
     4. Wait for visible `cover_crop_confirm_upload_btn` (`确认上传`, never `.ai-cover-local-content-btn`) and click it; then wait for visible & enabled `cover_drawer_confirm_done_btn` (`.ai-cover-local-content-btn`, `确定` — not the inactive `制作封面` tab's `完成制作`) and click it.
     5. Wait for `.byte-drawer-wrapper` to close and confirm `cover_preview_img` (`.publish-short-config-cover-container img`) has `complete && naturalWidth > 0`.
   - **Paid Trial Ratio**: enabled only after body meets minimum length. Click `trial_ratio_btn` (`去设置`) → choose desired paragraph divider `trial_payline_selection` (`.payNode-helper-wrap-line-selection`, 15%–85%, default 75%) → verify `trial_pay_badge` (`.serial-pay-node-badge`).
   - **Agreement Checkbox State Machine**: clicking `agreement_checkbox_label` on a fresh draft does **not** immediately check `agreement_checkbox_input`; it pops the `短故事发布事项` modal. Wait until `agreement_read_agree_btn` (`我已阅读并同意`) is enabled, click it, then verify `agreement_checkbox_input.checked === true`.

## Available Exits (`modes`)
- **`ready_handoff`**: fill editor and right-panel configuration, then pause without clicking header draft/submit buttons.
- **`draft`**: click `save_draft_btn` (`button[data-apm-action='core_chain_short_story_save_draft']`, `存草稿`) and verify `成功保存至草稿箱` via `window.__gps.probeFloatingFeedback()`.
- **`submit`**: click `next_step_btn` (`button[data-apm-action='core_chain_short_story_next_confirm']`, `下一步`; **not** a button titled `发布`). Handle the modal chain (`consequentialHint: true`, caller-driven):
  1. Optional content-check modal: click `content_check_basic_btn` (`仅基础检测`) / `content_check_continue_btn` (`继续发布`).
  2. Confirmation modal (`提交确认`): click `submit_confirm_ok_btn` (`确定`).
  3. **Post-Submit Verification (No URL Redirect)**: Fanqie remains on `/main/writer/publish-short/:draft_id` and renders `publish_success_modal` (`.publish-short-success-modal`, `"发布成功 已提交，预计1天内审核完成..."`) with buttons `返回短故事管理` / `再写一篇`. Cross-check via `fanqienovel.com/writer/read_writer_analytics` (`page_fetch`) if needed.

## Operational Caveats
- **Never scan editor body text for error strings**: always use `window.__gps.probeFloatingFeedback()` (`exclude_editable: true`) so story prose mentioning words like "失败" or "限制" never triggers false-positive failure detection.
- **Rich-text paragraphs**: `story_body_editor` explicitly binds `"fill_strategy": "dom"` so `window.__gps.fillRichParagraphs(locators.story_body_editor, paragraphs)` writes structured `<p>` nodes directly without hitting per-paragraph `execCommand` `verify_mismatch` on 300+ paragraph ProseMirror manuscripts.
