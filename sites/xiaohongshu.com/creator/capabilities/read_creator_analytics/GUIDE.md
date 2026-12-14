# Read Xiaohongshu Creator Analytics (`xiaohongshu.com/creator`)

## Strategy Ladder (Read-Only)
1. **`page_fetch` (Primary Channel — 6 Same-Origin `/api/galaxy/*` Endpoints)**:
   - `GET /api/galaxy/user/info` — creator identity & session check.
   - `GET /api/galaxy/creator/home/personal_info` — personal profile and follower counts.
   - `GET /api/galaxy/v2/creator/datacenter/account/base` — home core metrics overview.
   - `GET /api/galaxy/creator/datacenter/note/analyze/list?page_num=&page_size=&post_begin_time=&post_end_time=&type=` — per-note analytics table.
   - `GET /api/galaxy/creator/select/topic/detail` — inspiration topics feed.
   - `GET /api/galaxy/v2/creator/activity_center/list?sort=&source=&topic_activity=&type=` — official events and bounties list.
2. **`dom_extract` (Zero-Hash Semantic Fallback)**:
   - `/new/home` (`creator_home`): `.user-info`, `.home-card-wrapper`, `近7日`, static metric titles.
   - `/statistics/data-analysis` (`data_analysis`): `table.d-new-table.d-table-fixed` and `tbody tr`.
   - `/new/inspiration` (`inspiration`): click `知识` (`div.d-tabs-header.d-clickable`) and read `.classic-topics-container`.
   - `/new/events` (`events`): `全部活动` tab and `.card-box` event cards.

## Auth Redirects
- Same-host login gates `/login` and `/creator/login` (`auth_redirect_paths: ["/login", "/creator/login"]`) deterministically emit `AUTH_REQUIRED (77)`.
