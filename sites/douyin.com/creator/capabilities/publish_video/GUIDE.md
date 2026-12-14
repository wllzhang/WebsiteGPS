# Save Douyin Video / Image-Carousel Draft (`douyin.com/creator`)

## Constraints
- **Title length**: `<= 30` weighted characters in video mode (`<= 20` in native image-text mode `?default-tab=3`); each emoji counts as `2`.
- **Hashtags**: maximum `5` `#话题` tags; prefer picking live dropdown suggestions so topic tokens bind cleanly.
- **Image carousel**: up to `18` static images; `.gif` is rejected.

## Quirks & Draft Persistence
- Merely stopping on `/creator-micro/content/publish` does **not** persist the draft. You MUST click **`暂存离开`** (`save_draft_btn`) and confirm the leave modal (`leave_save_confirm`).
- Persisted drafts appear as a top banner on `/creator-micro/content/upload` (`你还有上次未发布的视频，是否继续编辑？ → 继续编辑`), **not** inside `内容管理 → 作品`.
- Visibility radios use hidden inputs inside custom wrappers; `dom_radar.js` automatically promotes hidden radios to `<label>` roles and `visibility_private_radio` anchors on `谁可以看`.
