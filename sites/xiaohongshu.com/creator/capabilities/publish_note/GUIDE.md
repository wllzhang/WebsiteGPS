# Publish or Draft Xiaohongshu Note (`xiaohongshu.com/creator`)

## Two-Stage Lazy-Mounted State Machine
1. **Pre-upload entry (`/publish/publish`)**: Default landing tab is **`上传视频`** (`accept='.mp4,...'`, `multiple=false`), and **0/8** secondary editor locators are mounted yet (`probeCreatorBridge()` honestly returns `EMPTY_RESULT`).
2. **Mode tab switch (`tab_image_text`)**: DOM renders an **off-screen duplicate `div.creator-tab` ("上传图文") at `left: -9726px`** alongside the visible tab inside `.header-tabs` (`left > 0`, `x_ratio ∈ [0.01, 0.99]`). Always require viewport bounds (`rect.inView && rect.left > 0`) — never click an unconstrained `.creator-tab` match. Note that live DOM may also attach `aria-hidden="true"` to `.creator-tab`; use the `.header-tabs .creator-tab[data-hp-kind='creator-tab-上传图文']` fallback with explicit viewport-bounds verification when needed.
3. **Media upload mounts editor (`?from=tab_switch`)**: After switching to `上传图文`, `input.upload-input` switches to `accept=".jpg,.jpeg,.png,.webp"` (`multiple=true`). Uploading images mounts the secondary form (`note_title_input`, `note_body_editor`, `#topicBtn`, `.original-wrapper`, anchored `.d-select` controls, and `<xhs-publish-btn>`). Additional slides can be added via `add_more_img_input` (`.img-list .top input[type='file']`).

## Controls & Disambiguation Rules
- **Title, TipTap Body & Zero-Traffic `#新建话题` Guard**:
  - `note_title_input` enforces a 20-unit weighted Chinese/English counter.
  - For topics, click `#topicBtn` (`topic_btn`), type the keyword, and select from `#creator-editor-topic-container .item` inside `.tippy-content` (`topic_tippy_item`) so `<a class="tiptap-topic">` binds the platform topic ID.
  - **CRITICAL — Avoid `#xxx新建话题`**: For short queries (e.g. `#AI`), the first dropdown item is frequently a zero-traffic self-created `#AI新建话题`. **Always exclude items matching `/新建话题/`** and prefer official blue-badge topics showing real traffic metrics (`/浏览|讨论/`, e.g. `#AI工具`, `#人工智能`).
- **Anchored `.d-select` Controls & AI Disclosure (`笔记含AI合成内容`)**:
  - Five separate dropdowns share bare `.d-select` (`添加内容类型声明`, `添加地点`, `选择群聊`, `添加小工具`, `公开可见`). Always anchor `content_type_select` on `"添加内容类型声明"` / `.declaration-control .d-select`, `location_select` on `"添加地点"` / `.address-card-wrapper .d-select`, and `visibility_select` on `"公开可见"` / `.permission-card-wrapper .d-select`.
  - Clicking `content_type_select` opens `.d-options` (`overlays.content_type_dropdown`) with 4 choices: `虚构演绎，仅供娱乐`, **`笔记含AI合成内容`** (`content_type_option_ai`), `内容包含营销广告`, and `内容来源声明`.
- **Originality Switch & Schedule Switch**:
  - Three `.d-switch` toggles exist (originality, allow-copy, schedule). Always scope originality strictly to `.original-wrapper .d-switch` (`original_switch`), then inside `.originalContainer` check `.d-checkbox-simulator` (`original_modal_checkbox`) and click `声明原创` (`original_confirm_btn`).
  - Scope scheduled publish strictly to `.post-time-switch-container .d-switch` (`schedule_switch`) + `schedule_time_input` (`.post-time-wrapper input[type='text'].d-text` / `.post-time-wrapper input[type='text']`, whose live `placeholder` is empty `""`).

## Closed Shadow DOM (`<xhs-publish-btn>`) & Scheduled Submit Disambiguation
- Live Xiaohongshu creator pages currently report **`has_pinia: false`** (`store_ids: []`), so `runner.js#probeCreatorBridge()` degrades cleanly to DOM-only `match_level: "stable"` (checking `<xhs-publish-btn>`, title/TipTap inputs, and bound `a.tiptap-topic` count).
- `<xhs-publish-btn>` encapsulates **`暂存离开`** (`save_draft_role_btn`) and the red submit button (**`发布`** `publish_btn`, or **`定时发布`** `schedule_publish_btn` once scheduling is ON — both `consequentialHint: true`, in `slots.optional`) inside a **closed `shadowRoot`**. Light-DOM `dom_radar.js` cannot pierce closed shadow roots; invoke the caller-chosen exit strictly via browser accessibility role:
  - `draft`: `role:button[name="暂存离开"]`
  - `submit` (immediate): `role:button[name="发布"]`
  - `submit` (scheduled): **`role:button[name="定时发布"]`** (`schedule_publish_btn`, sibling of `role:button[name="暂存离开"]`). **CRITICAL**: NEVER click generic `text="定时发布"` — the in-form switch text inside `.post-time-switch-container` / `.custom-switch-text-content` shares the exact same string and will accidentally toggle scheduling **OFF**!

## Draft & Submit Verification, Risk Control
- **Draft**: After clicking `暂存离开`, the SPA returns to the upload surface with an incremented **`草稿箱(<N>)`** badge (`.header-draft`). Click via its viewport rect (a wrapper/overlay may intercept raw text clicks) to open the draft drawer/modal (`.d-drawer.draft-drawer` / `.d-modal`) and verify the saved `.draft-title-text` card.
- **Submit (immediate or scheduled)**: Confirm URL redirects to `https://creator.xiaohongshu.com/publish/success?...` displaying **`发布成功`**.
- Guard against the **100-item draft quota** (`XHS_DRAFT_QUOTA_FULL`) and keep `risk_control.max_retries: 1` with cooldown.
