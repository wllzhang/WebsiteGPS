# Sign Electronic Contract (`letsign.com`)

## Purpose
Standalone flat-layout site map referenced via cross-site `$ref` from publishing/author consoles (e.g. `fanqienovel.com/writer`).

## Checkpoints & Safety
- `consequentialHint: true`, `retry_policy: "never"`.
- Always pause at `sms_otp` (`otp_required`) and `final_legal_sign` (`manual_sign`) checkpoints.
- Never persist or echo OTP values in logs or saved locator overlays.
