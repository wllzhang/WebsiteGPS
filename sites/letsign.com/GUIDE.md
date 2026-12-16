# LetSign Electronic Contract (`letsign.com`)

## 路由与安全护栏
- **实测路由**：`https://www.letsign.com/v2/open/sign?signCode=...&token=...`（通常由 `fanqienovel.com/writer` 的 `待签约` 按钮同标签页跳入；旧路径 `/sign/:contract_id` 兼容保留）。
- **脱敏与不可盲重试**：严禁明文落盘或打印 `signCode`、`token` 或短信 OTP；签署具法律约束力（`retry_policy: "never"`），在不确定状态下严禁重复点击确认，先回来源平台核对 `sign_status`。
- **零 CSS-Modules 哈希**：头部、底栏与 State 4 容器含随机哈希类名，所有定位均使用语义类、弹窗路径或文本锚定。

## 四阶段实测签约状态机 (`contract_sign`)

| 阶段 | 检测选择器 | 关键控件与行为 |
| :--- | :--- | :--- |
| **State 1：数据安全验证** | `.ds-captcha-block__wrapper` | 点 `security_otp_send_btn`（`.ds-captcha-block__form-send`，`获取验证码` → `60s`）→ 向容器限定输入框 `security_otp_input`（`.ds-captcha-block__input input.letsign-input`）填 6 位 OTP → 点 `security_otp_confirm_btn`（`button.ds-captcha-block__footer`，`确定`）。 |
| **State 2：合同预览** | `.happy-sign-page-list-wrapper` | 17 页有序图片列表（0 `<canvas>`，0 `<iframe>`）+ 页码 `contract_page_indicator`。点底部可见 `contract_sign_btn`（`签署`）触发自动选章提示（`已为您自动选择签章`，无需手动拖章）并弹出 State 3。 |
| **State 3：意愿认证弹窗** | `.letsign-modal.ds-captcha-next__wrapper` | `intent_agreement_notice`（`.ds-captcha-next__marked-title`）是**纯静态提示文字、无复选框**（切勿强找 checkbox 报错）。点 `intent_otp_send_btn` → 向 `intent_otp_input` 填**第二条独立 6 位短信 OTP** → 点 `intent_modal_confirm_btn`（`确定`）。 |
| **State 4：签署确认与自动回跳** | `.letsign-modal-content-inner-no-footer` | 约 2.8s 签署中提示 → 约 6.6s 显示 `signing_result_container`（`签署成功`）→ 约 8.7s 自动回跳来源平台（如 `/main/writer/short-sign`），核验 `sign_status === 5`（`已签约`）。 |

## 关键消歧坑
- **离屏抽屉 `申请印章` 冲突**：右侧隐藏抽屉含同名主按钮 `button.letsign-btn.letsign-btn-type-primary`（文案 `申请印章`），**严禁**裸查 `.letsign-btn-type-primary`；必须使用 `contract_sign_btn`（`role_name` 精确匹配 `签署` + 可见性过滤，并带 `rejected[]` 屏蔽 `申请印章`）。
- **两阶段 OTP 输入框同名冲突**：State 1（`letsign-input-size-md`）与 State 3（`letsign-input-size-lg`）均使用 `placeholder="数字验证码"`、`maxlength="6"`；始终使用按容器限定的 `security_otp_input` 与 `intent_otp_input`。
