# Inspect WeChat Channels Comments & Auth Gate (`weixin.qq.com/channels`)

## Frequent Auth Redirect Detection (`/login.html` → `AUTH_REQUIRED (77)`)
- WeChat Channels web studio sessions expire much more aggressively than other creator portals.
- Navigating to `https://channels.weixin.qq.com/platform/comment` on an expired session immediately redirects to **`https://channels.weixin.qq.com/login.html`** (or `/platform/login`).
- Both paths are registered in `weixin.qq.com/channels/site.json` under `auth_redirect_paths: ["/login.html", "/platform/login"]`. Pass the post-navigation URL through `core/bridge_utils.mjs` / `core/matcher.mjs` before querying DOM so expired sessions fail fast with exit code `77` (`AUTH_REQUIRED`) instead of hanging on missing shadow DOM nodes.

## Wujie Micro-Frontend Shadow DOM Structure
- When authenticated, `/platform/comment` renders inside an open `<wujie-app>` `shadowRoot`. Always pass `root_hint: "shadow:wujie-app"` to `window.__gps.resolveLocator()` / `aim()` / `snapshot()`.
- **Observed Semantic Containers (Read-Only)**:
  - Workspace root: `.comment-view` / `.interaction-wrap`
  - Content type tabs: `li.weui-desktop-tab__nav` (`视频`, `图文`; active class `.weui-desktop-tab__nav_current`)
  - Feed list & counters: `.comment-feed-wrap`, `.feed-comment-total`, `.unread-comment-number`
  - Comment settings toggles: `.comment-switch-wrap`, `.comment-selection-switch-wrap`, `input.weui-desktop-switch__input`
- Note: Inline comment reply submission controls inside Channels' shadow DOM are intentionally **not** advertised in `inputSchema` until live-verified on an account with active unreplied comments.
