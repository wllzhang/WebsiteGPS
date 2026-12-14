# Compose or Send Gmail Message (`google.com/mail`)

## Available Exits (`modes`)
- **`draft`**: fill To, Subject, Body, and optional attachments, then wait for Gmail's auto-saved `Draft saved` indicator.
- **`ready_handoff`**: keep the Compose modal open for user review.
- **`submit`**: click `send_btn` (`Send` / `发送` / `送信`; `consequentialHint: true`, caller-driven).

## Operational Caveats
- Parameterized by `/mail/u/:account_index/` so multiple signed-in Google accounts stay isolated.
- Confirm attachment upload chips complete with zero active progress bars before closing or sending.
