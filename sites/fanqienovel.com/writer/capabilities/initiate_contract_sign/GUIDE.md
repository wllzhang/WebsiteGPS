# Initiate Electronic Contract Signing (`fanqienovel.com/writer`)

## Workflow & Cross-Site Handoff
1. Navigate directly to `/main/writer/short-sign` (or from `/main/writer/short-manage`, verify identity via `writer_header_user` and click `short_manage_sign_mgmt_btn`「签约管理」).
2. Wait for `short_sign_table` (`.arco-table.short-sign-table`, columns: `短故事名称`, `签约状态`, `字数`, `时间`, `操作`) and locate the row (`tbody tr.arco-table-tr`) matching `book_title`.
3. **Icon-Only Row Action**: for an eligible work, the row action control is an **icon-only `<div>`** (`apply_contract_btn`: `.short-sign-table-action.short-sign-table-action--unread` inside `.short-sign-table-action-wrapper`) with **empty innerText** — do NOT look for a text `<button>` labeled `"申请签约"`.
4. If pending sign (`待签约`), trigger `pending_sign_btn` / row action to open the third-party `letsign.com` contract tab (`$ref: letsign.com#/capabilities/sign_contract`).

## Safety & Checkpoints
- Marked `consequentialHint: true` and `retry_policy: "never"`.
- Always stop at `checkpoint` (`otp_required` / `manual_sign`) unless the user explicitly drives the signing checkpoint.
- Never log raw SMS OTP digits in plaintext.
