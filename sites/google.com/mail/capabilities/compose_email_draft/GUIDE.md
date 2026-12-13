# Compose Gmail Draft (`google.com/mail`)

## Workflow & Safe Default
- Navigate to `https://mail.google.com/mail/u/<account_index>/`.
- Click `compose_btn` (`Compose` / `写邮件`), fill `to_input`, `subject_input`, `body_textbox`, and upload any `attachments`.
- Verify every attachment chip finishes uploading before waiting for the `Draft saved` indicator.
- Default endpoint is **`draft`** (`consequentialHint: true`); never click Send without explicit user confirmation.
