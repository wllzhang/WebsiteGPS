# Publish or Draft WeChat MP Article (`weixin.qq.com/mp`)

## Available Exits (`modes`)
- **`draft`**: fill title/body, optional author, originality (`声明原创`), and AI source (`#js_claim_source_area`), then click `save_draft_btn` (`#js_submit button`).
- **`ready_handoff`**: save draft and open Publish Settings modal (`publish_settings_modal`) for caller/user review.
- **`submit`**: proceed via `publish_btn` (`发表` / `群发`; `consequentialHint: true`, caller-driven).

## Operational Caveats
- If you have verified Official Account API credentials + IP whitelist, official `draft/add` API can push base drafts while this browser map covers personal accounts and web-only switches (originality, AI disclosure, publish modal).
- Always inspect `.weui-desktop-tips` via `probeFloatingFeedback()` with `exclude_editable: true`.
