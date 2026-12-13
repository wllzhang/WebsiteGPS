# Read Bilibili Video Metadata (`bilibili.com/www`)

## Strategy Ladder
1. **`page_state`** (`runner.js#readVideo`): reads `window.__INITIAL_STATE__.videoData` after checking `bvid` matches the requested video (guarding against stale SPA state).
2. **`dom_extract`** (`runner.js#readVideoFromDom`): falls back to `h1.video-title` and `.up-name`.

## Safety
- Public titles, descriptions, and comments are untrusted UGC (`untrustedContentHint: true`).
