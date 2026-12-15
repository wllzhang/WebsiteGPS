# Read Xiaohongshu Creator Analytics (`xiaohongshu.com/creator`)

## Strategy Ladder (Read-Only)
1. **`page_fetch` (Same-Origin `/api/galaxy/*` Endpoints — Watch for HTTP 406 Signing Trap)**:
   - **Unsigned raw `fetch()` succeeds (HTTP 200 in-page)**:
     - `GET /api/galaxy/user/info` — creator identity & session check.
     - `GET /api/galaxy/creator/home/personal_info` — personal profile and follower counts.
   - **Live-verified HTTP 406 signing trap (`x-s`/`x-t` required)**:
     - `GET /api/galaxy/v2/creator/datacenter/account/base` — home core metrics overview.
     - `GET /api/galaxy/creator/datacenter/note/analyze/list?page_num=&page_size=&post_begin_time=&post_end_time=&type=` — per-note analytics table.
     - Calling these datacenter endpoints via raw unsigned `fetch()` returns **HTTP 406 (`{"code":-1,"success":false}`)** because Xiaohongshu's frontend attaches `x-s`/`x-t` request signatures. Read `/statistics/data-analysis` (`table.d-new-table` / `table tbody tr`) or `/new/home` rendered KPI cards via `dom_extract` instead (or passively capture the page's own signed responses).
   - **Other observed same-origin endpoints** (fall back to `dom_extract` if signature-gated):
     - `GET /api/galaxy/creator/select/topic/detail` — inspiration topics feed.
     - `GET /api/galaxy/v2/creator/activity_center/list?sort=&source=&topic_activity=&type=` — official events and bounties list.
2. **`dom_extract` (Zero-Hash Semantic Fallback — Primary Safe Path for Datacenter Metrics)**:
   - `/new/home` (`creator_home`): `.user-info`, `.home-card-wrapper`, `近7日`, static metric titles (rendered KPI cards).
   - `/statistics/data-analysis` (`data_analysis`): `table.d-new-table` (`table.d-new-table.d-table-fixed`) and `table tbody tr`.
   - `/new/inspiration` (`inspiration`): click `知识` (`div.d-tabs-header.d-clickable`) and read `.classic-topics-container`.
   - `/new/events` (`events`): `全部活动` tab and `.card-box` event cards.

## Auth Redirects
- Same-host login gates `/login` and `/creator/login` (`auth_redirect_paths: ["/login", "/creator/login"]`) deterministically emit `AUTH_REQUIRED (77)`.
