# Publish or Stash Douyin Video / Image-Carousel (`douyin.com/creator`)

## Constraints
- **Title length**: `<= 30` weighted characters in video mode (`<= 20` in native image-text mode `?default-tab=3`); each emoji counts as `2`.
- **Hashtags**: maximum `5` `#话题` tags inside the ByteDance Ace/Slate `caption_editor` (`data-slate-editor="true"`). Batch `execCommand('insertParagraph')` drops subsequent lines or leaves plain text; move the caret to the end, press `Enter`, insert `#<topic>` via native text input (`Input.insertText`), wait for `caption_topic_suggest_box` (`div.mention-suggest-mount-dom`), and press `Enter` so each tag binds as a blue `[data-mention="#"]` chip.
- **Image carousel**: up to `18` static images; `.gif` is rejected.

## Verified Widget & Modal State Machines
- **Visibility & Publish Timing (`<label>` + `<input type="checkbox">`)**: Under `谁可以看` (`公开` / `好友可见` / `仅自己可见`) and timing (`立即发布` / `定时发布`), options are `<label>` elements wrapping `<input type="checkbox">` (with `data-checked`), **not** `role="radio"`. Match via anchored `text_bounds` on `tag: "label"` (`visibility_private_radio`, etc.).
- **AI Self-Declaration (`自主声明`)**: Trigger is a `<div>` reading **`请选择自主声明`** (`ai_disclosure_trigger`, not a `<button>` reading `添加声明`). Clicking opens a single-select modal **`请选择声明类型（单选）`** (`overlays.ai_disclosure_modal`) containing `<label class="semi-radio">内容由AI生成</label>` (`ai_disclosure_option_ai_generated`); you **must** click modal button **`确定`** (`ai_disclosure_confirm_btn`) to commit (`ai_disclosure_selected` updates to `内容由AI生成`).
- **Dual-Slot Cover Studio (`横封面4:3` & `竖封面3:4`)**:
  1. Main form exposes two slots: `横封面4:3` (`cover_horiz_4_3_slot`) and `竖封面3:4` (`cover_vert_3_4_slot`). Click the anchored preview `<img>` card inside the slot container — clicking the caption label `div` reading `横封面4:3` / `竖封面3:4` alone does not open the modal.
  2. Clicking either card opens the unified **`cover_studio_modal`** (`.dy-creator-content-modal`) with tabs `设置横封面` (`cover_modal_horiz_tab`), `设置竖封面` (`cover_modal_vert_tab`), `上传封面` (`cover_modal_upload_tab`), and the modal-scoped upload input **`cover_modal_file_input`** (do **not** use generic `input[type='file'][accept*='image']`, which hits an off-modal background input or the AI-cover reference uploader).
  3. Uploading an image whose aspect ratio needs cropping spawns a **nested crop sub-modal (`设置封面`, `overlays.cover_crop_submodal`)** whose confirm button is strictly **`保存`** (`cover_crop_save_btn`, not `完成`/`确定`). Native exact-ratio covers (`4:3` / `3:4`) load directly into the cover studio canvas without spawning the crop sub-modal, so treat `cover_crop_save_btn` as conditional.
  4. You may switch directly between `设置横封面` and `设置竖封面` inside the same modal and upload both covers before clicking main studio button **`完成`** (`cover_modal_finish_btn`); wait for `.dy-creator-content-modal` to close after TOS upload finishes (~1.5–3s).
  5. If the vertical 3:4 cover is still unset on first `完成`, an optional upsell dialog **`设置竖封面获更多流量`** (`overlays.cover_vert_upsell_modal`) may intercept with `暂不设置` (`cover_upsell_skip_btn`) / `设置竖封面` (`cover_upsell_set_vert_btn`).

## Draft Persistence & Verification (`暂存离开`)
- Merely stopping on `/creator-micro/content/publish` does **not** persist the draft.
- Clicking **`暂存离开`** (`save_draft_btn`) immediately persists the single-slot stash with **0 confirmation modals (`modalCount = 0`)** and redirects directly to `/creator-micro/content/upload?enter_from=publish` (legacy `leave_save_confirm` modal is no longer shown in live UI).
- Verify persistence via the top banner on `/creator-micro/content/upload` (`resume_stash_banner`: `你还有上次未发布的视频，是否继续编辑？`, with `resume_stash_edit_btn`: `继续编辑` and `放弃`), **not** inside `内容管理 → 作品`.
- Terminal **`发布`** (`publish_btn`) stays in `slots.optional` with `consequentialHint: true`; the caller/user decides whether to hold (`ready_handoff`), stash (`draft`), or publish (`submit`).
