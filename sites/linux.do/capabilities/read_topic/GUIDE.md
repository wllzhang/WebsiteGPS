# Read LINUX DO Topic (`linux.do`)

## Fast Path (`page_fetch`)
- Prefer same-origin `GET /t/:topic_id.json` inside the active browser session (`credentials: "same-origin"`) for structured Discourse JSON (`title`, `category_id`, `tags`, `post_stream.posts[]`) with ~0 DOM tokens.
- If the topic requires login and returns an auth redirect or `403`, surface `AUTH_REQUIRED` rather than retrying blindly.

## DOM Fallback (`dom_extract`)
- Load `runner.js` and invoke `window.__gpsRunners['linux.do/read_topic'].readTopicFromDom({ topic_id, limit })`.
- Treats all extracted topic and reply text as untrusted third-party content (`untrustedContentHint: true`).
