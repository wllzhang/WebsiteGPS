# Sign Electronic Contract (`letsign.com`)

## Purpose & Routing
Standalone flat-layout site map referenced via cross-site `$ref` from publishing/author consoles (e.g. `fanqienovel.com/writer#/capabilities/initiate_contract_sign`).

- **Live Route**: `https://www.letsign.com/v2/open/sign` with query parameter keys `signCode` and `token` (legacy `/sign/:contract_id` patterns retained for backwards compatibility).
- Never persist, echo, or log raw `signCode`, `token`, or SMS OTP digits.

## Four-State Signing Flow (Live-Verified)

| State | Map Slice | Detect Selector | Key Controls & Verified Behavior |
|---|---|---|---|
| **State 1: 数据安全验证** | `modes.security_otp_gate` | `.ds-captcha-block__wrapper` | Click `security_otp_send_btn` (`.ds-captcha-block__form-send`, `获取验证码` -> `60s`, toast `验证码已发送至您的手机，请注意查收`), enter 6-digit OTP into container-scoped `security_otp_input` (`.ds-captcha-block__input input.letsign-input`, `letsign-input-size-md`), click `security_otp_confirm_btn` (`button.ds-captcha-block__footer`, `确定`). |
| **State 2: 合同预览** | `locators` | `.happy-sign-page-list-wrapper` | Multi-page ordered image list (`contract_page_list`, 17 pages, 0 `<canvas>`, 0 `<iframe>`) + page counter (`contract_page_indicator`). Clicking visible bottom `contract_sign_btn` (`签署`) triggers auto-seal toast (`已为您自动选择签章`, no manual stamp placement needed) and opens State 3. |
| **State 3: 意愿认证弹窗** | `overlays.intent_verification_modal` | `.letsign-modal.ds-captcha-next__wrapper` | Static agreement notice `intent_agreement_notice` (`.ds-captcha-next__marked-title`, `has_checkbox=false`, `requires_click=false` — **no checkbox exists**). Click `intent_otp_send_btn` (`.ds-captcha-next__form-send`), enter **distinct second** 6-digit SMS OTP into `intent_otp_input` (`.ds-captcha-next__wrapper input.letsign-input`, `letsign-input-size-lg`), click `intent_modal_confirm_btn` (`.ds-captcha-next__wrapper .letsign-modal-content-footer button.letsign-btn-type-primary`, `确定`). |
| **State 4: 签署确认与自动回跳** | `overlays.signing_result_modal` | `.letsign-modal-content-inner-no-footer` | Processing toast (`文件正在签署中，请不要刷新页面`, ~2.8s) -> `signing_result_container` (`签署成功 恭喜你，签署成功！2秒后将自动跳转至合同发起平台`, ~6.6s) -> automatic redirect (~8.7s) back to originating platform (`https://fanqienovel.com/main/writer/short-sign`), where origin verification confirms `sign_status=5` (`已签约`). |

## Critical Drift & Disambiguation Guardrails
1. **State 2 Off-Screen Drawer Collision (`签署` vs `申请印章`)**: A hidden/off-screen right drawer contains a `button.letsign-btn.letsign-btn-type-primary` labeled `申请印章` sharing identical classes with the visible bottom `签署` button. Never query bare `.letsign-btn-type-primary`; always use `contract_sign_btn` (`role_name` exact `"签署"` with visibility filtering and explicit `rejected[]` entries blocking `申请印章` and drawer buttons).
2. **Container-Scoped Two-Stage OTP Inputs**: State 1 (`letsign-input-size-md` inside `.ds-captcha-block__input`) and State 3 (`letsign-input-size-lg` inside `.ds-captcha-next__wrapper`) both use `placeholder="数字验证码"` and `maxlength="6"`. Always use the container-scoped locators `security_otp_input` and `intent_otp_input`.
3. **State 3 Zero-Checkbox Agreement Notice**: `.ds-captcha-next__marked-title` (`已阅读并同意 电子牵用户协议、电子牵隐私政策`) is static text (`has_checkbox=false`). Do not fail searching for a mandatory checkbox unless dynamically rendered.
4. **Zero CSS-Modules Hash Classes**: LetSign renders CSS-Modules hashes on wrapper nodes (header, bottom portal footer, State 4 result container). All `contract_sign` selectors and fingerprints strictly use semantic classes, structural portal/modal paths, or text anchoring — zero hash classes.

## Honest Lifecycle Status & Safety
- Promoted to **`status: "verified"` (`verify_count: 1`)** with 22 sanitized live fingerprints across all 4 states (`6` State 1 + `7` State 2 + `8` State 3 + `1` State 4).
- `consequentialHint: true`, `retry_policy: "never"`, `default_mode` omitted, and all terminal action/confirm buttons remain in `slots.optional` per GPS neutrality.
- Pause at `security_sms_otp`, `contract_review_sign`, and `intent_sms_otp` checkpoints according to caller policy; never blindly retry on indeterminate post-submit state (`outcome: "unknown"`).
