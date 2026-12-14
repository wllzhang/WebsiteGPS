# Initiate Electronic Contract Signing (`fanqienovel.com/writer`)

## Contract Lifecycle State Machine (`sign_status`)
Fanqie short-story contracting on `/main/writer/short-sign` is a **two-phase asynchronous workflow** (API verification endpoint: `GET /api/author/short_article/list/v0/?page_index=:page_index&page_count=20`):

| `sign_status` | DOM Status Label | Row Action Control | Phase / Next Action |
|---|---|---|---|
| `2` | `可申请签约` | `apply_contract_btn` (`.short-sign-table-action:has(.serial-icon-general_qianyue)` / `.short-sign-table-action--unread`) | **Phase 1 (Live-Verified)**: Click icon -> `.arco-drawer` (`apply_drawer`) -> confirm (`确定`) |
| `3` | `评估中` (`编辑评估中，请耐心等待`) | `action_none_evaluating_cell` (`.short-sign-table-action-none`, text `-`) | **Async Checkpoint (`editorial_review_wait`)**: Wait for platform editorial approval; no clickable action |
| `4` | `待签约` | `pending_sign_btn` (`.serial-icon-general_sign` scoped to `待签约` row) | **Phase 2 (Pending Live Capture)**: Click icon -> `$ref: letsign.com#/capabilities/sign_contract` |
| `5` | `已签约` | `signed_contract_download_icon` (`svg.serial-icon-general_download.short-sign-table-action`) | Terminal signed state (optional contract PDF download) |

## Workflow & Drift Guardrails
1. **Header Landmark**: `/main/writer/short-sign` renders the top bar as plain `<div class="muye-header">` / `<div class="muye-header-nav">` without ARIA `role="navigation"` or `<nav>` — rely on `writer_nav_brand` / `muye_header` / `muye_header_nav`.
2. **Row-Scoped Icon Disambiguation (Critical)**: Bare `.short-sign-table-action` is shared by BOTH eligible apply rows (`div.short-sign-table-action--unread > svg.serial-icon-general_qianyue`) AND already-signed rows (`svg.serial-icon-general_download.short-sign-table-action`).
   - Always locate the `tbody tr.arco-table-tr` matching `book_title` inside `short_sign_table` first.
   - For **Phase 1 (`sign_status=2`)**, match ONLY `.short-sign-table-action:has(.serial-icon-general_qianyue), .short-sign-table-action--unread` (never bare `.short-sign-table-action`).
   - For **Phase 2 (`sign_status=4`)**, match ONLY `pending_sign_btn` (`.serial-icon-general_sign` anchored to a `待签约` row; never fall back to bare `.short-sign-table-action`, so absent `待签约` works honestly report missing instead of false-matching download/apply icons).
3. **Phase 1 Drawer Overlay (`apply_drawer`)**: Clicking `apply_contract_btn` opens `.arco-drawer.short-apply-sign-drawer` containing pre-filled author contract details (姓名、身份证号、邮箱、手机号、QQ、联系地址、银行卡号、所属支行) and footer controls `apply_drawer_cancel_btn` (`button.arco-btn-secondary`, `取消`) and `apply_drawer_confirm_btn` (`button.arco-btn-primary`, `确定`).
4. **Phase 1 Verification (`2 -> 3`)**: Submitting `apply_drawer_confirm_btn` does **not** immediately redirect to `letsign.com`. Verify that the target row updates to `评估中` with `action_none_evaluating_cell` (`.short-sign-table-action-none`, `-`) and `GET /api/author/short_article/list/v0/` reports `sign_status === 3`. Stop cleanly at checkpoint `editorial_review_wait`.
5. **Phase 2 Cross-Site Handoff (`4 -> letsign.com`)**: Once editorial review transitions the work to `sign_status=4` (`待签约`), trigger `pending_sign_btn` to hand off to `$ref: letsign.com#/capabilities/sign_contract` (data-security SMS OTP -> contract review -> signing-intent SMS OTP -> redirect back to `/main/writer/short-sign`).

## Honest Lifecycle Status & Safety
- `initiate_contract_sign` and `letsign.com/sign_contract` intentionally remain `status: "draft"` (`verify_count: 0`): Phase 1 (`sign_status: 2 -> 3`) is live-verified with 13 sanitized fingerprints on `short_sign`, while Phase 2 (`sign_status=4` -> `letsign.com`) awaits live editorial approval before promoting to `verified`.
- Marked `consequentialHint: true` and `retry_policy: "never"`.
- Never log raw SMS OTP digits or pre-filled author PII from `apply_drawer` in plaintext.
