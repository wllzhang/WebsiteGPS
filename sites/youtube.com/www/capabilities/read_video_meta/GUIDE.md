# Read YouTube Video Metadata (`youtube.com/www`)

## Strategy Ladder
1. **`page_state`** (`runner.js#readVideoMeta`): reads `window.ytInitialPlayerResponse.videoDetails`, validating `videoId` against `args.video_id` or `?v=` to prevent stale SPA state.
2. **`dom_extract`** (`runner.js#readVideoMetaFromDom`): falls back to `ytd-watch-metadata h1` and `ytd-channel-name a`.
