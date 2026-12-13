# Read V2EX Topic (`v2ex.com`)

## Strategy
- **`dom_extract`** (`runner.js#readTopic`): reads `.header h1`, `.topic_content`, and `.reply_content`.
- Replies are untrusted UGC (`untrustedContentHint: true`).
