# Upscale Video (`google.com/flow`)

## Overview
Triggers 1080p or 4K video upscaling from the dedicated `asset_edit` page (`/project/:project_id/edit/:edit_id`).

## Confirmed Live DOM Layout
- **Distinct Route**: Navigating from a `project_canvas` video tile opens `flow-editor-dispatcher > flow-scene-builder` on `/project/:project_id/edit/:edit_id`, where `video_player` (`flow-scene-editor-canvas video.video-canvas`) streams the source clip (signed URLs on `https://flow-content.google/video/<uuid>`).
- **No Standalone Upscale Toolbar Button**: Upscaling lives strictly inside the `download_btn` (`button[aria-label="Download media"]`) dropdown menu alongside original/GIF downloads:
  - `download_gif_270p_item` (`270p Animated GIF`)
  - `download_720p_original_item` (`720p Original size`)
  - `upscale_1080p_menu_item` (`1080p Upscaled`)
  - `upscale_4k_menu_item` (`4K Upscaled · 50 credits`)

## Workflow & Guardrails
1. Confirm `video_player` is mounted and ready (`wait_ready`).
2. Click `download_btn` (`Download media` / `下载媒体内容`) to mount the CDK menu overlay.
3. Read the live text of `upscale_4k_menu_item` (`4K Upscaled · 50 credits` / `4K 已高清重塑 · 消耗 50 个点数`) or `upscale_1080p_menu_item` (`1080p Upscaled` / `1080p 已高清重塑`) and verify its credit cost against `max_credits`.
4. Stop in `ready_handoff` if caller/user requested pre-click confirmation, or click the chosen menu item in `submit` mode.
5. **No Blind Retry**: `retry_policy: "never"`, `max_retries: 0`. If post-click state is indeterminate, return `outcome: "unknown"` rather than re-clicking a paid upscale menu item.

## Honest Verification Scope
- Promoted to **`status: "verified"` (`verify_count: 1`)** after live zero-recovery audit (`window.__gps.audit(..., { selfHeal: false })`, `11/11` primary exact on `asset_edit`) verifying `video_player`, `download_btn`, all 4 live Download/Upscale menu items (`270p GIF 动画`, `720p 原始尺寸`, `1080p 已高清重塑`, `4K 已高清重塑 · 消耗 50 个点数`), `duration_timecode_label`, and `back_to_project_btn` up to `ready_handoff` / `credit_budget_guard` checkpoint.
- **Zero Credits Spent**: `upscale_1080p_menu_item`, `upscale_4k_menu_item`, and download items were observed live in the open menu and intentionally NOT clicked during verification (`consequentialHint: true`).
