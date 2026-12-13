# Save YouTube Studio Video Draft (`youtube.com/studio`)

## Strict Draft-Only Boundary
- `modes: ["draft"]`: NEVER click `#next-button`, `#done-button`, `Publish`, or `Public`.
- Wait for Studio auto-save (`Saved as draft` / `已保存为草稿` / `Checks` / `Upload complete`) before clicking `close_dialog_btn`, then reload `/channel/<id>/videos/upload` to confirm Draft persistence.

## Dependencies (`depends_on`)
- `altered_content_yes_radio` (`VIDEO_ALTERED_CONTENT_YES`) and `tags_input` (`#tags-container #text-input`) require expanding `show_more_toggle` (`ytcp-uploads-details #toggle-button`) first.
