# Publish or Draft Fanqie Short Story (`fanqienovel.com/writer`)

## Available Exits (`modes`)
- **`draft`**: click `save_draft_btn` (`存草稿`) and verify via floating toast.
- **`ready_handoff`**: fill title, body paragraphs, and optional cover, then pause on the editor page.
- **`submit`**: click `submit_publish_btn` (`发布`) and handle the confirmation modal (`consequentialHint: true`, caller-driven).

## Operational Caveats
- **Never scan editor body text for error strings**: always use `window.__gps.probeFloatingFeedback()` (`exclude_editable: true`) so story prose mentioning words like "失败" or "限制" never triggers false-positive failure detection.
- **Rich-text paragraphs**: use `window.__gps.fillRichParagraphs()` or native line-by-line input so ProseMirror preserves `<p>` paragraph boundaries.
