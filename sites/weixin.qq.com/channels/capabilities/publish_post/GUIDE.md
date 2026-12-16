# Publish or Draft WeChat Channels Post (`weixin.qq.com/channels`)

## Same-Host Login Gate (`AUTH_REQUIRED`) & Handoff Loop
- When the Channels session expires, `/platform/post/create` redirects on the **same host** to `https://channels.weixin.qq.com/login.html` (`site.json` declares `auth_redirect_paths: ["/login.html"]`, causing `websitegps match` to return `AUTH_REQUIRED` / exit `77`).
- On `/login.html`, `<wujie-app>` is **not** mounted; the top-level document renders `.top-area.sticky` and `.login-view` / `.login-qrcode-wrap.dark` ("登录视频号助手" QR panel).
- **Verified interactive recovery loop**: detect `/login.html` (`AUTH_REQUIRED`, exit `77`) → bring tab to front → hand off (`handOff`) to user for WeChat QR scan → after user confirms login and page returns to `/platform/post/create`, take over (`takeOverTaskSpace`) and resume form assembly rather than querying `wujie-app` locators while logged out.

## Wujie Shadow DOM Architecture (`shadow:wujie-app`)
- Channels mounts its micro-frontend inside **`<wujie-app>` open `shadowRoot`**, while its JS runtime executes inside a hidden `0×0` same-origin `<iframe name="content" src="/empty.html">`.
- Always traverse via `root_hint: "shadow:wujie-app"` through `dom_radar.js` (never flat `document.querySelector`). `dom_radar.js#getViewportRect` skips clipping against the `0×0` Wujie sandbox iframe when the node is connected inside a top-document `shadowRoot`, so `inView` reflects real top-viewport geometry.
- Verified in live runs: all cover dialogs (`编辑个人主页卡片`, `编辑分享卡片`, `裁剪封面图`) and the `原创权益` modal mount strictly inside `shadow:wujie-app` (no top-level document portals).

## Video Upload & Readiness State Machine
1. Click `.ant-upload.ant-upload-drag` (`video_upload_dropzone`) paired with native `waitForFileChooser` (or attach to `video_file_input`). For image carousels (`finderNewLifeCreate`), click `.ant-upload-drag-container`.
2. **Wait for upload readiness before editing covers or saving**:
   - During cover generation (`生成中`) and upload masking (0%→100%), `save_draft_btn` and `publish_btn` carry transient class `weui-desktop-btn_disabled`.
   - Gate cover editing and save on `save_draft_btn` dropping `.weui-desktop-btn_disabled` **and** zero visible `[class*='mask-layer']`.

## Caption, `#Topics`, & Scoped Short Title
- **Caption & `#Topics`**: focus `div.input-editor` (`caption_editor`). Typing `#<tag>` followed by native `Space` immediately converts the tag into `<span class="hl topic" data-type="topic">` without requiring a dropdown click.
- **Short Title (`DRIFT-01`) & Symbol Whitelist**:
  - Use `.post-short-title-wrap input, input[placeholder*='短标题']` (`<= 16` chars video, `<= 22` chars image-carousel). Never use loose `input[placeholder*='标题']`, which collides with the hidden collection-creation dialog input (`.create-dialog-wrap .create-collection-input input`, placeholder `"有趣的合集标题更容易吸引粉丝"`).
  - **Strict punctuation whitelist**: forbids `!` / `！` and other unwhitelisted symbols (only allows `《》`, quotes `""`/`“”`, `:`, `+`, `?`, `%`, `℃`, and space). Violating this triggers inline validation and **disables the orange `发表` (`publish_btn`) button**.

## Dual-Slot Cover Studio (`3:4` Homepage + `4:3` Share Card)
- **Clickable target**: `.edit-btn` inside both cover cards has CSS `pointer-events: none`. Always click `.vertical-cover-wrap .vertical-img-wrap` (`3:4` vertical homepage card) and `.horizon-cover-wrap .horizon-img-wrap` (`4:3` horizontal share card) directly.
- **Intermediate popover on 2nd slot**: clicking `.horizon-img-wrap` may open the `"使用此素材作为封面？"` popover (`.img-recommend-wrap`). Click `.btn-directly-edit` (`直接编辑`) to proceed into `"编辑分享卡片"`.
- **Upload & exact-ratio fast path**: inside `.edit-cover-dialog`, click `.single-cover-uploader-wrap .wrap` (`上传封面`) with `waitForFileChooser`. Uploading exact `1080×1440` (`3:4`) or `1440×1080` (`4:3`) skips the pre-mounted nested crop sub-modal (`.finder-common-dialog > h3="裁剪封面图"`, `.cover-croppie.normal`, `display:none` unless aspect ratio mismatches).
- **Short-viewport modal scroll**: `.edit-cover-dialog .weui-desktop-dialog__wrp` (`overflow-y: auto`, `scrollHeight ~838px`) overflows shorter viewports (`~649px`), pushing `.cover-set-footer` `"确认"` off-screen. Call `scrollIntoView({ block: 'center' })` on `cover_dialog_confirm_btn` inside `.weui-desktop-dialog__wrp` before clicking (scrolling the outer main window misses the inner dialog scroll container).

