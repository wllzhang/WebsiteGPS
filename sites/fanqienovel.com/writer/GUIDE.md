# Fanqie Novel Writer (`fanqienovel.com/writer`)

## 通用坑与鉴权
- **鉴权跳转**：未登录跳转至 `sso.toutiao.com` 或 `passport.fanqienovel.com`（`AUTH_REQUIRED`, exit 77）。
- **Byte / Arco UI `dom_hints`**：通过 `selectors.json#dom_hints` 配置 `aria_hidden_visible_wrappers`（`byte-modal-wrapper` / `byte-drawer-wrapper` / `arco-modal-wrapper` / `arco-drawer-wrapper`），解决字节组件库在可见抽屉/弹窗外层保留 `aria-hidden="true"` 导致纯 W3C 隐身的问题。
- **切勿扫描正文判断报错**：始终用 `window.__gps.probeFloatingFeedback()`（默认排除 `contenteditable`），避免小说正文里出现「失败」「限制」等字样触发误报。
- **头部无 ARIA `<nav>`**：`/main/writer/short-sign` 顶栏是普通 `<div class="muye-header">` / `.muye-header-nav`，依赖 `writer_nav_brand` / `muye_header` 定位。

## 短故事发布 (`publish_short`)
- **先等草稿水合重定向**：进入 `/main/writer/publish-short` 后须等跳转 `/main/writer/publish-short/:draft_id` 并完成初始草稿水合后再填 `story_title_input`，否则延迟到达的空草稿水合会把标题重置为空。
- **正文写入策略 (`fill_strategy: "dom"`)**：`story_body_editor`（`.ProseMirror[contenteditable='true']`）显式声明 `fill_strategy: "dom"`，直接写入 `<p>` 节点，避免 300+ 段长稿触发逐段 `execCommand` `verify_mismatch`。
- **右侧配置栏状态机**：
  - **AI 声明**：点 `.publish_short_config_use_ai` 内的 `ai_yes_radio_label`（`是`）/ `ai_no_radio_label`（`否`）。
  - **分类下拉遮挡坑**：点 `category_select_trigger` 选完 `.publish-short-category-select-item` 后，多选下拉**不会自动关闭且忽略 `Escape`**，会挡住正下方的 `trial_ratio_btn`；必须显式再点 `category_select_trigger` 或空白区关闭并确认 `category_dropdown_popup` 消失。
  - **分类分组面板**：`category_dropdown_popup` 内按 `category_group_label`（`.publish-short-category-select-label`）与 `category_group_list`（`.publish-short-category-select-item-list`）组织 5 维度分类（主分类单选必选 + 4 副维度多选，最多 8 个）。
  - **封面懒加载抽屉（`jpg/jpeg/png`, `<= 5 MB`, 推荐 `600×800` 3:4）**：`cover_file_input` 初始不挂载。顺序：① 点 `cover_config_trigger`（`封面制作`）开 `.byte-drawer-wrapper` → ② 点 `cover_drawer_local_upload_tab`（`本地上传`）→ ③ 上传到 `.byte-drawer-wrapper input[type='file']` → ④ 点可见的 **`确认上传`**（`cover_crop_confirm_upload_btn`，非 `.ai-cover-local-content-btn`）→ ⑤ 点可见且启用的 **`确定`**（`cover_drawer_confirm_done_btn` = `.ai-cover-local-content-btn`，非未激活 `制作封面` 页签的 `完成制作`）→ ⑥ 等抽屉关闭并校验 `cover_preview_img` `complete && naturalWidth > 0`。
  - **试读比例**：正文达标后才启用 `trial_ratio_btn`（`去设置`），选 `trial_payline_selection`（15%–85%，默认 75%）并校验 `trial_pay_badge`。
  - **协议勾选状态机**：新草稿点 `agreement_checkbox_label` 不会直接勾选，会弹出 `短故事发布事项` 弹窗（`overlays.agreement_notice_modal`）；等 `agreement_read_agree_btn`（`我已阅读并同意`）启用后点击，再校验 `agreement_checkbox_input.checked === true`。
