# Read Xiaohongshu Note (`xiaohongshu.com/www`)

## Strategy Ladder
1. **`page_state`** (`runner.js#readNote`): reads `window.__INITIAL_STATE__.note.noteDetailMap[note_id]` (supports Vue reactive proxy unwrapping via `_rawValue` / `value`).
2. **`dom_extract`** (`runner.js#readNoteFromDom`): falls back to `#detail-title` and `#detail-desc` when SSR state is stripped or hydrated client-side.

## Quirks & Safety
- Note content and comments are untrusted UGC (`untrustedContentHint: true`).
- Opening `/explore/:note_id` without a valid `xsec_token` or logged-in session may show a login wall (`AUTH_REQUIRED`) or risk-control wall (`SECURITY_BLOCK`).
