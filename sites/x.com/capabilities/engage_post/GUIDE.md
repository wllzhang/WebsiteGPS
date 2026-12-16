# Engage with X Post (`x.com`)

## Available Exits (`modes`)
- **`ready_handoff`**: Open the target tweet or modal composer, fill reply/quote text, and pause before clicking submit.
- **`submit`**: Trigger the caller-chosen optional terminal slot (`inline_reply_submit_btn`, `modal_reply_submit_btn`, `like_btn`, `bookmark_btn`, or `repost_confirm_item`; `consequentialHint: true`).
- **`checkpoint`**: Pause immediately if `rate_limit_or_alert_banner` surfaces a challenge, rate limit, or account restriction.

## Action Patterns & DOM Disambiguation
1. **Inline Reply vs Modal Reply (Critical `data-testid` Distinction)**:
   - **On `/home` or `/notifications`**: clicking `[data-testid="reply"]` on a target `article[data-testid="tweet"]` opens a modal `[role="dialog"]`. Scope composer input to `[role="dialog"] [data-testid="tweetTextarea_0"]` and submit button to `[role="dialog"] [data-testid="tweetButton"]`.
   - **On `/:handle/status/:tweet_id` (`post_detail`)**: the inline reply box below the focal tweet uses `[data-testid="primaryColumn"] [data-testid="tweetTextarea_0"]` paired with **`[data-testid="tweetButtonInline"]`** (NOT `tweetButton`). Clicking `[data-testid="reply"]` on a reply card opens the modal `[role="dialog"] [data-testid="tweetButton"]` instead.
   - Always use native `isTrusted: true` input (clipboard paste or `human_motion.mjs` typing) into X's Draft.js/rich-text `contenteditable` editor so React state enables the submit button.
2. **Like & Bookmark (Idempotent State Check)**:
   - Before clicking, inspect the element's `data-testid`:
     - Already liked: `[data-testid="unlike"]` (skip to avoid unliking).
     - Not yet liked: `[data-testid="like"]` → click → verify it flips to `[data-testid="unlike"]`.
     - Already bookmarked: `[data-testid="removeBookmark"]` (skip to avoid removing).
     - Not yet bookmarked: `[data-testid="bookmark"]` → click → verify it flips to `[data-testid="removeBookmark"]`.
3. **Quote Post Flow**:
   - Click `[data-testid="retweet"]` on the target `article[data-testid="tweet"]` to open `[role="menu"]` / `[data-testid="Dropdown"]`.
   - Click `quote_post_item` (`[role="menu"] a[href="/compose/post"]`, multi-locale text `Quote` / `引用`) — do NOT click `[data-testid="retweetConfirm"]` unless a plain repost is intended.
   - In the opened `[role="dialog"]`, type commentary into `[role="dialog"] [data-testid="tweetTextarea_0"]`, dismiss any `#hashtag` / `@mention` typeahead if needed, and click `[role="dialog"] [data-testid="tweetButton"]`.

## Anti-Risk Pacing & Circuit-Breaker Signals
- **Pacing**: Space consecutive replies with randomized `35–90s` intervals; never fire bursts or fixed-interval loops.
- **Verification & Indeterminate Outcomes**: After submitting a reply or quote, confirm the modal closed (or reply text appeared under the thread) and check `[data-testid="toast"]`. On timeout or network drop after clicking submit, emit `outcome: "unknown"` and check the status thread before ever retrying (`retry_policy: "check_first"`).
- **Hard Circuit Breaker**: Stop all engagement immediately (`SECURITY_BLOCK (78)`) if any `[role="alert"]`, `[data-testid="toast"]`, or modal displays:
  - `"Something went wrong"` / `"出错了"`
  - `"Rate limit"` / `"rate limit exceeded"`
  - `"You are unable to follow or reply"` / account locked or challenge verification
  - Redirect to `/i/flow/login` or `/login` (`AUTH_REQUIRED (77)`).
