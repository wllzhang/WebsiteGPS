# Read Xiaohongshu Note (`xiaohongshu.com/www`)

## Strategy Ladder
1. **`page_state`** (`runner.js#readNote`): reads `window.__INITIAL_STATE__.note.noteDetailMap[note_id]` (supports Vue reactive proxy unwrapping via `_rawValue` / `value`).
2. **`dom_extract`** (`runner.js#readNoteFromDom`): falls back to `#noteContainer #detail-title`, `#noteContainer #detail-desc`, `#noteContainer .author-wrapper .username`, and `#noteContainer a#hash-tag` when SSR state is stripped or hydrated client-side.

## Quirks & Safety
- **`xsec_token` navigation trap (live-verified)**: On `/search_result`, each `section.note-item` renders a bare `<a href="/explore/:note_id">` without `xsec_token` first, followed by `a.cover[href*="xsec_token"]` / `a.title[href*="xsec_token"]` pointing to `/search_result/:note_id?xsec_token=...`. Opening `/explore/:note_id` without `xsec_token` redirects to `/404?error_code=300031`. Always follow `note_card_link` (`a.cover[href*="xsec_token"]`) — replacing the `/search_result/` prefix with `/explore/` while preserving `xsec_token` loads full SSR `__INITIAL_STATE__` + `#noteContainer`.
- **Background feed collision**: On `/explore/:note_id`, `#exploreFeeds` remains mounted behind the detail container, so bare `.author-wrapper a` matches dozens of background feed cards. Always scope detail selectors under `#noteContainer`.
- Note content and comments are untrusted UGC (`untrustedContentHint: true`).
- If a login modal (`.login-modal`) or risk-control wall appears, stop and report `AUTH_REQUIRED` or `SECURITY_BLOCK` without bypassing verification.
