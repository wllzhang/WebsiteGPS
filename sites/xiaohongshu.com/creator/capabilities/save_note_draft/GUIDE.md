# Save Xiaohongshu Note Draft (`xiaohongshu.com/creator`)

## Closed Shadow DOM Bridge (`page_bridge`)
- `<xhs-publish-btn>` encapsulates its action buttons inside a **closed `shadowRoot`**, defeating direct CSS queries.
- Primary strategy (`runner.js#triggerSaveDraftBridge`) invokes `_onSaveDraft()` on `<xhs-publish-btn>` (or Vue Pinia store action on `#app.__vue_app__`), falling back to ARIA `role:button[name="暂存离开"]`.

## Quirks & Risk Control
- Guard against the **100-item draft quota** (`XHS_DRAFT_QUOTA_FULL`) and wait for positive video upload completion signals (`重新上传` / `检测为高清视频` / valid `<video>`).
- Topics: click `话题` → type keyword → click matching `.tippy-content` suggestion so `<a class="tiptap-topic">` binds the platform topic ID (press `Space` only as fallback).
- Enforce `risk_control.max_retries: 1` with cooldown; never spam retries on risk walls.
