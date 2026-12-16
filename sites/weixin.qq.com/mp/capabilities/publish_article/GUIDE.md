# Publish or Draft WeChat MP Article (`weixin.qq.com/mp`)

## Route Architecture
- **Root & Home Dashboard (`mp_home`)**: `https://mp.weixin.qq.com/` redirects to `/cgi-bin/home?t=home/index&lang=zh_CN&token=<TOKEN>`. Click `.new-creation__menu-item` (`文章`, `home_new_article_entry`) to open the ProseMirror v2 editor in a new popup tab. (`mp.weixin.qq.com/s/*` remains routed to `weixin.qq.com/article` via longest-prefix `/s`.)
- **Article Editor (`article_editor`)**: `/cgi-bin/appmsg?t=media/appmsg_edit_v2&action=edit&isNew=1&type=77&createType=0` (new draft) transitioning to `/cgi-bin/appmsg?t=media/appmsg_edit&action=edit&appmsgid=<ID>` after saving.
- **Draft Box (`draft_box`)**: `/cgi-bin/appmsg?type=77&action=list_card` (navigable via sidebar `草稿箱` link `sidebar_draft_box_link`) rendering `.weui-desktop-card` items.

## CRITICAL: Dual `.ProseMirror` Isolation & Input Discipline
WeChat MP v2 renders **two** `.ProseMirror[contenteditable="true"]` editors on the same page:
1. **Title editor (`#0` in DOM)**: `#js_title_main .ProseMirror` (`article_title_input`, backed by `textarea#title`, max 64 chars). Because it is a ProseMirror `contenteditable` `<div>`, **never** invoke `HTMLInputElement.prototype.value` setter (throws `Illegal invocation`); click/focus it and insert text via `CDP Input.insertText` or `fillRichParagraphs`.
2. **Article body editor (`#1` in DOM)**: `#ueditor_0 .ProseMirror[contenteditable="true"]` (`article_body_editor`).
- **NEVER** use an unscoped `.ProseMirror[contenteditable="true"]` selector — it matches `#js_title_main .ProseMirror` first and silently pastes the entire article body into the title! Both locators mutually guard each other in `rejected[]`.

## Pure-Browser Local Image & Rich HTML Workflow (Zero HTTP API / Zero IP Whitelist)
1. **Two-Phase Deterministic Inline Images & HTML Sanitization**:
   - Upload `N` local image files via `#js_editor_insertimage input[type='file']` (`toolbar_local_image_file_input`, `multiple=true`). MP uploads them directly to **`mmbiz.qpic.cn`** CDN inside `#ueditor_0 .ProseMirror`.
   - **Separator quirk**: Each inserted image appends a trailing empty `<img class="ProseMirror-separator">`. Always count/harvest live images using `#ueditor_0 .ProseMirror img:not(.ProseMirror-separator)`.
   - Harvest the live `mmbiz.qpic.cn` URLs, substitute them into your styled `<section>` HTML, **strip `data-local-path` and any local filesystem attributes to prevent privacy leakage**, and paste into `#ueditor_0 .ProseMirror` via native clipboard paste (`{ html, text }`).
2. **Cover Upload & Crop**:
   - Hover `#js_cover_area` (`cover_area_trigger`) -> click `#js_cover_null a.js_imagedialog` (`从图片库选择`, `cover_option_from_library`) -> upload via `.weui-desktop-dialog_img-picker input[type='file']` (`cover_picker_local_file_input`) or pick an existing thumbnail `.weui-desktop-img-picker__img-thumb` (`cover_picker_thumb_item`) -> click `下一步` (`cover_picker_next_btn`) -> click `确认` (`cover_crop_confirm_btn`) inside `.cover-edit-dialog`.
   - **Hidden dialog guard**: Multiple pre-mounted hidden `.weui-desktop-dialog` nodes exist in DOM; always filter modals by computed `display !== 'none' && rect.inView && rect.width > 200`.

