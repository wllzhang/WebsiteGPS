# Compose or Send QQ Mail Message (`qq.com/mail`)

Top-level Hash-SPA mail workspace (`https://wx.mail.qq.com/home/index`, `0` iframes, `0` shadow roots, native `contenteditable` body editor). Verified live in Wave 4A Draft-Only mode with 32 sanitized `dom_radar.js` fingerprints.

## Available Exits (`modes`)

- **`draft`**: Verify sender identity, open `#/compose`, commit recipient chips, fill subject/body, upload optional standard or large cloud-transit attachments, confirm auto-save (`.mail-compose-save-tips` showing `上次保存 HH:MM` + `?mailid=` hash parameter), optionally click `compose_save_and_close_btn` (`.close-btn` — tooltip `保存并关闭`), and verify the saved row in `#/list/4` (`drafts_list`).
- **`ready_handoff`**: Keep `#/compose` open with all fields and verified `.attach-card-success` cards ready for user inspection before sending.
- **`submit`**: Click optional `send_btn` (`.mail-compose-header .xmail-ui-btn.ui-btn-them-blue-lighten`, label `发送`; `consequentialHint: true`, caller-driven; emit `outcome: "unknown"` on indeterminate post-dispatch errors and never blindly retry without checking Drafts/Sent).

## Empirically Verified State Machines & Caveats

1. **Auto-Save Draft Persistence & Icon-Only Save-and-Close (`DRIFT-01`)**
   - The `wx.mail.qq.com` SPA compose toolbar has **no** standalone `存草稿` or `保存草稿` text button.
   - Drafts auto-save in the background, displaying `上次保存 HH:MM` in `compose_save_tips_status` (`.mail-compose-save-tips`) and appending `?mailid=<id>` to the `#/compose` hash route.
   - Explicit flush-and-exit is exposed by the top-right icon-only button `compose_save_and_close_btn` (`.mail-compose-header .xmail-ui-btn.close-btn`, hover tooltip `保存并关闭`).

2. **Wide vs. Narrow Viewport `超大附件` Toolbar Collapse (`DRIFT-04`)**
   - `compose_large_attach_btn` (`超大附件`) and `compose_send_settings_btn` (`发信设置`) remain directly visible in the top toolbar down to `820px` viewport width.
   - At `<= 720px` viewport width, both collapse into `compose_toolbar_more_btn_narrow` (`更多`).
   - On narrow viewports: click `更多` -> hover/click `compose_more_popup_large_attach_item` (`超大附件`) inside `.xmail-ui-popup` -> click `compose_large_attach_local_upload_item` (`本地上传`) while awaiting the native file chooser (`waitForFileChooser`).

3. **Normal vs. Large Cloud-Transit Attachments & Split Filename DOM (`DRIFT-02`, `DRIFT-03`)**
   - **Normal attachment**: Top toolbar exposes split button `compose_normal_attach_btn` (`.xmail-ui-split-btn .ui-split-btn-left`, label `附件`), while `compose_normal_attach_input` (`input.attach-file-input[type="file"]`) is persistently mounted inside `.mail-compose-attaches-wrap` and accepts direct `setInputFiles` without opening a chooser.
   - **Large cloud-transit attachment**: Click `超大附件` (directly at `>= 820px` or via `更多` at `<= 720px`) -> select `本地上传` inside `.xmail-ui-popup` -> supply files via native file chooser (`waitForFileChooser`). Popup also lists `拖拽上传`, `从「文件云盘」中选择`, and quota usage (`文件云盘：<size> / <size>`).
   - **Completion verification**: Both attachment types render `.mail-compose-attach-card.attach-card-success` containing `.attach-file-info`. Because filename stem (`.attach-name`) and extension (`.attach-suffix`) are sibling `<div>` elements, naive `innerText` inserts whitespace between stem and extension — strip whitespace before matching filenames. Large cloud-transit cards distinguish themselves in `.attach-size` with retention days `(<size>, <days>天)` (e.g., `30天`) versus standard `(<size>)`.

4. **Recipient Editor Focus & Chip Commit Semantics (`DRIFT-05`)**
   - `compose_to_input` (`.receiver-editor input.cmp-account-input`) mounts **only** after `compose_to_container` (`.receiver-editor`) receives focus (`.cmp-accounts-focus`).
   - Click `.receiver-editor`, then execute controlled `fill(email)` + `Escape` (dismiss autocomplete popover) + `Enter` to reliably commit a `.xmail-cmp-accounts-editor-account-btn` chip (`compose_to_chip`). Avoid raw single-character synthetic keystroke dispatch, which can lose focus if `.receiver-editor` blurs.
   - Expand CC/BCC editors on demand via `compose_cc_toggle_btn` (`抄送`) and `compose_bcc_toggle_btn` (`密送`).

5. **Sender Identity Cross-Check & Top-Level Body Editor**
   - Before editing or uploading, verify active mailbox identity against `shell_user_email_anchor` (`.xmail-cmp-profile-btn .profile-user-info span.user-email`) and footer `compose_sender_selector` (`.mail-compose-footer .xmail-cmp-sender-selector`).
   - `compose_body_editor` (`div.xmail-cmp-editor-content.mail-content-editor-inner[contenteditable="true"]`) is a top-level contenteditable `<div>` (no iframe, no Shadow DOM, no ProseMirror/Quill wrapper).
   - Query parameter `?sid=...` on `https://wx.mail.qq.com/home/index` is volatile session state and is stripped/ignored during route matching. Unauthenticated redirects to `mail.qq.com`, `ssl.ptlogin2.qq.com`, `xui.ptlogin2.qq.com`, or same-host `/cgi-bin/loginpage`, `/cgi-bin/login`, `/ptlogin` deterministically return `AUTH_REQUIRED` (`77`).

6. **Drafts Folder Verification & Cleanup (`DRIFT-06`)**
   - Left sidebar exposes language-agnostic `data-sidebar-dir-id="4"` (`sidebar_drafts_nav`), routing directly to `https://wx.mail.qq.com/home/index#/list/4` (`drafts_list`).
   - Confirm the saved draft row (`drafts_list_row`, `.mail-list-page-item`) and its attachment indicator inside `#/list/4`.
   - To clean up a verification draft: select `drafts_list_row_checkbox` (`.xmail-ui-checkbox`) and click `drafts_toolbar_delete_btn` (`删除草稿`).
