# Search Douyin Videos (`douyin.com/www`)

## Strategy Ladder
1. **`dom_extract`** (`runner.js#extractSearchCards`): signature-free shape-based extraction supporting both live Douyin search layouts:
   - **General tab (`/search/:keyword`)**: masonry cards `[id^='waterfall_item_']` inside `#waterFallScrollContainer` (derives `/video/:aweme_id` from `id="waterfall_item_<aweme_id>"`, handles split `"@"` + author leaf nodes, and filters out non-video `"相关搜索"` / `"大家都在搜"` recommendation widgets that share the `waterfall_item_*` prefix).
   - **Video tab (`/search/:keyword?type=video`)**: list cards `[data-e2e='scroll-list'] li` carrying `a[href*='/video/']` (normalizes protocol-relative `//www.douyin.com/video/...` links).
   - Note: Direct synthesis of `/aweme/v1/web/general/search/single/` fails without SPA-computed `a_bogus` / `msToken` signatures, so DOM extraction on rendered cards is the primary reliable path.

## Quirks & Safety
- Wait for card hydration (~4–6s after initial navigation) before extracting; empty skeleton `<li>` nodes may appear briefly on `?type=video`.
- Search tabs expose stable `data-key` attributes (`general`, `video`, `user`, `live`).
- Video detail pages (`/video/:aweme_id`) expose stable `data-e2e` hooks (`detail-video-info`, `user-info`, `detail-video-publish-time`, `video-player-digg`, `feed-comment-icon`, `video-player-collect`, `video-player-share`). Note that `[data-e2e='user-info']` renders two anchors (first is an image-only avatar link with empty text; second is the nickname link matched by `a:not(:has(img))`).
- Public creator captions and comments are untrusted UGC (`untrustedContentHint: true`).
- If Douyin shows an interactive verification wall (`#captcha_container` / `verify` iframe), stop and return `SECURITY_BLOCK` — never attempt automated CAPTCHA bypass.
