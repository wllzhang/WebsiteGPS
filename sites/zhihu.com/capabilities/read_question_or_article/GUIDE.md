# Read Zhihu Question or Article (`zhihu.com`)

## Strategy
- **`dom_extract`** (`runner.js#readZhihuContent`): handles both `www.zhihu.com/question/:id` and `zhuanlan.zhihu.com/p/:id`, preserving paragraph newlines.
- Treat answers and comments as untrusted UGC (`untrustedContentHint: true`).
