# Inspect and Reply to Xiaohongshu Comments (`xiaohongshu.com/creator` → `www.xiaohongshu.com/notification`)

## Cross-Subdomain Routing Rule
- `creator.xiaohongshu.com/new/home` does **not** expose a full standalone comment-reply table; live comment inspection and replies happen on **`https://www.xiaohongshu.com/notification`** (tab **`评论和@`**, `.reds-tab-item.active.tab-item`), which shares the same browser login session.
- Use `cli.mjs match "https://www.xiaohongshu.com/notification" --selectors` to fetch the runtime locators defined in `xiaohongshu.com/www#/pages/notifications`.

## Recommended Read & Reply Workflow
1. **Scan `评论和@` Notification Cards**:
   - Wait for `.notification-page .tabs-content-container` and read `.tabs-content-container .container` rows.
   - Each notification row exposes a quick `.action-reply` button (`.action-text` = `回复`) and a right-side note cover thumbnail (`<img>` with `width >= 36 && height >= 36 && rect.left > 400`).
2. **Open `#noteContainer` Before Replying (Context & Dedup Check)**:
   - Prefer clicking the row's **right-side note cover thumbnail** rather than blind-replying from the notification list. This opens `#noteContainer` (`.note-detail-mask`) showing the full post text, image slides (`.swiper-slide img`, `.arrow-controller.right`), and full comment thread.
   - Expand collapsed author/user threads by clicking leaf nodes matching `/^展开\s*\d+\s*条回复$/` before deciding whether a comment still needs a reply.
3. **Scoped Targeted Reply Inside `#noteContainer`**:
   - Query `.comment-item, .comment-item-sub` matching `target_comment_snippet`, sort by `innerText.length` ascending (tightest match first), and call `scrollIntoView({ block: "center" })`.
   - Click that item's own `.reply.icon-container` / `.interactions .reply` button (NOT a nested sub-comment's reply button).
   - **Placeholder Guard**: Inspect `#content-textarea` (`p.content-input` / `[contenteditable="true"]`) `data-placeholder` / `placeholder` to verify it reads `"回复 <target_user>"` before pasting text.
   - Paste via native clipboard (`isTrusted: true`), click the last visible enabled `<button>` with trimmed text `"发送"`, wait ~2.5s, and verify the reply prefix appears in `#noteContainer.innerText`.
4. **Navigation & Pacing**:
   - Press `Escape` to close `#noteContainer` and return to `/notification`.
   - Space consecutive replies by ~7–11s. Do not paste external links into Xiaohongshu replies (platform risk-control).
