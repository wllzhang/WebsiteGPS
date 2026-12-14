# Read Douyin Creator Analytics (`douyin.com/creator`)

## Strategy Ladder (Read-Only)
1. **`page_fetch` (Zero-DOM Identity & Trends)**:
   - `GET https://creator.douyin.com/aweme/v1/creator/pc/user/info/` — verified HTTP 200 / `status_code: 0` returning `uid`, `is_registered`, `is_confer_login`.
   - `GET https://creator.douyin.com/web/api/media/user/info/?device_platform=android` — creator nickname, unique ID, and follower counts.
   - `GET https://creator.douyin.com/api/v2/index/get_hot_words` & `GET https://creator.douyin.com/api/v2/hot/get_current_hot_topic` — Arithmetic Index hot keywords and trending topics.
2. **`dom_extract` (Works & Hotspot Tables)**:
   - Direct `/janus/douyin/creator/pc/work_list` fetches require signed `a_bogus` parameters; on `/creator-micro/content/manage` (`content_manage`), read `article[class*="video-card"]` and static metric labels (`播放`, `点赞`, `评论`, `收藏`, `完播率`, `2秒跳出率`, `吸粉量`).
   - On `/creator-micro/creator-count/arithmetic-index` (`arithmetic_index`), read `.byted-table-cell-head` headers (`热点名称`, `热点指数`, `指数变化`) and click the `关键词` tab (`role="button"`).

## Hash-Class & Auth Discipline
- **Zero ByteDance Hash Suffixes**: Douyin creator pages emit digitless 6-char mixed-case CSS-Modules hashes (e.g., `*-DIeeiS`, `*-DIbwVi`, `*-EdbKED`, `*-YnxfqW`, `*-pQJmjk`, `*-sfaSzz`). Never put them in selectors or `semanticClasses`; anchor only on `.douyin-creator-master-*`, `.byted-table-cell-head`, attribute substrings, or `role_name` / `text_bounds`.
- **Auth Redirects**: Unauthenticated sessions redirect to `sso.douyin.com` or same-host `/login` / `/creator-micro/login` (`AUTH_REQUIRED (77)`).
- **Legacy Label Drift**: Live `/creator-micro/home` does not expose a top-level `活动广场` control.
