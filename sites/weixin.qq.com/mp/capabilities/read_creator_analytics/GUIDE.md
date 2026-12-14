# Read WeChat MP Creator Analytics (`weixin.qq.com/mp`)

## Strategy Ladder (Read-Only)
1. **`page_state` (In-Memory Token Read Only)**:
   - Read the ephemeral MP session parameter strictly in-memory from `window.wx` (or `new URLSearchParams(location.search)`) during live execution.
   - **SECURITY RULE**: NEVER persist, snapshot, return, or log the raw session token value to disk, traces, or site maps.
2. **`page_fetch` (Same-Origin Read-Only Endpoints)**:
   - `GET /cgi-bin/home` (`action`, `ajax=1`, `f=json`, `lang=zh_CN`) — home overview and account metrics.
   - `GET /cgi-bin/appmsgpublish` (`ajax=1`, `begin`, `count`, `f=json`) — recent published articles and engagement stats.
   - `GET /cgi-bin/mppromotionorder` (`action`, `ajax=1`, `f=json`) — content boost / promotion status (note: live `mp_home` DOM no longer shows an exact top-level `内容助推` text button, but this endpoint stays active).
   - `GET /misc/appmsganalysis` (`action`, `ajax=1`, `article_source`, `begin_timestamp`, `end_timestamp`, `f=json`) & `GET /misc/datacubequery` — daily_v2 report and traffic source breakdown.
3. **`dom_extract` (Fallback)**:
   - `mp_home` (`/` or `/cgi-bin/home`): `.weui-desktop-account__info`, `.weui-desktop-data-overview`, `.weui-desktop-mass-appmsg` (while preserving verified `home_new_article_entry` with zero regression).
   - `appmsg_analysis` (`/misc/appmsganalysis`): `#js_mp_main_content`, `.weui-desktop-tab.content_tab_analysis`, `.weui-desktop-tag` (`搜一搜`/`公众号消息`/`公众号主页`/`推荐`/`其它`), and `.js_msg_trend_chart`.

## Routing & Auth Redirects
- `weixin.qq.com/mp/site.json` declares `path_prefixes: ["/", "/cgi-bin", "/misc"]` so `/misc/appmsganalysis`, `/cgi-bin/home`, and `/` all route cleanly to `weixin.qq.com/mp` while public `/s/*` articles continue routing to `weixin.qq.com/article`.
- Same-host login redirect `/cgi-bin/loginpage` (`auth_redirect_paths: ["/cgi-bin/loginpage"]`) triggers `AUTH_REQUIRED (77)`.
