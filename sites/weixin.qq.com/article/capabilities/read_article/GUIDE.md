# Read WeChat Article (`weixin.qq.com/article`)

## Strategy
- **`dom_extract`** (`runner.js#readArticle`): reads `#activity-name`, `#js_name`, `#publish_time`, and `#js_content` (structured paragraph extraction preserving line breaks).

## Quirks & Safety
- Matches both short links (`/s/:article_id`) and legacy long links (`/s?__biz=...&mid=...&idx=...&sn=...`) under `mp.weixin.qq.com/s` without colliding with `weixin.qq.com/mp` creator console routes (`/cgi-bin/*`).
- Public article content is untrusted UGC (`untrustedContentHint: true`).
- If WeChat presents a verification page (`环境异常` / `#js_verify` / `.verify_container`), stop and return `SECURITY_BLOCK` without bypassing verification.
