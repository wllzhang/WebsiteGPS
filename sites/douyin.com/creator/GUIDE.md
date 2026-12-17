# Douyin Creator Center (`douyin.com/creator`)

## 通用坑与鉴权
- **零字节哈希后缀铁律**：抖音创作者页面会产出无数字 6 位混写 CSS-Modules 哈希（如 `*-DIeeiS`, `*-DIbwVi`, `*-EdbKED`, `*-YnxfqW`, `*-pQJmjk`, `*-sfaSzz`）；**严禁**写入选择器，只锚定 `.douyin-creator-master-*`、`.byted-table-cell-head`、属性子串或 `role_name`/`text_bounds`。
- **鉴权跳转**：未登录跳转至 `sso.douyin.com` 或同域 `/login`、`/creator-micro/login`（`AUTH_REQUIRED`, exit 77）。
- **Semi UI `dom_hints`**：通过 `selectors.json#dom_hints` 配置 `semi-modal`/`semi-sidesheet`/`semi-popover`/`semi-portal`、`semi-button-disabled`、`semi-toast`/`semi-notification`。
- **隐藏验证码 iframe 误报坑（P0）**：抖音创作者页面默认预挂载隐藏 `iframe[src*="captcha"]`（`display: none; 0×0`），反风控检测必须校验计算可见性与非零包围盒，否则 100% 误报 `SECURITY_BLOCK`（exit `78`）。

## 视频与图文发布 (`upload_publish`)
- **字数与素材约束**：视频标题 `<= 30` 加权字（原生图文 `?default-tab=3` `<= 20` 字，每个 emoji 算 2 字）；图文最多 18 张静态图（拒绝 `.gif`）。
- **Slate 正文与 `#话题` 逐行铁律（P0）**：
  - `caption_editor`（`data-slate-editor="true"`）最多 5 个 `#话题`。
  - **严禁一次性插入含 `\n` 的多行字符串**，也不要批量 `execCommand('insertParagraph')`——Slate 会丢弃首行后内容。必须按行拆开，逐行 `CDP Input.insertText` + 原生键盘 `Enter`；每个 `#<话题>` 输入后等 `caption_topic_suggest_box`（`div.mention-suggest-mount-dom`）出现再按 `Enter` 绑定成官方蓝色 `[data-mention="#"]` chip，最后回读行数与 chip 数核验。
- **可见性与发布时间控件**：`谁可以看`（`公开`/`好友可见`/`仅自己可见`）与 `立即发布`/`定时发布` 是 `<label>` 包裹 `<input type="checkbox">`（带 `data-checked`），**非** `role="radio"`，用锚定 `text_bounds`（`tag: "label"`）定位。
- **Semi DatePicker 定时发布（防误触左侧栏）**：
  - 选 `publish_schedule_radio` 后填 `schedule_time_input`（`input[placeholder="日期和时间"]`，`YYYY-MM-DD HH:MM`）或操作 `.semi-portal-inner` 弹层（`schedule_time_tab` 切换日历↔时间滚轮）。
  - **严禁点击页面左侧空白（如 `(50, 120)`）失焦**：该区域覆盖左侧导航栏，会静默跳离发布页。一律按 **`Escape`** 关闭 DatePicker。
- **自主声明（无独立「原创声明」开关）**：
  - 点 `<div>` **`请选择自主声明`**（`ai_disclosure_trigger`，非 `<button>`）→ 弹窗 `overlays.ai_disclosure_modal` 选 `<label class="semi-radio">内容由AI生成</label>` → **必须点 `确定`**（`ai_disclosure_confirm_btn`），核验 `ai_disclosure_selected` 变为 `内容由AI生成` 且右侧手机预览显示 `作者声明：内容由AI生成`。
