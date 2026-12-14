# Generate Image (`google.com/flow`)

## Overview
Drives image generation on `project_canvas` (`flow.google.com/project/:project_id` or `labs.google/fx/.../tools/flow/project/:project_id`) via `slot_workflow` (or caller-managed same-origin direct transport for text-only runs).

## Live DOM Workflow & Drift Notes
1. **Prompt Bar & Flow Agent Dismissal**:
   - If the project opens with the Flow Agent side panel open (`inspect_project` -> `flow_agent_open: true`), `flow-prompt-box` is unmounted; click `flow_agent_panel_close_btn` (`right_panel_close`) first.
   - If `flow_agent_enabled: true` (`flow_agent_toggle_btn` has class `checked`), toggle `flow_agent_toggle_btn` OFF before opening manual `settings_btn` (otherwise `settings_summary` stays empty and manual model/ratio controls are hidden).
2. **Settings Popover (`settings_btn`)**:
   - Select `settings_mode_image_toggle` (`Image`).
   - Aspect ratio in Image mode is a **dropdown menu trigger** (`settings_image_aspect_dropdown_btn` -> `.cdk-overlay-pane button.aspect-ratio-menu-trigger`) exposing 14 `role="menuitemradio"` options (`8:1`, `4:1`, `21:9`, `16:9`, `3:2`, `4:3`, `5:4`, `1:8`, `1:4`, `9:16`, `2:3`, `3:4`, `4:5`, `1:1`), unlike Video mode's inline radio buttons.
   - Configure model (`settings_model_selector_btn`), resolution (`settings_image_resolution_2k` for `1k`/`2k`), Thinking level (`settings_image_thinking_high`), and batch count (`settings_output_count_x1`).
   - **Credit Preview**: `credit_preview` (`.cdk-overlay-pane span.credit-cost-label`) is ONLY mounted while the Settings popover is open; inspect it against `max_credits` before closing Settings.
3. **Reference Ingredients (`refs`, max 10)**:
   - Click prompt-box `add_media_btn` (`Add ingredients to the prompt box`), distinct from top-right `header_add_media_menu_btn` (`Add media menu`).
   - **No Static `<input type="file">`**: Google Flow creates the native file chooser dynamically when clicking `upload_media_btn` (`flow-add-menu-popover-content button.sidebar-upload-btn`, which has NO `aria-label` attribute). Arm your browser's file-chooser listener before clicking `upload_media_btn`, or select an existing project asset in `asset_picker_listbox` and click `add_to_prompt_btn`.
   - **First-Upload Rights Consent Modal**: On a fresh account/session, uploading an image for the first time may open a one-time CDK dialog titled `"Rights to use this image"` (`overlays.upload_rights_consent_modal`). Confirm via `upload_rights_agree_btn` (`I agree` / `我同意`) only when the user owns/has authorized rights to the uploaded reference image; otherwise pause for user confirmation or cancel via `upload_rights_cancel_btn`. Wait for the tile to finish uploading before proceeding.
4. **Prompt & Submission**:
   - Fill `prompt_input` via `fillRichParagraphs` (uses `execCommand('insertText')` on ProseMirror so Angular form state enables `generate_btn`) or native keyboard paste.
   - `generate_btn` (`flow-prompt-box button.generate-icon-button[type='submit']`) stays disabled (`mat-mdc-button-disabled`) while `prompt_input` is empty, and requires a real pointer click (`getViewportRect(el)` `{ x, y }` -> native click) rather than synthetic `el.click()`. Caller chooses `ready_handoff` (stop before click) or `submit`.
5. **Verification**: Watch for a new `generated_image_card` (`flow-image-tile img.image[data-media-id]`) with `is_generated: true` and `natural_width > 0` via `inspect_project` (avoid matching raw unseen `media_id` alone, because Flow's virtualized grid recycles older uploaded tiles on scroll and uploaded reference images share the same `alt` text as generated images).

## Guardrails & Risk Control
- **Strict Non-Concurrency**: never drive the same Google Flow session concurrently from two clients.
- **Credit Budget Guard**: always compare live `credit_preview` against `max_credits` before submitting.
- **Zero Auto-Retry Redlines**: on Sign-In (`accounts.google.com`), 2FA, `/sorry`, CAPTCHA, unusual activity, or zero balance, halt immediately (`SECURITY_BLOCK` / `AUTH_REQUIRED`) with `retry_policy: "never"` and `max_retries: 0`. On indeterminate post-dispatch errors or timeouts after clicking `generate_btn`, emit `outcome: "unknown"` and inspect the canvas grid before any retry.

## Honest Verification Scope
- Promoted to **`status: "verified"` (`verify_count: 1`)** after live zero-recovery audit (`window.__gps.audit(..., { selfHeal: false })`, `30/30` primary exact on `project_canvas`) covering prompt bar, Image Settings popover (`image 图片`, 14-ratio dropdown, `2K`, Thinking level, model picker, `x1`, live `credit_preview`), Asset Picker (`在提示框中添加素材`, `upload_media_btn`, `asset_picker_listbox`, `add_to_prompt_btn`), and grid tiles up to `ready_handoff` / `credit_budget_guard` checkpoint.
- **Zero Credits Spent**: Terminal `generate_btn` was audited live in `slots.optional` and intentionally NOT clicked during verification (`consequentialHint: true`; caller decides between `ready_handoff`, `checkpoint`, and `submit`).
