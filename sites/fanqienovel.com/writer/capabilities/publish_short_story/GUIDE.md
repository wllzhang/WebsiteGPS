# Publish Short Story (`fanqienovel.com/writer`)

## Spine & Optional Slots
- **Required**: `story_title_input` (`window.__gps.setControlledValue`) → `story_body_editor` (`window.__gps.fillRichParagraphs` into ProseMirror `<p>` blocks).
- **Optional**: `cover_file_input`, category picker, trial reading ratio (15–85, default `75`).

## Endpoints (`modes`)
- **`draft`** *(safe default)*: click `save_draft_btn` and verify floating feedback.
- **`ready_handoff`**: fill all fields and stop before final submit confirmation for human review.
- **`submit`**: click `submit_publish_btn` → confirm Arco modal → verify redirect off `/publish-short/` (e.g. to `/short-manage`) or explicit publish-success receipt.

## Quirks & Verification
- **Never scan editor body text for error strings**: always use `window.__gps.probeFloatingFeedback()` (`exclude_editable: true`) so story prose mentioning words like "失败" or "限制" never triggers false-positive failure detection.
- **Daily Rate-Limit Guard**: if an Arco/Byte toast reports daily/frequency limit, return `SECURITY_BLOCK` / `rate_limited` and do not auto-retry (`retry_policy: "check_first"`).