- **双封面工作台 (`横封面4:3` & `竖封面3:4`) 与 688px 矮视口裁切坑（P0）**：
  1. 主表单两个槽位 `cover_horiz_4_3_slot`（`160×120`）与 `cover_vert_3_4_slot`（`90×120`）：直接悬停/点击内部预览 `<img>` 热区（点外层壳或标签文字常不弹窗）。
  2. 新版 `cover_studio_modal`（`.dy-creator-content-modal` / `[role="dialog"]`）内存在 **4 枚 `input[type="file"]`**，其中第 1 枚属于左侧「AI 封面 → 生成参考图」槽位，第 3 枚才是主区域「点击上传文件或拖拽文件到这里」的真实封面上传框；优先点击胶片条右侧 **`+ 上传封面`** 卡片（`cover_modal_upload_trigger`，限定弹窗内）配 `waitForFileChooser()` 上传，或使用收窄 `container.max_depth: 2` 锚定「点击上传文件或拖拽文件到这里」的 `cover_modal_file_input`；**严禁**裸用 `input[type='file'][accept*='image']` 或宽泛 `max_depth: 5` 扫全弹窗（会误中 AI 参考图框导致封面静默保留视频首帧）。
  3. 比例不符时会弹出嵌套裁剪子弹窗（`overlays.cover_crop_submodal`），确认键严格为 **`保存`**（`cover_crop_save_btn`），原比例 `4:3`/`3:4` 跳过此步。
  4. **P0 矮视口 `完成` 裁切（`y ≈ 689px`）**：Windows DPI 缩放下视口高度约 `645–688px`，主确认键 **`完成`**（`cover_modal_finish_btn`）常位于 `y ≈ 689px` 被视口底边截断，原生坐标点击会静默失效！必须先 `scrollIntoView()` 再调 **DOM `btn.click()`**，等弹窗完全关闭（TOS 上传约 1.5–3s）并核验主槽位 `<img>` `src` 变化与 **`封面效果检测通过`**，再独立设置另一张封面。
  5. 首次完成时若未设竖封面，可能弹出 `overlays.cover_vert_upsell_modal`（`暂不设置` / `设置竖封面`）。
- **暂存与发布验证**：
  - 停留在发布页不会自动落草稿；点 **`暂存离开`**（`save_draft_btn`）零二次弹窗直接跳 `/creator-micro/content/upload?enter_from=publish`，通过顶部 `resume_stash_banner`（`你还有上次未发布的视频，是否继续编辑？`）核验，**不在**「内容管理 → 作品」中。
  - 点击 **`发布`**（`publish_btn`）后核验跳转 `creator.douyin.com/creator-micro/content/manage?enter_from=publish` 且出现 **`发布成功`**。

## 数据巡检 (`home`, `content_manage`, `arithmetic_index`)
- **同源只读 JSON 接口**：
  - `GET https://creator.douyin.com/aweme/v1/creator/pc/user/info/` — 身份与登录态（`status_code: 0`）。
  - `GET https://creator.douyin.com/web/api/media/user/info/?device_platform=android` — 昵称、抖音号与粉丝数。
  - `GET https://creator.douyin.com/api/v2/index/get_hot_words` 与 `GET https://creator.douyin.com/api/v2/hot/get_current_hot_topic` — 算数指数热词与热点。
- **DOM 抓取**：`/janus/douyin/creator/pc/work_list` 需要 `a_bogus` 签名，改从 `/creator-micro/content/manage` 读 `article[class*="video-card"]`；`/creator-micro/creator-count/arithmetic-index` 读 `.byted-table-cell-head` 并切换 `关键词`（`role="button"`）。`/creator-micro/home` 已无顶层 `活动广场` 按钮。

## 评论管理 (`comment_manage`)
- **真实入口与重定向**：评论管理入口为 `https://creator.douyin.com/creator-micro/data/following/comment`（旧路径 `/creator-micro/interactive/comment` 会自动重定向至此）。
- **语义定位器**：`select_work_btn`（`role=button[name="选择作品"]`）、`reply_textarea`（`textarea.semi-input-textarea`）、`reply_send_btn`（`role=button[name="发送"]`）；严禁写入 ByteDance 6 位混合大小写哈希类名。
- **同源只读 API 链路（须用加密 `item_id`）**：
  - `GET /aweme/v1/creator/item/list/?cursor=0&count=15&status=0` → 获取作品加密 `item_id`；
  - `GET /aweme/v1/creator/comment/list/?item_id=<enc>&cursor=0&count=20&sort=time` → 获取一级评论列表；
  - `GET /aweme/v1/creator/comment/reply/list/` → 获取二级回复列表。
