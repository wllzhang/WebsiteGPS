# Publish or Draft YouTube Studio Video (`youtube.com/studio`)

## Available Exits (`modes`)
- **`draft`**: wait for `Saved as draft` / `已保存为草稿` and click `close_dialog_btn` (`ytcp-uploads-dialog #close-button`).
- **`ready_handoff`**: keep `ytcp-uploads-dialog` open on the Details/Checks step for user review.
- **`submit`**: advance via `next_step_btn` (`#next-button`) and finish via `publish_btn` (`#done-button`; `consequentialHint: true`, caller-driven).

## Operational Caveats
- Title max 100 chars; always clear YouTube Studio's auto-filled filename before typing.
- Tags (`#tags-container #text-input`, max 10) and `VIDEO_ALTERED_CONTENT_YES` require expanding `show_more_toggle` first.
