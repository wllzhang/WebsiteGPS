# Read Bilibili Creator Analytics (`bilibili.com/member`)

## Strategy Ladder (Read-Only)
1. **`page_fetch` (Primary Channel)** — zero-DOM JSON endpoints verified with live HTTP 200 / `code: 0`:
   - **Identity & session preflight**: `GET https://api.bilibili.com/x/web-interface/nav` with `credentials: "include"` (must verify `data.isLogin === true`; cross-subdomain cookie requires `credentials: "include"`).
   - **Home overview totals & daily deltas**: `GET https://member.bilibili.com/x/web/data/index/stat` (returns `total_click`, `total_fans`, `total_like`, `total_coin`, `total_fav`, `total_reply`, `total_dm`, `total_share`, `incr_click`, `incr_fans`, etc.).
   - **Paginated video catalog & per-work stats**: `GET https://member.bilibili.com/x/web/archives?status=<status>&pn=<page>&ps=<page_size>`.
2. **`dom_extract` (Activity Scanner & Fallback)**:
   - On `/platform/home` (`home`): reads `.cc-header` (`avatar_anchor`), `.data-card` (`overview_panel`), live top-level **`热门活动`** (`.notice-txt`), and sidebar **`创作激励`** (`.bcc-nav-slider-item__wrap.group-item`).
   - On `/platform/upload-manager/article` (`content_manage`): reads `.article-list_wrap`, `.article-card`, and `.meta-footer`.

## Quirks & Auth Handling
- **Auth Redirects**: Unauthenticated sessions redirect to `passport.bilibili.com` or same-host `/login` (`auth_redirect_paths: ["/login"]`), triggering `AUTH_REQUIRED (77)`.
- **Route Disambiguation**: `/platform/upload-manager/article?group=draft` routes to `video_upload` (higher specificity for draft verification), while `/platform/upload-manager/article` routes to `content_manage`.
- **Legacy Label Drift**: Live `/platform/home` no longer exposes an exact `有奖征稿` tab; scan `热门活动` (`.notice-txt`) and `创作激励` instead.
- **Privacy**: Output contains creator titles and profile metadata (`untrustedContentHint: true`); never persist cookies or raw user payloads into repository maps.
