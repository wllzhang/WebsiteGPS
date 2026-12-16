# WeChat Official Account MP (`weixin.qq.com/mp`)

## 通用坑与鉴权
- **鉴权与临时 `token` 安全红线**：未登录同域跳转 `/cgi-bin/loginpage`（`AUTH_REQUIRED`, exit 77）。登录后的会话 `token` 仅在运行时从 `window.wx` 或 `location.search` 内存读取，**严禁**落盘、进日志或写入任何配置。
- **路由前缀**：`path_prefixes: ["/", "/cgi-bin", "/misc"]` 覆盖首页、图文编辑器、草稿箱与统计页（`/s/*` 为公开文章页）。
- **隐藏 `.weui-desktop-dialog` 与 `.weui-desktop-tips`**：DOM 预挂载多个隐藏弹窗与提示节点，判定弹窗或 `"已保存"` 状态必须校验 `display !== 'none' && rect.inView && rect.width > 0`。
- **`dom_hints`**：通过 `selectors.json#dom_hints` 配置 `weui-desktop-dialog`/`weui-desktop-popover`、`weui-desktop-btn_disabled`、`weui-toast`/`weui-desktop-toast`/`weui-desktop-tips`/`js_tips`。

## 图文编辑与发布 (`mp_home`, `article_editor`, `draft_box`)
- **双 `.ProseMirror` 严格隔离（P0）**：
  - MP v2 同页挂载**两个** `.ProseMirror[contenteditable="true"]`：第 0 个是标题 `#js_title_main .ProseMirror`（`article_title_input`，<=64 字，不可用 `HTMLInputElement.prototype.value` 否则抛 `Illegal invocation`，须用 `CDP Input.insertText` 或 `fillRichParagraphs`），第 1 个是正文 `#ueditor_0 .ProseMirror[contenteditable="true"]`（`article_body_editor`）。
  - **严禁**使用裸 `.ProseMirror[contenteditable="true"]`——会命中标题框把整篇正文贴进标题！
- **首页新开页签 (`target=_blank`)**：在 `mp_home` 点击 `home_new_article_entry`（`文章`）会在新标签页打开 `appmsg_edit_v2`，脚本必须显式切换至新页签再等待双 `.ProseMirror` 挂载。
- **纯浏览器本地传图与富文本 HTML 流程（免 IP 白名单）**：
  1. 必须先 `focus` 正文 `.ProseMirror`（索引 1），再通过 `#js_editor_insertimage input[type='file']`（`toolbar_local_image_file_input`, `multiple=true`）批量上传本地图片至 `mmbiz.qpic.cn`（回填耗时常 >2s，建议轮询上限 `>= 12s`；素材库缩略图 `/300?` 须替换为 `/0?` 原图）。
  2. **Separator 陷阱**：每张插图后附带空 `<img class="ProseMirror-separator">`，采集图片 URL 必须用 `#ueditor_0 .ProseMirror img:not(.ProseMirror-separator)`。
  3. 用真实 `mmbiz.qpic.cn` URL 替换排版 `<section>` HTML，**剥离 `data-local-path` 等本机路径属性**后经剪贴板粘贴进 `#ueditor_0 .ProseMirror`。
- **封面上传与裁剪**：悬停 `#js_cover_area` → 点 `#js_cover_null a.js_imagedialog` / `.js_cover_null_pop a.js_imagedialog`（`从图片库选择`；位于 CSS `:hover` 浮层，未悬停时矩形为 `0×0`，可直接 DOM `.click()`）→ 用 `.weui-desktop-dialog_img-picker input[type='file']` 上传或选 `.weui-desktop-img-picker__img-thumb` → `下一步` → `.cover-edit-dialog` 内点 `确认`。
- **原创声明与 `js_reward_switch` 默认开启坑**：
  - 入口为 `<div class="js_unset_original_title">`（非 `<button>`）。
  - 弹窗 `.claim__original-dialog` 内：**① 切勿点协议 `<label>` 中心**（会点到嵌套 `<a>` 弹新标签页，须直点复选框）；**② 致命默认坑：`#js_reward_switch`（赞赏开关）默认 ON**，未开通赞赏的账号若不关闭会拦截提交，点击 `确定` 前务必显式关闭 `js_reward_switch`。
- **摘要、留言与 AI 声明**：填 `#js_description`（<=120 字），按需查 `#js_comment_and_fansmsg_area input.weui-desktop-switch__input`（默认开）与 `#js_claim_source_area`。
- **定时发表与 `群发通知` 联动陷阱（CRITICAL）**：
  1. 必须先 `save_draft_btn`（保存草稿），再点 `#js_send button.mass_send`（`publish_btn`）开 `overlays.publish_settings_modal`。
  2. 打开 **`定时发表`**（`schedule_publish_switch`, `switches[1]`）时，微信后台会**自动把 `群发通知`（`mass_notify_switch`, `switches[0]`）联动翻开为 ON**！若要求不群发，点弹窗 `发表`（`publish_modal_submit_btn`）前必须硬断言 `switches[0].checked === false && switches[1].checked === true`。
  3. 二次确认弹窗（`overlays.publish_secondary_confirm_modal`）：核对文案含 **`未开启群发通知`** 后再点 **`继续发表`**（`publish_continue_btn`）。
- **管理员微信扫码检查点与 Canvas 导出二维码 (`overlays.admin_verify_qr_modal`)**：
  - 点击 `继续发表` 后弹出 `div.dialog_wrp`（标题 `微信验证`，含 `img[src*="safeqrcode"]`），立刻暂停交由人工扫码。
  - 若后台标签页节流导致截图超时或需远程转发扫码，直接在页内把 `img[src*="safeqrcode"]` 绘入 `<canvas>` 导出 `toDataURL('image/png')`（零截图超时风险）。
- **验收**：草稿须核对可见的 `"已保存"` / `"HH:MM已保存"`、URL 转为 `appmsgid=<ID>` 及草稿箱（`/cgi-bin/appmsg?type=77&action=list_card`）卡片；定时发表扫码完成后自动回跳 `/cgi-bin/home` 并显示 `明天 HH:MM 未开启群发通知`。

## 数据巡检 (`mp_home`, `appmsg_analysis`)
- **同源只读 JSON 接口**（内存附带 `token`）：
  - `GET /cgi-bin/home`（`action`, `ajax=1`, `f=json`, `lang=zh_CN`；实测 `action=get_home_data` 返回 `ret: 200009`，须以 DOM 提取兜底）
  - `GET /cgi-bin/appmsgpublish`（`ajax=1`, `begin`, `count`, `f=json`）
  - `GET /cgi-bin/mppromotionorder`（`action`, `ajax=1`, `f=json`；首页已无 `内容助推` 按钮且 `action=list` 返回 `ret: 200009`，须以 DOM 提取为主）
  - `GET /misc/appmsganalysis` & `GET /misc/datacubequery` — 趋势与渠道分布（`搜一搜`/`公众号消息`/`公众号主页`/`推荐`/`其它`）。
