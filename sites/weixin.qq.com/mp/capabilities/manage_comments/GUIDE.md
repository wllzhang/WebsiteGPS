# Inspect and Reply to WeChat MP Comments and Messages (`weixin.qq.com/mp`)

## Token-Safe Navigation Rule (Critical)
- Direct URLs to **`/misc/appmsgcomment`** (`留言`) and **`/cgi-bin/message`** (`私信`) require WeChat MP's ephemeral session query parameter (`?token=:token&lang=zh_CN`).
- **SECURITY RULE**: NEVER persist, log, or hardcode the session token. Always navigate from `https://mp.weixin.qq.com/` (`mp_home`), click **`互动管理`** (`sidebar_interaction_menu`), then click the live **`留言`** (`a.weui-desktop-menu__link[href*='/misc/appmsgcomment']`) or **`私信`** (`a.weui-desktop-menu__link[href*='/cgi-bin/message']`) link so the browser supplies the live token automatically.

## Two Interaction Surfaces to Inspect
1. **Article Comments (`留言`, `/misc/appmsgcomment`)**:
   - Default tab: `已发表内容` (`.weui-desktop-tab__nav_current`); companion tab `留言设置`.
   - Published article list renders in `.comment-article-list` / `.comment-articles`; active comment items render in `.comment-list-container` / `.comment-list-wrp`.
   - Use `.weui-desktop-search input` for keyword filtering.
2. **Private Messages (`私信`, `/cgi-bin/message`)**:
   - Workspace root: `.private-message-scope`.
   - Tabs: `近期私信` (default) and `已收藏私信`; click **`未读`** (`filter_unread_toggle`) to quickly check unanswered follower messages.
   - Message rows render as `.msg-user-item` with content in `.msg-item-con`.

## Auth Redirects & Verification
- Unauthenticated or expired sessions redirect to `/cgi-bin/loginpage` (`auth_redirect_paths: ["/cgi-bin/loginpage"]` → `AUTH_REQUIRED (77)`).
- After replying, confirm the reply renders inside `.comment-list-container` (or `.private-message-scope`) and watch for visible `.weui-desktop-tips` feedback (remember hidden pre-mounted `.weui-desktop-tips` exist; require visibility).
