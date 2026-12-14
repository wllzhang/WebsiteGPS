# Publish or Draft WeChat MP Article (`weixin.qq.com/mp`)

## Route Architecture
- **Root & Home Dashboard (`mp_home`)**: `https://mp.weixin.qq.com/` redirects to `/cgi-bin/home?t=home/index&lang=zh_CN&token=<TOKEN>`. Click `.new-creation__menu-item` (`文章`, `home_new_article_entry`) to open the ProseMirror v2 editor in a new popup tab. (`mp.weixin.qq.com/s/*` remains routed to `weixin.qq.com/article` via longest-prefix `/s`.)
- **Article Editor (`article_editor`)**: `/cgi-bin/appmsg?t=media/appmsg_edit_v2&action=edit&isNew=1&type=77&createType=0` (new draft) transitioning to `/cgi-bin/appmsg?t=media/appmsg_edit&action=edit&appmsgid=<ID>` after saving.
- **Draft Box (`draft_box`)**: `/cgi-bin/appmsg?type=77&action=list_card` (navigable via sidebar `草稿箱` link `sidebar_draft_box_link`) rendering `.weui-desktop-card` items.

## CRITICAL: Dual `.ProseMirror` Isolation
WeChat MP v2 renders **two** `.ProseMirror[contenteditable="true"]` editors on the same page:
1. **Title editor (`#0` in DOM)**: `#js_title_main .ProseMirror` (`article_title_input`, backed by `textarea#title`, max 64 chars).
2. **Article body editor (`#1` in DOM)**: `#ueditor_0 .ProseMirror[contenteditable="true"]` (`article_body_editor`).
- **NEVER** use an unscoped `.ProseMirror[contenteditable="true"]` selector — it matches `#js_title_main .ProseMirror` first and silently pastes the entire article body into the title! Both locators mutually guard each other in `rejected[]`.

## Pure-Browser Local Image & Rich HTML Workflow (Zero HTTP API / Zero IP Whitelist)
1. **Two-Phase Deterministic Inline Images**:
   - Upload `N` local image files via `#js_editor_insertimage input[type='file']` (`toolbar_local_image_file_input`, `multiple=true`). MP uploads them directly to **`mmbiz.qpic.cn`** CDN inside `#ueditor_0 .ProseMirror`.
   - **Separator quirk**: Each inserted image appends a trailing empty `<img class="ProseMirror-separator">`. Always count/harvest live images using `#ueditor_0 .ProseMirror img:not(.ProseMirror-separator)`.
   - Harvest the live `mmbiz.qpic.cn` URLs, substitute them into your styled `<section>` HTML, and paste into `#ueditor_0 .ProseMirror` via native clipboard paste (`{ html, text }`).
2. **Cover Upload & Crop**:
   - Hover `#js_cover_area` (`cover_area_trigger`) -> click `.js_imagedialog` (`从图片库选择`, `cover_option_from_library`) -> set local cover on `.weui-desktop-dialog_img-picker input[type='file']` (`cover_picker_local_file_input`) -> click `下一步` (`cover_picker_next_btn`) -> click `确认` (`cover_crop_confirm_btn`) inside `.cover-edit-dialog`.
   - **Hidden dialog guard**: Multiple pre-mounted hidden `.weui-desktop-dialog` nodes exist in DOM; always filter modals by computed `display !== 'none' && rect.inView && rect.width > 200`.

## Originality, Comments, AI Disclosure & Exits
- **Originality (`original_declare_btn`)**: Trigger is `<div class="js_unset_original_title">` inside `.js_original_apply.js_edit_ori` (NOT a native `<button>` role). Inside the opened `.claim__original-dialog` modal, **NEVER click the agreement `<label>` center** — it hits the nested `<a>` agreement link and spawns a popup tab! Target the checkbox input/icon directly (or check `input.checked`) before clicking `确定` (`original_modal_confirm_btn`).
- **Digest & Comments & AI Source**: Fill `#js_description` (`digest_textarea`, max 120 chars), inspect/toggle `#js_comment_and_fansmsg_area input.weui-desktop-switch__input` (`comment_switch_input`, default `checked=true`), and configure `#js_claim_source_area` (`claim_source_area`) if AI-generated.
- **Available Exits (`modes`)**:
  - `draft`: click `#js_submit button` (`保存为草稿`, `save_draft_btn`).
  - `ready_handoff`: save draft and open `publish_settings_modal` for caller/user review.
  - `submit`: `#js_send button.mass_send` (`发表` / `群发`, `publish_btn`, `consequentialHint: true`, in `slots.optional`, caller-driven).

## Save Draft Verification
- Hidden `.weui-desktop-tips` nodes (`"自动保存"`, `"文章来源于，作者"`) exist in DOM. Require `visible=true` on `"已保存"` / `"HH:MM已保存"` status text, confirm URL transition to `t=media/appmsg_edit&action=edit&appmsgid=<ID>`, and verify the saved `.weui-desktop-card` with cover in Draft Box (`/cgi-bin/appmsg?type=77&action=list_card`).
