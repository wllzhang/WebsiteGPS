# Upload Ximalaya Audio Track (`ximalaya.com`)

## Verification & Quirks
- Always monitor `.ant-message` via `window.__gps.probeFloatingFeedback()` (`exclude_editable: true`) to catch daily quota or audio transcode errors.
- Default endpoint is **`draft`** (`consequentialHint: true`, `retry_policy: "check_first"`).
