# Generate Image (`google.com/flow`)

## Strategy Ladder
1. **`page_fetch`**: same-origin direct fast path for text-only prompts across 14 native ratios (`16:9`, `9:16`, `1:1`, `4:3`, `3:4`, `2:3`, `3:2`, `4:5`, `5:4`, `21:9`, `1:4`, `4:1`, `1:8`, `8:1`).
2. **`slot_workflow`**: UI fallback automatically used when `refs` (`<= 10`) are attached or direct transport is unavailable.

## Guardrails & Risk Control
- **Strict Non-Concurrency**: never drive the same Google Flow session concurrently from two clients.
- **Credit Budget Guard**: always inspect the live UI credit preview against `max_credits` before clicking Generate.
- **Zero Auto-Retry Redlines**: on Sign-In (`accounts.google.com`), 2FA, CAPTCHA, unusual activity, or zero balance, halt immediately (`SECURITY_BLOCK` / `AUTH_REQUIRED`) with `max_retries: 0`.
