# Save WeChat Channels Draft (`weixin.qq.com/channels`)

## Same-Host Login Gate (`AUTH_REQUIRED`)
- When the Channels session expires, `/platform/post/create` redirects on the **same host** to `https://channels.weixin.qq.com/login.html` (`site.json` declares `auth_redirect_paths: ["/login.html"]`, causing `websitegps match` to return `AUTH_REQUIRED` / exit `77`).
- On `/login.html`, `<wujie-app>` is **not** mounted; the top-level document renders `.top-area.sticky` (navigation header) and `.login-view` / `.login-qrcode-wrap.dark` ("登录视频号助手" QR code panel). Pause safely for manual WeChat QR scan rather than attempting bypass or querying `wujie-app` locators.
- Status remains `draft` (`verify_count: 0`) until a live logged-in replay verifies the inner `wujie-app` editor and cover/draft workflow.

## Shadow DOM Traversal (`wujie-app`)
- Channels mounts its micro-frontend inside **`<wujie-app>` open `shadowRoot`**. Always rely on `root_hint: "shadow:wujie-app"` through `dom_radar.js` rather than flat `document.querySelector`.
- For image carousel uploads (`finderNewLifeCreate`), click `.ant-upload-drag-container` via file-chooser fallback if `input[type="file"]` is nested deep inside shadow DOM.

## Constraints & Quirks
- **Short title**: `<= 16` chars in video mode; `<= 22` chars in native image-carousel mode.
- **Topics**: pick a live dropdown suggestion after typing `#keyword`, or press `Space` to convert it into `<span class="hl topic" data-type="topic">`.
- **Save Draft**: click the enabled `<button>` `保存草稿` (not the outer popover wrapper) and verify `已保存` or `/platform/post/draftListManager`.
