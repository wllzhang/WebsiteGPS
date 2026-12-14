# Publish or Draft X Post (`x.com`)

## Available Exits (`modes`)
- **`draft`**: click `close_composer_btn` (`[data-testid="app-bar-close"]`) → `confirm_save_draft_btn` (`[data-testid="confirmationSheetConfirm"]`), then verify on `/compose/post/unsent/drafts`.
- **`ready_handoff`**: fill text and optional media inside `[role="dialog"]` and leave composer open for user review.
- **`submit`**: click `post_btn` (`[role="dialog"] [data-testid="tweetButton"]`; `consequentialHint: true`, caller-driven).

## Operational Caveats
- Always scope composer locators inside modal `[role="dialog"]` to avoid collisions with the inline timeline composer behind it.
- Media limit: up to 4 images OR 1 video (mutually exclusive).
- After pasting text ending in a `#hashtag`, X's typeahead backdrop `<div>` may briefly intercept pointer clicks on `close_composer_btn` (`[data-testid="app-bar-close"]`); dismiss the dropdown or invoke the button click cleanly before waiting for `[data-testid="confirmationSheetConfirm"]`.
