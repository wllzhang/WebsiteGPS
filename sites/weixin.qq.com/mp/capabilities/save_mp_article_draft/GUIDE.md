# Save WeChat MP Article Draft (`weixin.qq.com/mp`)

## Endpoints (`modes`)
- **`draft`** *(safe default)*: fills title/body, declares Original (`声明原创`), verifies Comments ON, optionally sets AI disclosure (`#js_claim_source_area` → `内容由AI生成`), and clicks **`保存为草稿`**.
- **`ready_handoff`**: after saving draft, opens the Publish Settings modal, turns OFF `群发通知` (unless explicitly enabled), fills `schedule_time`, and **stops before the final Publish confirmation button** for human review.

## Quirks & Safety
- Never click final `群发` / `发表` automatically (`consequentialHint: true`, `retry_policy: "check_first"`).
- Always inspect `.weui-desktop-tips` via `probeFloatingFeedback()` with `exclude_editable: true`.
