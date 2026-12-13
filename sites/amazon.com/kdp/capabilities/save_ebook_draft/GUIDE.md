# Save Amazon KDP eBook Draft (`amazon.com/kdp`)

## Workflow & Idempotency
- Always check Bookshelf or pass `draft_id` when resuming an existing manuscript to prevent duplicate KDP entries (`retry_policy: "check_first"`).
- Default mode is **`draft`** (`consequentialHint: true`); stop before clicking `Publish Your Kindle eBook` unless explicitly authorized.
- KDP supports up to `7` search keywords and requires an explicit Yes/No selection on Generative AI disclosure during the Content step.
