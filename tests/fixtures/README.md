# WebsiteGPS Test Fixtures Specification

This directory holds offline, zero-PII benchmark site map fixtures covering all 5 canonical architecture patterns required by Phase 0 and Phase 1 verification:

1. **`fanqienovel.com/{reader,writer}` + `letsign.com`**: Same-host path-prefix multi-app split (`/main/writer` vs `/`), parameterized `:book_id` routes, cross-site `$ref` handoff to single-app flat `letsign.com`, and `otp_required` checkpoint.
2. **`douyin.com/{www,creator}`**: Subdomain multi-app split, `anchored` locator primitives, in-page `modes` (`video` vs `image_text`), and rich content `constraints` (`max_chars`, `emoji_weight`, `max_tags`, `mutually_exclusive`).
3. **`weixin.qq.com/channels`**: Shadow DOM `root_hint: "shadow:wujie-app"` and `shared/shell.json` cross-page locator merging.
4. **`xiaohongshu.com/{www,creator}`**: `page_state` (`window.__INITIAL_STATE__`), `page_bridge` (`vue_pinia` + `closed_shadow_host` `<xhs-publish-btn>`), and `risk_control` (`max_retries: 1`).
5. **`google.com/flow`**: `page_fetch` → `slot_workflow` ordered fallback chain with `untrustedContentHint` / `consequentialHint` WebMCP annotations.

All fixtures MUST strictly pass all 4 Draft 2020-12 schemas in `schemas/` with zero unknown fields, zero secrets/PII, and zero hash-class errors.
