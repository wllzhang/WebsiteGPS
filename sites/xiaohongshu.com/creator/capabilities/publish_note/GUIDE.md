# Publish or Draft Xiaohongshu Note (`xiaohongshu.com/creator`)

## Two-Stage Lazy-Mounted State Machine
1. **Pre-upload entry (`/publish/publish`)**: Default landing tab is **`上传视频`** (`accept='.mp4,...'`, `multiple=false`), and **0/8** secondary editor locators are mounted yet (`probeCreatorBridge()` honestly returns `EMPTY_RESULT`).
2. **Mode tab switch (`tab_image_text`)**: DOM renders an **off-screen duplicate `div.creator-tab` ("上传图文") at `left: -9726px`** alongside the visible tab inside `.header-tabs` (`left > 0`, `x_ratio ∈ [0.01, 0.99]`). Always require viewport bounds (`rect.inView && rect.left > 0`) — never click an unconstrained `.creator-tab` match. Note that live DOM may also attach `aria-hidden="true"` to `.creator-tab`; use the `.header-tabs .creator-tab[data-hp-kind='creator-tab-上传图文']` fallback with explicit viewport-bounds verification when needed.
3. **Media upload mounts editor (`?from=tab_switch`)**: After switching to `上传图文`, `input.upload-input` switches to `accept=".jpg,.jpeg,.png,.webp"` (`multiple=true`). Uploading images mounts the secondary form (`note_title_input`, `note_body_editor`, `#topicBtn`, `.original-wrapper`, anchored `.d-select` controls, and `<xhs-publish-btn>`). Additional slides can be added via `add_more_img_input` (`.img-list .top input[type='file']`).

## Controls & Disambiguation Rules
- **Title & TipTap Body**: `note_title_input` enforces a 20-unit weighted Chinese/English counter. For topics, click `#topicBtn` (`topic_btn`), type the keyword, and click the matching `#creator-editor-topic-container .item` inside `.tippy-content` (`topic_tippy_item`) so `<a class="tiptap-topic">` binds the platform topic ID.
- **Anchored `.d-select` Controls**: Five separate dropdowns share bare `.d-select` (`添加内容类型声明`, `添加地点`, `选择群聊`, `添加小工具`, `公开可见`). Always anchor `content_type_select` on `"添加内容类型声明"` / `.declaration-control .d-select`, `location_select` on `"添加地点"` / `.address-card-wrapper .d-select`, and `visibility_select` on `"公开可见"` / `.permission-card-wrapper .d-select`.
- **Originality Switch**: Three `.d-switch` toggles exist (originality, allow-copy, schedule). Always scope strictly to `.original-wrapper .d-switch` (`original_switch`), then inside `.originalContainer` check `.d-checkbox-simulator` (`original_modal_checkbox`) and click `声明原创` (`original_confirm_btn`).

## Closed Shadow DOM (`<xhs-publish-btn>`) & Bridge Notes
- Live Xiaohongshu creator pages currently report **`has_pinia: false`** (`store_ids: []`), so `runner.js#probeCreatorBridge()` degrades cleanly to DOM-only `match_level: "stable"` (checking `<xhs-publish-btn>`, title/TipTap inputs, and bound `a.tiptap-topic` count).
- `<xhs-publish-btn>` encapsulates **`暂存离开`** (`save_draft_role_btn`) and **`发布`** (`publish_btn`, `consequentialHint: true`, in `slots.optional`) inside a **closed `shadowRoot`**. Light-DOM `dom_radar.js` cannot pierce closed shadow roots; invoke the caller-chosen exit via browser accessibility tree (`role:button[name="暂存离开"]` for `draft` mode, or `role:button[name="发布"]` only when caller explicitly requests `submit`).

## Draft Verification & Risk Control
- After clicking `暂存离开`, the SPA returns to the upload surface with an incremented **`草稿箱(<N>)`** badge (`.header-draft`). Click via its viewport rect (a wrapper/overlay may intercept raw text clicks) to open the draft drawer/modal (`.d-drawer.draft-drawer` / `.d-modal`) and verify the saved `.draft-title-text` card.
- Guard against the **100-item draft quota** (`XHS_DRAFT_QUOTA_FULL`) and keep `risk_control.max_retries: 1` with cooldown.
