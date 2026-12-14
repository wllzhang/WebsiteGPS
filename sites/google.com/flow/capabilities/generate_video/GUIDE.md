# Generate Video (`google.com/flow`)

## Overview
Generates videos on `project_canvas` using Video -> Frames (`Start`/`End` frame transitions) or Video -> Ingredients (reference-guided video), then verifies the resulting tile on the canvas grid or opens it into `asset_edit`.

## Live DOM Workflow & Drift Notes
1. **Flow Agent Dismissal & Settings Popover (`settings_btn`)**:
   - If `inspect_project` reports `flow_agent_open: true`, dismiss `flow-agent-panel` via `flow_agent_panel_close_btn`; if `flow_agent_enabled: true`, toggle `flow_agent_toggle_btn` OFF so manual `settings_btn` controls appear.
   - Switch to `settings_mode_video_toggle` (`Video`).
   - Choose sub-mode:
     - `settings_video_submode_frames` (`Frames`) -> replaces prompt-box `+` (`add_media_btn`) with `start_frame_slot`, `swap_frames_btn`, and `end_frame_slot`.
     - `settings_video_submode_ingredients` (`Ingredients`) -> shows prompt-box `add_media_btn` (`Add ingredients to the prompt box`).
   - Choose inline aspect ratio radio (`settings_video_aspect_16_9` or `settings_video_aspect_9_16`), model (`settings_model_selector_btn`, e.g. `Omni 1.2 Flash` / `Veo 3.1 - Lite`), resolution (`settings_video_resolution_720p`), duration slider (`settings_video_length_slider`), and batch count (`settings_output_count_x1`).
   - **Duration Slider Mapping (CRITICAL)**: `settings_video_length_slider` (`min="0"`, `max="12"`) uses a **0-indexed step offset from 3 seconds** (`slider_value = duration_seconds - 3`, e.g. `value="3"` = `6s` at 18 credits, `value="6"` = `9s` at 27 credits, `value="12"` = `15s` at 60 credits). Always confirm `duration_seconds` and `credit_cost` via `inspect_project` after setting the slider via `setControlledValue`.
   - **Mandatory Credit Check**: While Settings is open, read `credit_preview` (`.cdk-overlay-pane span.credit-cost-label`, e.g. `"Generating will use 18 credits"`). Abort or escalate to user if cost exceeds `max_credits`.
2. **Attaching Frames or Ingredients**:
   - Click `start_frame_slot` / `end_frame_slot` (Frames mode) or `add_media_btn` (Ingredients mode) to open the Asset Picker popover.
   - Arm native file chooser interception before clicking `upload_media_btn` (`flow-add-menu-popover-content button.sidebar-upload-btn`, NO `aria-label` and NO static `<input type="file">`), or choose an existing item from `asset_picker_listbox` and click `add_to_prompt_btn`.
   - **First-Upload Rights Consent Modal**: Uploading a start/end frame or ingredient image on a fresh session may trigger a one-time `"Rights to use this image"` modal (`overlays.upload_rights_consent_modal`). Confirm via `upload_rights_agree_btn` (`I agree` / `我同意`) only when the user owns/has authorized rights to the media; otherwise pause for user confirmation or cancel via `upload_rights_cancel_btn`. Wait for the upload to complete and attach to the frame slot.
3. **Prompt & Submit**:
   - Fill `prompt_input` (`flow-prompt-box div.ProseMirror[role='textbox']`) via `fillRichParagraphs` (`execCommand('insertText')`) or native paste so ProseMirror enables `generate_btn`.
   - `generate_btn` is optional in `slots.optional` and requires a native pointer click (`getViewportRect(el)` `{ x, y }`): stop in `ready_handoff` or proceed to `submit` as instructed by the caller.
4. **Video Detection Drift & Async Hydration (CRITICAL)**:
   - On `project_canvas`, generated videos do **NOT** render as `<video>` tags or `<a href*="/edit/">` links!
   - Instead, each video tile renders as `flow-video-tile img.thumbnail` (`alt="Generated video thumbnail"`) overlaid with `generated_video_play_icon` (`flow-video-tile mat-icon` text `play_circle`).
   - Clicking a video tile navigates via Angular router to `asset_edit` (`/project/:project_id/edit/:edit_id`), where `<video class="video-canvas video-element">` mounts **before** Angular asynchronously hydrates its signed `src` URL on `https://flow-content.google/video/<uuid>` (wait until `inspect_project` reports `active_video.video_ready === true` before downloading).

## Guardrails & Risk Control
- **No Blind Retry**: Paid generative action (`retry_policy: "never"`, `max_retries: 0`). On post-click network/timeout ambiguity, emit `outcome: "unknown"` and inspect the canvas grid before any retry.
- **Auth / Risk Walls**: Halt immediately with `AUTH_REQUIRED` on `accounts.google.com` or `SECURITY_BLOCK` on `/sorry` / CAPTCHA / unusual-activity prompts.

## Honest Verification Scope
- Promoted to **`status: "verified"` (`verify_count: 1`)** after live zero-recovery audit (`window.__gps.audit(..., { selfHeal: false })`, `30/30` primary exact on `project_canvas` and `11/11` on `asset_edit`) covering Video Settings (`videocam 视频`, `crop_free 帧`, `chrome_extension 素材`, 16:9/9:16, model picker, 720p, duration slider, live `credit_preview` e.g. `生成将消耗 18 个点数`), Start/End/Swap frame slots (`开始` / `交换第一帧和最后一帧` / `结束`), Asset Picker, grid video tiles, and `asset_edit` video player up to `ready_handoff` / `credit_budget_guard` checkpoint.
- **Zero Credits Spent**: Terminal `generate_btn` was audited live in `slots.optional` and intentionally NOT clicked during verification (`consequentialHint: true`; caller decides between `ready_handoff`, `checkpoint`, and `submit`).
