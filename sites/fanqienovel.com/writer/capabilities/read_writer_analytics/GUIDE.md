# Read Short-Story Writer Analytics (`fanqienovel.com/writer`)

## Strategy Ladder
1. **`page_fetch`** (`runner.js#readWriterAnalytics`): executes strictly read-only same-origin `GET` requests from any authenticated `/main/writer/*` origin with zero DOM snapshots, zero page clicks, and zero mutations:
   - Overview KPIs: `GET /api/author/sa_stats/common/v0/?aid=2503&app_name=muye_novel`
   - Reading retention funnel: `GET /api/author/sa_stats/by_date/v0/?aid=2503&app_name=muye_novel&start_date=<ts>&end_date=<ts>`
   - Paginated short-story catalog: `GET /api/author/short_article/list/v0/?page_index=<p>&page_count=20` (note: Fanqie caps `page_count` at 20; larger values return `code: -100`)
   - Royalty summary: `GET /api/author/sa_income/book_monthly/v0/` (current month + rolling 12-month window) and `GET /api/author/sa_income/book_list/v0/`
   - Audit rejection notices (`审核提醒`): `GET /reading/msgapi/getnotification/v0/?aid=2503&app_name=muye_novel&offset=0&count=<n>&max_msg_id=null&direction=0&source_type_list=5`
2. **`dom_extract`** (`runner.js#readWriterAnalyticsFromDom`): fallback reading visible `.story-core-data-list-item` cards on `/main/writer/short-data` and `.short-income-sign-summary .summary-item` blocks on `/main/writer/short-income`.

## Parameters
- `include_works` (optional boolean, default `true`): paginate all short stories via `short_article/list/v0/`.
- `include_income` (optional boolean, default `true`): fetch monthly/12-month royalty series and signed work count.
- `include_audit_notices` (optional boolean, default `true`): fetch recent audit notices and extract rejected items.
- `max_work_pages` (optional integer, default `15`): maximum pages (`page_count=20`) fetched from `short_article/list/v0/`.
- `notice_limit` (optional integer, default `20`): number of audit notices requested from `getnotification/v0/`.

## Quirks & Safety
- Requires an authenticated Fanqie writer session; redirects to `sso.toutiao.com` or `passport.fanqienovel.com` surface `AUTH_REQUIRED`.
- Output contains author work titles and audit text (`untrustedContentHint: true`); never commit live runtime outputs into repository maps.
- `sa_income/book_monthly/v0/` rejects multi-year date spans with `code: -100`; keep queries within a 12-month window.

## Verification
- Succeeds when `overview` metrics (or fallback DOM KPIs) are populated (`verify.strategy: "output_schema"`).
