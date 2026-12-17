# QQ Mail Web (`qq.com/mail`)

## 通用坑与鉴权
- **顶层 Hash-SPA 架构**：`https://wx.mail.qq.com/home/index` 为纯顶层 SPA（0 iframe，0 Shadow DOM）；查询参数 `?sid=...` 为易变会话参数，日志与路由匹配应脱敏/忽略。
- **鉴权跳转**：未登录跳转至 `mail.qq.com`、`ssl.ptlogin2.qq.com`、`xui.ptlogin2.qq.com` 或同域 `/cgi-bin/loginpage`、`/cgi-bin/login`、`/ptlogin`（`AUTH_REQUIRED`, exit 77）。
- **发件人身份核验**：编辑与上传前先比对 `shell_user_email_anchor`（`.xmail-cmp-profile-btn .profile-user-info span.user-email`）与页脚 `compose_sender_selector`（`.mail-compose-footer .xmail-cmp-sender-selector`）。

## 收件箱只读列表 (`home`)
- **严格只读防改 `\Seen`**：只读扫描收件箱时，仅读取列表行 `inbox_list_row`（`.mail-list-page-item[data-mailid]`）上的发件人（`.mail-sender .senders-list`）、未读标记（`.mail-unread`）、时间行（`.single-line` 末行）与正文摘要，**严禁点击进入单封邮件详情**，避免触发服务器已读状态变更。
- **过滤聚合广告行**：列表顶部常混入聚合广告文件夹行，其 `data-mailid` 以 `CAD000_` 开头，提取收件箱邮件时须直接跳过。
- **未登录扫码页判定**：若页面正文出现 `扫码登录` / `QQ扫码` / `微信扫码` / `登录QQ邮箱` 且 DOM 中无 `.mail-list-page-item`，须立刻抛出 `AUTH_REQUIRED`（exit 77）熔断，不重试。

## 写信、超大附件与草稿 (`compose`, `drafts_list`)
- **无独立「存草稿」文字按钮**：
  - 写信工具栏没有 `存草稿` / `保存草稿` 文字按钮；草稿后台自动保存，在 `compose_save_tips_status`（`.mail-compose-save-tips`）显示 `上次保存 HH:MM` 且 Hash 路由追加 `?mailid=<id>`。
  - 显式保存并退出是右上角纯图标按钮 `compose_save_and_close_btn`（`.mail-compose-header .xmail-ui-btn.close-btn`，悬停提示 `保存并关闭`）。
- **收件人聚焦挂载与 Chip 提交**：
  - `compose_to_input`（`.receiver-editor input.cmp-account-input`）仅在点击 `compose_to_container`（`.receiver-editor`）获焦（`.cmp-accounts-focus`）后才挂载。
  - 推荐流程：点 `.receiver-editor` → 受控填邮箱 → 按 `Escape`（关自动补全）→ 按 `Enter` 生成 `.xmail-cmp-accounts-editor-account-btn` chip（`compose_to_chip`）；避免逐字符合成按键导致中途失焦。抄送/密送按需点 `compose_cc_toggle_btn` / `compose_bcc_toggle_btn` 展开。
- **正文编辑器**：`compose_body_editor`（`div.xmail-cmp-editor-content.mail-content-editor-inner[contenteditable="true"]`）为顶层原生 `contenteditable`。
- **宽/窄视口 `超大附件` 工具栏折叠坑**：
  - 视口宽度 `>= 820px` 时，`compose_large_attach_btn`（`超大附件`）与 `compose_send_settings_btn`（`发信设置`）直接可见。
  - 视口 `<= 720px` 时，二者折叠进 `compose_toolbar_more_btn_narrow`（`更多`）：须点 `更多` → `.xmail-ui-popup` 内点 `compose_more_popup_large_attach_item`（`超大附件`）→ 点 `compose_large_attach_local_upload_item`（`本地上传`）并配合 `waitForFileChooser()`。
- **普通附件 vs 超大附件（云盘中转站）与文件名分裂 DOM**：
  - **普通附件**：`compose_normal_attach_input`（`input.attach-file-input[type="file"]`）常驻在 `.mail-compose-attaches-wrap`，可直接 `setInputFiles` 无需开文件对话框。
  - **超大附件**：走 `超大附件` → `.xmail-ui-popup`（含 `本地上传` / `拖拽上传` / `从「文件云盘」中选择` 与容量 `文件云盘：<used>/<total>`）→ `本地上传` + `waitForFileChooser()`。
  - **上传完成核验与文件名拼接**：两类附件均渲染 `.mail-compose-attach-card.attach-card-success`；由于文件名主体（`.attach-name`）与扩展名（`.attach-suffix`）分属两个兄弟 `<div>`，`innerText` 会在中间插空格，比对前须去除空白。超大附件在 `.attach-size` 中带保留天数（如 `(<size>, 30天)`），普通附件仅显示 `(<size>)`。
- **草稿箱验收与发送**：
  - 左侧栏 `data-sidebar-dir-id="4"`（`sidebar_drafts_nav`）直达 `#/list/4`（`drafts_list`），可核验 `.mail-list-page-item` 或勾选 `.xmail-ui-checkbox` + `drafts_toolbar_delete_btn`（`删除草稿`）清理；注意窄视口（如 `854×437`）下 `删除草稿` 会折叠进工具栏 `更多`（`.ui-toolbar-ellipsis-more-item .xmail-ui-btn` → `.xmail-ui-popup .xmail-ui-panel-item`「删除草稿」→ 确认弹窗「删除」）。
  - 发送按钮为 `send_btn`（`.mail-compose-header .xmail-ui-btn.ui-btn-them-blue-lighten`，`发送`）；若提交后结果不确定，严禁盲目重发，先查草稿箱/已发送。
