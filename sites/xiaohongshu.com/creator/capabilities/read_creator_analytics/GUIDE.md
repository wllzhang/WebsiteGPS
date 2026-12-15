# Read Xiaohongshu Creator Analytics (`xiaohongshu.com/creator`)

## Strategy Ladder (Read-Only)
1. **`page_fetch` (Live-Verified Unsigned HTTP 200 Identity Endpoints)**:
   - `GET /api/galaxy/user/info` — creator identity & session check (raw same-origin `fetch()` returns HTTP 200).
   - `GET /api/galaxy/creator/home/personal_info` — personal profile and follower counts (raw same-origin `fetch()` returns HTTP 200).
2. **`dom_extract` + `runner.js` (Primary Safe Path for Datacenter Metrics — Zero HTTP 406)**:
   - Load `runner.js` and invoke `window.__gpsRunners['xiaohongshu.com/creator/read_creator_analytics'].readCreatorAnalytics(args)` (or call individual helpers `readIdentity()`, `extractHomeOverview()`, `extractDataAnalysisTable()`, `extractInspirationTopics()`, `extractEvents()`).
   - **Live-verified HTTP 406 signing trap (`x-s`/`x-t` required — DO NOT raw-fetch)**:
     - `GET /api/galaxy/v2/creator/datacenter/account/base`
     - `GET /api/galaxy/creator/datacenter/note/analyze/list`
     - Calling either datacenter endpoint via raw unsigned `fetch()` returns **HTTP 406 (`{"code":-1,"success":false}`)** because Xiaohongshu's frontend attaches `x-s`/`x-t` request signatures. Always read `/new/home` (`.home-card-wrapper`) and `/statistics/data-analysis` (`table.d-new-table` / `table tbody tr`) from rendered DOM instead (or passively observe the page's own signed network responses).
   - Verified zero-hash DOM surfaces:
     - `/new/home` (`creator_home`): `.user-info`, `.home-card-wrapper`, `近7日`, static KPI cards.
     - `/statistics/data-analysis` (`data_analysis`): `table.d-new-table` (`table.d-new-table.d-table-fixed`) and `table tbody tr`.
     - `/new/inspiration` (`inspiration`): click `知识` (`div.d-tabs-header.d-clickable`) and read `.classic-topics-container`.
     - `/new/events` (`events`): `全部活动` tab and `.card-box` event cards.
3. **Optional `page_fetch` Endpoints (Fall Back to `dom_extract` if Signature-Gated)**:
   - `GET /api/galaxy/creator/select/topic/detail` — inspiration topics feed.
   - `GET /api/galaxy/v2/creator/activity_center/list?sort=&source=&topic_activity=&type=` — official events and bounties list.

## Auth Redirects
- Same-host login gates `/login` and `/creator/login` (`auth_redirect_paths: ["/login", "/creator/login"]`) deterministically emit `AUTH_REQUIRED (77)`.
