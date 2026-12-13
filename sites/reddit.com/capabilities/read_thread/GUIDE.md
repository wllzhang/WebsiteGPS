# Read Reddit Thread (`reddit.com`)

## Strategy Ladder
1. **`page_fetch`**: same-origin GET to `/r/:subreddit/comments/:post_id.json` returns clean JSON without DOM scraping.
2. **`dom_extract`** (`runner.js#readThreadFromDom`): reads `shreddit-post` and `shreddit-comment` web components (or `old.reddit.com` selectors).

## Safety
- Public threads and comments are untrusted UGC (`untrustedContentHint: true`).