## Location, Two-Step Originality Modal, AI Video Annotation & Scheduling
- **Location Privacy Default**: Channels **automatically fills the host machine's current city by default**. Always click `.post-position-wrap` (`location_trigger`) and explicitly select `.location-item-info` matching **`"不显示位置"`** (`location_no_location_option`) unless a city is intentionally requested.
- **Originality (`DRIFT-03` 2-step state machine — Account-Gated Optional)**:
  - **Account permission tiering**: `.declare-original-checkbox` (`original_checkbox`) is **only rendered on accounts that have unlocked originality privileges**; newer or non-eligible accounts omit this control from the DOM completely. Drivers MUST check presence/visibility first — if present, complete the 2-step modal below; if absent, explicitly record `original_not_unlocked` and continue without failing the publish run.
  1. Click `original_checkbox` (`.declare-original-checkbox input[type="checkbox"]`) — this does **not** directly finalize originality; it opens `original_declaration_modal` (`"原创权益"`, `.declare-original-dialog .weui-desktop-dialog__wrp`).
  2. The modal's `"声明原创"` confirm button (`original_modal_confirm_btn`) starts disabled (`weui-desktop-btn_disabled`).
  3. Check `original_modal_agree_checkbox` (`.declare-original-dialog .original-proto-wrapper input[type="checkbox"]`) to enable `"声明原创"`.
  4. Click `original_modal_confirm_btn` (`声明原创`) to close the modal and persist `original_checkbox.checked === true`.
- **Video Annotation / AI Disclosure (`视频标注`)**:
  - Control sits directly below `声明原创` (`.declare-original-checkbox`): click `.mark-tag-select` (`video_annotation_trigger`; current label renders in `.select-display`) to open `.mark-tag-options` (7 options: `无需标注`, `含AI生成内容`, `内容为虚构剧情，仅供娱乐`, `个人观点，仅供参考`, `内容包含营销广告`, `内容为自行拍摄`, `内容为转载`).
  - Target the leaf `.mark-tag-option` with exact `.option-main` text `"含AI生成内容"` (`video_annotation_ai_option`). Never use loose `[class*='option']` or click parent `.mark-tag-options` (its geometric center mis-clicks `"内容包含营销广告"`).
- **Scheduled Publish (`定时发表`) & Draft Mutual Exclusion**:
  - Select `schedule_radio_timed` (`定时` / `定时发表`) and fill `schedule_time_input` (`YYYY-MM-DD HH:MM`).
  - **CRITICAL**: Enabling scheduled publish **automatically grays out/disables `save_draft_btn` (`保存草稿`)**. Do **not** click `save_draft_btn` in scheduled mode; either hold on page (`ready_handoff`) or click `publish_btn` (`发表`, `submit`).
- **Hidden `.weui-desktop-dialog` DOM Trap**:
  - Channels pre-renders dozens of hidden `.weui-desktop-dialog` nodes (error, QR, commerce templates) inside `shadow:wujie-app`. Never detect active modals with bare `querySelectorAll('.weui-desktop-dialog')`; always walk the ancestor chain asserting computed `display !== 'none' && visibility !== 'hidden' && parseFloat(opacity) > 0` **and** `getBoundingClientRect().width > 0`.

## Save Draft, Publish Neutrality, & Verification (`DRIFT-04`)
- **GPS Neutrality**: both `save_draft_btn` (`保存草稿`) and `publish_btn` (`发表`) live in `slots.optional`; there is no hardcoded `default_mode`. The caller/user chooses whether to hold on page (`ready_handoff`), save draft (`draft`, immediate mode only), or publish (`submit`).
- **Draft Verification**: clicking the enabled `保存草稿` `<button>` keeps the page on `/platform/post/create` without auto-redirecting, and `.weui-desktop-toast` does not reliably persist. Navigate to `/platform/post/draftListManager` (`draft_list`) and verify `.post-draft-item` (`draft_rows`) inside `.draft-list-wrapper > .post-list-body` (with updated `草稿箱 (N)` count and persisted cover thumbnail).
- **Submit Verification (immediate or scheduled)**: after clicking the enabled orange `发表` (`publish_btn`), confirm URL redirects to `https://channels.weixin.qq.com/platform/post/list`.
