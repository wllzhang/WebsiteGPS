# Initiate Electronic Contract Signing (`fanqienovel.com/writer`)

## Contract Lifecycle State Machine (`sign_status`)
Fanqie short-story contracting on `/main/writer/short-sign` is a **two-phase asynchronous workflow** (API verification endpoint: `GET /api/author/short_article/list/v0/?page_index=:page_index&page_count=20`):

| `sign_status` | DOM Status Label | Row Action Control | Phase / Next Action |
|---|---|---|---|
| `2` | `可申请签约` | `apply_contract_btn` (`.short-sign-table-action:has(.serial-icon-general_qianyue)` / `.short-sign-table-action--unread`) | **Phase 1 (Live-Verified)**: Click icon -> `.arco-drawer` (`apply_drawer`) -> confirm (`确定`) |
| `3` | `评估中` (`编辑评估中，请耐心等待`) | `action_none_evaluating_cell` (`.short-sign-table-action-none`, text `-`) | **Async Checkpoint (`editorial_review_wait`)**: Wait for platform editorial approval; no clickable action |
| `4` | `待签约` | `pending_sign_btn` (direct child `svg.serial-icon.serial-icon-general_sign` in `.short-sign-table-action-wrapper`; sibling `pending_sign_edit_btn` wraps `svg.serial-icon-general_edit`) | **Phase 2 (Live-Verified)**: Click `pending_sign_btn` -> same-tab handoff to `https://www.letsign.com/v2/open/sign` (`$ref: letsign.com#/capabilities/sign_contract`) |
| `5` | `已签约` | `signed_contract_download_icon` (`svg.serial-icon-general_download.short-sign-table-action`) | Terminal signed state (optional contract PDF download) |

## Workflow & Drift Guardrails
1. **Header Landmark**: `/main/writer/short-sign` renders the top bar as plain `<div class="muye-header">` / `<div class="muye-header-nav">` without ARIA `role="navigation"` or `<nav>` — rely on `writer_nav_brand` / `muye_header` / `muye_header_nav`.
2. **Row-Scoped Icon Disambiguation (Critical)**: Bare `.short-sign-table-action` is shared across multiple row states:
   - `可申请签约` (`sign_status=2`): `div.short-sign-table-action.short-sign-table-action--unread > svg.serial-icon-general_qianyue` (`apply_contract_btn`).
   - `待签约` (`sign_status=4`): `.short-sign-table-action-wrapper` contains **two siblings** — index 0 is direct-child `svg.serial-icon.serial-icon-general_sign` (`pending_sign_btn`, NOT inside `.short-sign-table-action`), and index 1 is `div.short-sign-table-action > svg.serial-icon-general_edit` (`pending_sign_edit_btn`, edit-info icon).
   - `已签约` (`sign_status=5`): `svg.serial-icon-general_download.short-sign-table-action` (`signed_contract_download_icon`).
   - Always locate the `tbody tr.arco-table-tr` matching `book_title` inside `short_sign_table` first.
   - `apply_contract_btn.rejected[]` explicitly blocks `div.short-sign-table-action:has(svg.serial-icon-general_edit)`, `svg.serial-icon-general_edit`, `svg.serial-icon-general_sign`, `svg.serial-icon-general_download.short-sign-table-action`, and `.short-sign-table-action-none`, guaranteeing zero false self-healing when 0 `可申请签约` rows and 1 `待签约` row exist.
   - `pending_sign_btn.rejected[]` explicitly blocks qianyue, edit, download, and evaluating cells so absent `待签约` rows honestly report missing.
3. **Phase 1 Drawer Overlay (`apply_drawer`)**: Clicking `apply_contract_btn` opens `.arco-drawer.short-apply-sign-drawer` containing pre-filled author contract details and footer controls `apply_drawer_cancel_btn` (`button.arco-btn-secondary`, `取消`) and `apply_drawer_confirm_btn` (`button.arco-btn-primary`, `确定`).
4. **Phase 1 Verification (`2 -> 3`)**: Submitting `apply_drawer_confirm_btn` transitions the row to `评估中` with `action_none_evaluating_cell` (`-`) and API `sign_status === 3`. Stop cleanly at checkpoint `editorial_review_wait`.
5. **Phase 2 Cross-Site Handoff & Verification (`4 -> letsign.com -> 5`)**:
   - Once editorial approval transitions the work to `sign_status=4` (`待签约`), clicking `pending_sign_btn` performs a **same-tab navigation** (no intermediate Fanqie modal) directly to `https://www.letsign.com/v2/open/sign?signCode=...&token=...`.
   - Hand off to `$ref: letsign.com#/capabilities/sign_contract` (State 1 data-security SMS OTP -> State 2 contract preview + auto-seal `签署` -> State 3 intent-verification modal + distinct second SMS OTP -> State 4 signing confirmation & auto-redirect).
   - After automatic redirect back to `/main/writer/short-sign`, verify the target row shows `已签约` with `signed_contract_download_icon`, zero `pending_sign_btn` matches on that row, and `GET /api/author/short_article/list/v0/` reports `sign_status === 5`.

## Honest Lifecycle Status & Safety
- `initiate_contract_sign` and `short_sign` are promoted to **`status: "verified"` (`verify_count: 1`)** with 15 sanitized live fingerprints on `short_sign` (10 page-level + 5 `apply_drawer` overlay) after end-to-end live production verification of both Phase 1 (`2 -> 3`) and Phase 2 (`4 -> letsign.com -> 5`).
- Marked `consequentialHint: true` and `retry_policy: "never"`; all terminal buttons remain in `slots.optional` and `default_mode` is omitted per GPS neutrality.
- Never log raw SMS OTP digits, `signCode`/`token` query values, or pre-filled author PII from `apply_drawer` in plaintext.
