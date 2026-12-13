# Initiate Electronic Contract Signing (`fanqienovel.com/writer`)

## Workflow & Cross-Site Handoff
1. Navigate to `/main/writer/short-manage` and locate the target work row (`book_title`).
2. If eligible (`可申请签约`), click `apply_contract_btn` and complete the application drawer; refresh status.
3. If pending sign (`待签约`), click `pending_sign_btn` to open the third-party `letsign.com` contract tab (`$ref: letsign.com#/capabilities/sign_contract`).

## Safety & Checkpoints
- Marked `consequentialHint: true` and `retry_policy: "never"`.
- Always stop at `checkpoint` (`otp_required` / `manual_sign`) unless the user explicitly drives the signing checkpoint.
- Never log raw SMS OTP digits in plaintext.