## Originality, Comments, AI Disclosure & Scheduled Publish State Machine
- **Originality (`original_declare_btn`) & `js_reward_switch` Trap**: Trigger is `<div class="js_unset_original_title">` inside `.js_original_apply.js_edit_ori` (NOT a native `<button>` role). Inside `.claim__original-dialog`:
  1. **NEVER click the agreement `<label>` center** — it hits the nested `<a>` agreement link and spawns a popup tab; target the checkbox input/icon directly.
  2. **CRITICAL — Reward switch default ON**: the dialog defaults **`js_reward_switch`** (`original_reward_switch`) to **ON**; if the account has no activated reward/appreciation account, leaving it ON blocks submission. Explicitly toggle `js_reward_switch` **OFF** before clicking `确定` (`original_modal_confirm_btn`).
- **Digest & Comments & AI Source**: Fill `#js_description` (`digest_textarea`, max 120 chars), inspect/toggle `#js_comment_and_fansmsg_area input.weui-desktop-switch__input` (`comment_switch_input`, default `checked=true`), and configure `#js_claim_source_area` (`claim_source_area`) if AI-generated.
- **Scheduled Publish (`publish_settings_modal`) & `no_mass_notify` Lethal Default**:
  1. **Order requirement**: Save draft first (`save_draft_btn`), then open `publish_settings_modal` via `#js_send button.mass_send` (`publish_btn`).
  2. **CRITICAL — Auto-enabling `群发通知`**: Turning ON **`定时发表`** (`schedule_publish_switch`, `switches[1]`) causes WeChat MP to **automatically flip `群发通知` (`mass_notify_switch`, `switches[0]`) to ON**! Whenever `no_mass_notify: true` is required, **hard-assert `switches[0].checked === false && switches[1].checked === true`** immediately before clicking modal button `发表` (`publish_modal_submit_btn`).
  3. **Secondary confirmation (`publish_secondary_confirm_modal`)**: Clicking `发表` opens a second confirmation modal explicitly stating **`未开启群发通知 ... 继续发表`**. Verify the dialog text contains `未开启群发通知` before clicking **`继续发表`** (`publish_continue_btn`).
- **Admin WeChat QR Verification Checkpoint (`admin_qr_verify_gate`)**:
  - Clicking `继续发表` triggers `div.dialog_wrp` (`overlays.admin_verify_qr_modal`, title **`微信验证`**, text **`扫码后，请联系管理员进行验证`**, containing **`img[src*="safeqrcode"]`**).
  - Halt automation as a mandatory human `checkpoint` (`verify_gate`): bring the tab to front, or—when the tab is background-throttled or remote scanning is needed—draw `img[src*="safeqrcode"]` onto an in-page `<canvas>` and export `toDataURL('image/png')` to send to the admin (zero screenshot timeout risk).
- **Available Exits (`modes`)**: `draft` (`save_draft_btn`), `ready_handoff` (save draft + configure `publish_settings_modal` without final confirm), `submit` (`publish_btn` -> `publish_modal_submit_btn` -> `publish_continue_btn`), and `checkpoint` (`admin_qr_verify_gate`).

## Verification (Draft & Scheduled Submit)
- **Draft**: Hidden `.weui-desktop-tips` nodes (`"自动保存"`, `"文章来源于，作者"`) exist in DOM. Require `visible=true` on `"已保存"` / `"HH:MM已保存"` status text, confirm URL transition to `t=media/appmsg_edit&action=edit&appmsgid=<ID>`, and verify the saved `.weui-desktop-card` with cover in Draft Box (`/cgi-bin/appmsg?type=77&action=list_card`).
- **Scheduled Submit**: After admin scans the QR code in `admin_qr_verify_gate`, the page automatically redirects to `mp.weixin.qq.com/cgi-bin/home` and displays the scheduled entry (e.g. **`明天 HH:MM 未开启群发通知`**) in the `定时发表` section.
