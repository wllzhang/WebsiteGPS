# Read WeChat Channels Creator Analytics (`weixin.qq.com/channels`)

## Wujie Micro-Frontend & `dom_radar.js#getShadowHostDocument` Penetration
- WeChat Channels renders `/platform/statistic/post` inside an open `<wujie-app>` shadowRoot backed by a hidden `0x0` sandbox `<iframe>` whose `contentDocument` differs from top `document` (`el.ownerDocument !== document`).
- Always pass `root_hint: "shadow:wujie-app"` to `window.__gps.snapshot()` / `resolveLocator()` / `aim()`. `core/dom_radar.js#getShadowHostDocument` detects that the element's shadow host is mounted in top `document` and skips the `0x0` sandbox iframe viewport-clipping trap, producing exact live viewport coordinates for clicking `li.weui-desktop-tab__nav` (`单篇视频`).

## Strategy Ladder (Read-Only)
1. **`dom_extract` (Primary Channel)**:
   - On `/platform` (`platform_home`): top-document `.account-info`, `关注者`, `视频`, `.data-name` (`新增播放`).
   - On `/platform/statistic/post` (`statistic_post`, `root_hint: "shadow:wujie-app"`): click `单篇视频` (`li.weui-desktop-tab__nav`), wait for `li.weui-desktop-tab__nav_current`, then extract `table.ant-table-fixed` / `tbody tr.ant-table-row` with column headers `发布时间`, `完播率`, `平均播放时长`.
2. **`page_fetch` (Same-Origin API Companion)**:
   - `POST /cgi-bin/mmfinderassistant-bin/auth/auth_data` — creator identity & account overview.
   - `POST /cgi-bin/mmfinderassistant-bin/auth/get_auth_info` — session auth metadata.
   - `POST /cgi-bin/mmfinderassistant-bin/notification/notification_list` — system and recommendation notices.

## Auth Redirects
- Same-host login gates `/login.html` and `/platform/login` (`auth_redirect_paths: ["/login.html", "/platform/login"]`) deterministically return `AUTH_REQUIRED (77)`.
