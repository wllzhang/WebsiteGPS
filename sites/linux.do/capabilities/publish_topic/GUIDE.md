# Publish or Draft LINUX DO Topic (`linux.do`)

## Available Exits (`modes`)
- **`draft`**: open `#create-topic`, populate category/tags/title/body/images, then click `save_and_close_btn` (`#reply-control button.toggle-save-and-close`) to persist the Discourse server draft.
- **`ready_handoff`**: populate all fields and uploaded `upload://` media links inside `#reply-control` and leave the composer open for user review.
- **`submit`**: click `submit_topic_btn` (`#reply-control .submit-panel button.btn-primary.create`; `consequentialHint: true`, caller-driven).

## Operational Caveats
- **ProseMirror RTE vs Markdown**: LINUX DO defaults to Discourse's ProseMirror rich-text editor (`div.ProseMirror.d-editor-input`). For verbatim Markdown formatting (e.g. structured headers, lists, or template declarations), click `editor_mode_switch` (`button.composer-toggle-switch`) when `--rte` is active to switch to `textarea.d-editor-input`.
- **Dependent Tag Ordering**: Special community tags such as `开源推广` require selecting at least one base tag-group tag (e.g. `人工智能`, `软件开发`) first; Discourse blocks selecting dependent tags until a required parent-group tag is present.
- **Image Uploads**: Set files directly on `#reply-control input#file-uploader` and wait for Discourse to insert `![...](upload://...)` into the editor before finalizing body text.
- **SelectKit Dropdowns**: Close `.mini-tag-chooser` via `Escape` or toggling `summary.select-kit-header` before clicking `#reply-title`, because the open dropdown intercepts clicks inside the composer dialog.
