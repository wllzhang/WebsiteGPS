# Save Bilibili Video Draft (`bilibili.com/member`)

## Pre-Flight & Quirks
- **Real Session Pre-Check**: before uploading large video files, verify `https://api.bilibili.com/x/web-interface/nav` (`credentials: "include"`) returns `isLogin: true` to avoid wasting bandwidth on expired sessions.
- **Dual Covers (4:3 + 16:9)**: verify `#editor_4_3` and `#editor_16_9` active state and click **`不同步`** when prompted so the 4:3 cover never overwrites the 16:9 cover.
- **Tags (`<= 10`)**: clear stale `.label-item-v2-container` tags first, then insert each tag with `Enter` and verify the rendered chip.
- **Ready Handoff**: after clicking `存草稿`, navigate to `?group=draft`, hover the draft row to reveal `<a class="bcc-cmadc-btn edit">`, and reopen for user review before `立即投稿`.
