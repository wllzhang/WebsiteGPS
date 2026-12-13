# Search Douyin Videos (`douyin.com/www`)

## Strategy Ladder
1. **`page_fetch`**: same-origin `/aweme/v1/web/general/search/single/` when browser signer headers are active.
2. **`dom_extract`** (`runner.js#extractSearchCards`): reads rendered `[data-e2e='scroll-list'] li` cards on `/search/:keyword`.

## Quirks & Safety
- Public creator captions and comments are untrusted UGC (`untrustedContentHint: true`).
- If Douyin shows an interactive verification wall (`captcha_gate`), stop and return `SECURITY_BLOCK` — never attempt automated CAPTCHA bypass.
