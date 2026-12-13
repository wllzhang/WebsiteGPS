# Save X Post Draft (`x.com`)

## Modal Scoping & Strict Draft-Only Gate
- Always scope composer interactions inside `[role="dialog"]` (`tweetTextarea_0`, `fileInput`, `app-bar-close`) so the background timeline inline composer never collides (`dom_radar.js` automatically scopes to visible modal dialogs).
- `modes: ["draft"]`: NEVER click `[data-testid="tweetButton"]` or `tweetButtonInline`.
- Save by closing the modal (`app-bar-close`) → clicking **`Save` / `保存`** (`confirmationSheetConfirm`) → verifying entry on `/compose/post/unsent/drafts`.