- **存草稿与提审验证（提审后不跳 URL）**：
  - **存草稿**：点 `save_draft_btn`（`data-apm-action='core_chain_short_story_save_draft'`），用 `probeFloatingFeedback()` 校验 `成功保存至草稿箱`。
  - **提审**：按钮是 **`下一步`**（`next_step_btn`，非 `发布`）→ 可选检测弹窗（`content_check_basic_btn` / `content_check_continue_btn`）→ `提交确认` 点 `submit_confirm_ok_btn`（`确定`）→ **URL 仍停留在 `/publish-short/:draft_id`**，通过 `overlays.publish_success_modal_overlay`（`.publish-short-success-modal`，`发布成功`）验证。

## 电子签约两阶段流转 (`short_sign` → `letsign.com`)
API 真相源：`GET /api/author/short_article/list/v0/?page_index=:p&page_count=20`（`page_count` 上限 20，超出会报 `code: -100`）。

| `sign_status` | DOM 状态 | 行操作图标（必须按书名锁行并严格区分图标） | 阶段动作 |
| :--- | :--- | :--- | :--- |
| `2` | `可申请签约` | `apply_contract_btn`（`.short-sign-table-action:has(.serial-icon-general_qianyue)`） | Phase 1：点图标 → `.arco-drawer`（`apply_drawer`）点 `确定` → 变 `3` 停在审核等待 |
| `3` | `评估中` | `action_none_evaluating_cell`（`.short-sign-table-action-none`，文本 `-`） | 异步等待编辑评估，无按钮 |
| `4` | `待签约` | `pending_sign_btn`（直接子元素 `svg.serial-icon.serial-icon-general_sign`，兄弟 `div > svg.serial-icon-general_edit` 是修改信息按钮） | Phase 2：点击同标签页直跳 `https://www.letsign.com/v2/open/sign?...`，交由 `letsign.com` 签约 |
| `5` | `已签约` | `signed_contract_download_icon`（`svg.serial-icon-general_download.short-sign-table-action`） | 终态（可下载合同 PDF） |

- **严禁裸查 `.short-sign-table-action`**：多状态共用该类名，`apply_contract_btn` 与 `pending_sign_btn` 均配置了 `rejected[]` 防错点。
- **敏感数据脱敏**：严禁明文打印短信 OTP、`signCode`/`token` 或 `apply_drawer` 预填的作者 PII。

## 爆款榜单与数据巡检 (`inspiration_hot_stories`, `short_data`, `short_income`)
- **同源只读 API**：
  - 热门短故事：`GET /api/author/short_article/douyin_hot_list/v0/?aid=2503&app_name=muye_novel&type=<0|1|2>`（`module: 1` 番茄高热 / `2` 渠道高热）；`type=0` 返回的 `category` 字段需同时兼容数组与分隔符字符串；DOM 兜底 `/main/writer/inspiration?type=3`（`.hot-story-card`、激活分类 `active_category_tab`），进入 `/main/writer/inspiration` 须联动 `runPageEnvCheck(region="cn")` 防风控，DOM 回退前须先执行拟人滚轮触发懒加载并配合 `waitForDomSettle`。
  - 核心总览：`GET /api/author/sa_stats/common/v0/?aid=2503&app_name=muye_novel`；留存漏斗：`GET /api/author/sa_stats/by_date/v0/?aid=2503&app_name=muye_novel&start_date=<ts>&end_date=<ts>`（时间戳须传 **UTC+8 零点秒级**；`click_rate` 在 `(0, 1]` 区间时为小数比例，须 `× 100` 转为百分比）。
  - 作品列表：`GET /api/author/short_article/list/v0/?page_index=<p>&page_count=20`（`page_count <= 20`；标题优先取 `multi_title[0]`）。
  - 稿费统计：`GET /api/author/sa_income/book_monthly/v0/`（时间戳须传 **UTC+8 零点秒级**，跨年区间会报 `code: -100`，保持 12 个月内）与 `GET /api/author/sa_income/book_list/v0/`；页面总览容器为 `income_summary_wrapper`（`.short-income-sign-summary`）。
  - 审核提醒：`GET /reading/msgapi/getnotification/v0/?aid=2503&app_name=muye_novel&offset=0&count=<n>&max_msg_id=null&direction=0&source_type_list=5`（筛选审核驳回消息时过滤 `未通过`）。
