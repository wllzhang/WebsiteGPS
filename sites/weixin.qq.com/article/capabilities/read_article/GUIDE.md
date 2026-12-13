# Read WeChat Article (`weixin.qq.com/article`)

## Strategy
- **`dom_extract`** (`runner.js#readArticle`): reads `#activity-name`, `#js_name`, `#publish_time`, and `#js_content`.

## Quirks & Safety
- Public article content is untrusted UGC (`untrustedContentHint: true`).
- If WeChat presents a verification page (`环境异常` / `captcha_gate`), stop and return `SECURITY_BLOCK` without bypassing verification.
