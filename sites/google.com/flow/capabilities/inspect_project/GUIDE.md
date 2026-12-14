# Inspect Project (`google.com/flow`)

## Overview
Read-only, zero-credit DOM inspection capability (`runner.js` -> `inspectProject`) supporting both `project_canvas` and `asset_edit`.

## What It Extracts
- **Route Identity**: `page_kind` (`"project_canvas"` or `"asset_edit"`), `project_id`, and `edit_id` parsed from `location.pathname` across both `flow.google.com` and `labs.google/fx/.../tools/flow/...`.
- **Settings, Flow Agent State & Live Credit Preview**:
  - `flow_agent_open` (`true` when `flow-agent-panel` is mounted open and unmounts `flow-prompt-box`) and `flow_agent_enabled` (`true` when Flow Agent panel is open or `button.switch.checked` is toggled on, hiding manual settings).
  - `settings_summary` from `flow-prompt-box button.settings-trigger-button` and parsed `duration_seconds` (e.g. `6` from `视频 · 720p · 6 秒` or `00:06:00`).
  - `credit_preview_text` and parsed integer `credit_cost` from `.cdk-overlay-pane span.credit-cost-label` (non-null whenever the Settings popover is open; parses both English `N credits` and CJK `N 个点数` / `积分` / `クレジット` / `ポイント`).
- **Project Grid Assets (`project_canvas`)**:
  - Enumerates `flow-image-tile img.image` (`kind: "image"`) and `flow-video-tile img.thumbnail` (`kind: "video"`, plus `has_play_icon` via `mat-icon` text `play_circle`).
  - Captures `data-media-id`, `thumbnail_src`, `alt`, cleaned `title`, `is_generated` (`true` when `redo` icon / play overlay distinguishes generated outputs from uploaded reference files), `progress_pct`, `natural_width`, `natural_height`, and any `/edit/` anchor `href` if present (note: Flow's virtualized Angular grid typically routes clicks programmatically without static `<a>` tags, while older/list layouts may expose `a[href*="/edit/"]`).
- **Active Video & Upscale Options (`asset_edit`)**:
  - Extracts `video.video-canvas` `src`/`currentSrc` + `video_ready` boolean (guarding against Angular async `src` hydration), `download_entry` (`"toolbar"` when `download_btn` is rendered directly in `flow-editor-header`, `"overflow"` when collapsed behind narrow-viewport `more_options_btn`, or `"none"`), `duration_label` + `duration_seconds`, `flow-expandable-prompt .prompt-text` (preferred over `.expandable-prompt-container` to exclude `.prompt-actions` icon ligatures), and any visible Download/Upscale `role="menuitem"` labels (including live credit hints like `4K Upscaled · 50 credits` or `4K 已高清重塑 · 消耗 50 个点数`).

## Error Semantics
- Returns `AUTH_REQUIRED` on `accounts.google.com`.
- Returns `SECURITY_BLOCK` on `/sorry` or CAPTCHA / `unusual traffic` / `unusual activity` (`异常活动` / `异常流量`) walls.
- Returns `EMPTY_RESULT` if neither `project_canvas` nor `asset_edit` DOM markers are mounted.

## Honest Verification Scope
- Promoted to **`status: "verified"` (`verify_count: 1`)** via live zero-recovery replay (`selfHeal: false`, 0 credits spent) across both `project_canvas` (closed canvas + Image/Video Settings popovers returning `credit_cost: 0` / `18` and real grid assets) and `asset_edit` (video player, duration, clean `.prompt-text`, and Download/Upscale menu with parsed `credits: 50`).
