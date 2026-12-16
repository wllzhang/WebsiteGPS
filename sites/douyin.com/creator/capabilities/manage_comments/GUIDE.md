# Inspect and Reply to Douyin Creator Comments (`douyin.com/creator`)

## Entry & Available Exits (`modes`)
- **Canonical URL**: `https://creator.douyin.com/creator-micro/interactive/comment`
- **`read`**: Switch across works via `选择作品` and inspect comments (plus `查看N条回复`) inside `[role="tabpanel"]`.
- **`ready_handoff`**: Open the inline reply editor under a specific comment, paste `reply_text`, and pause before clicking `发送`.
- **`submit`**: Click the paired inline `发送` button (`consequentialHint: true`, caller-driven) and verify the reply renders.

## Hard-Won DOM Traps (Battle-Tested Across Multi-Account Replies)
1. **Work Selector Modal (`选择作品`) State & Off-Screen Click Trap**:
   - Before clicking `select_work_btn` (`role="button"`, exact name `选择作品`), check whether a visible `[role="dialog"]` (`rect.width > 100`) is already open so you do not double-toggle or stall on stale modal state.
   - Always scope work lookup to the **last** `[role="dialog"]` in DOM order, pick the deepest/shortest element matching `work_title_keyword` (`innerText.length < 400`), call `scrollIntoView({ block: "center" })`, pause ~300ms, and click its viewport center via native mouse events.
   - After selecting a work, wait ~2.5s for `[role="tabpanel"]` to refresh before reading comments.
2. **Top Comment Box vs Inline Reply Box Trap (Critical Mis-Post Risk)**:
   - The page permanently renders TWO other inputs BEFORE you click `回复`:
     - A top-level `[contenteditable="true"]` box (`placeholder="有爱评论，说点好听的~"`) that posts a detached top-level comment to the video rather than replying to a user!
     - A search `<input class="douyin-creator-interactive-input" placeholder="搜索评论关键词">`.
   - Clicking a comment's `回复` trigger mounts an inline reply editor *below* that comment.
   - **Safe editor selection algorithm**: query visible `[contenteditable="true"], textarea, input` with `rect.width > 100 && rect.height > 15 && rect.y > 0`, **explicitly exclude** `placeholder.includes("搜索评论关键词")` and the top-most video comment box, sort remaining editors by `rect.y` descending, and pick the **bottom-most** editor (closest below the clicked comment row).
3. **Multiple `发送` Buttons Trap**:
   - The top video comment box has its own `发送` button (`button.douyin-creator-interactive-button`, disabled via `.douyin-creator-interactive-button-disabled`).
   - After focusing the inline reply box and pasting via native clipboard (`isTrusted: true` paste/typing; raw `.value =` does not trigger React state), query all visible `<button>` elements with exact trimmed text `"发送"` (`rect.y > 0`), sort by `rect.y` descending, pick the **bottom-most** button, and confirm it is enabled before clicking.
4. **Row-Scoped `回复` Trigger**:
   - Locate the tightest element whose `innerText` contains `target_comment_snippet` (`innerText.length < 300`), walk up at most 6 ancestors until finding a descendant `span`/`div`/`button` with exact trimmed text `"回复"`, pick the smallest `outerHTML`, call `scrollIntoView({ block: "center" })`, and click.
5. **Expand Existing Replies Before Replying**:
   - Comments that already have replies show `查看N条回复` collapsed by default. Click `expand_replies_trigger` (`/^查看\d+条回复$/`) to check whether the creator has already answered before sending a duplicate reply.
6. **Verification & Zero Hash-Class Discipline**:
   - After clicking `发送`, wait ~2.5s and verify the comment slice contains the reply prefix, `"回复成功"`, or an updated `"查看N条回复"` count.
   - Never depend on ByteDance 6-char mixed-case CSS-Modules hash classes (e.g. `input-*`, `*-K26YcB`); anchor only on ARIA roles, `.douyin-creator-interactive-*` semantic classes, and visible geometry.
   - Unauthenticated sessions redirect to `sso.douyin.com`, `/login`, or `/creator-micro/login` (`AUTH_REQUIRED (77)`).
