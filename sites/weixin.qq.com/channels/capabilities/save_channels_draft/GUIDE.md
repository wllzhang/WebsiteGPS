# Save WeChat Channels Draft (`weixin.qq.com/channels`)

## Shadow DOM Traversal (`wujie-app`)
- Channels mounts its micro-frontend inside **`<wujie-app>` open `shadowRoot`**. Always rely on `root_hint: "shadow:wujie-app"` through `dom_radar.js` rather than flat `document.querySelector`.
- For image carousel uploads (`finderNewLifeCreate`), click `.ant-upload-drag-container` via file-chooser fallback if `input[type="file"]` is nested deep inside shadow DOM.

## Constraints & Quirks
- **Short title**: `<= 16` chars in video mode; `<= 22` chars in native image-carousel mode.
- **Topics**: pick a live dropdown suggestion after typing `#keyword`, or press `Space` to convert it into `<span class="hl topic" data-type="topic">`.
- **Save Draft**: click the enabled `<button>` `保存草稿` (not the outer popover wrapper) and verify `已保存` or `/platform/post/draftListManager`.
