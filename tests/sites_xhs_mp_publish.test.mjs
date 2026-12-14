import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { matchUrl } from '../core/matcher.mjs';
import {
  extractClassTokensFromCss,
  isLikelyHashClass,
  scanContentSecurity,
  validateSites,
} from '../core/validator.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SITES_DIR = path.join(REPO_ROOT, 'sites');
const RADAR_SRC = fs.readFileSync(path.join(REPO_ROOT, 'core', 'dom_radar.js'), 'utf8');

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(SITES_DIR, rel), 'utf8'));
}

function collectAllLocators(doc) {
  const out = [];
  for (const [k, v] of Object.entries(doc.locators || {})) out.push([`locators.${k}`, v]);
  for (const [mk, m] of Object.entries(doc.modes || {})) {
    for (const [k, v] of Object.entries(m.locators || {})) out.push([`modes.${mk}.${k}`, v]);
  }
  for (const [ok, o] of Object.entries(doc.overlays || {})) {
    for (const [k, v] of Object.entries(o.locators || {})) out.push([`overlays.${ok}.${k}`, v]);
  }
  return out;
}

function mockRect(el, { left, top, width, height }) {
  const rect = {
    left,
    top,
    x: left,
    y: top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  };
  el.getBoundingClientRect = () => rect;
}

test('Wave 2A · Xiaohongshu Creator & WeChat MP Drift Fixes, 46-Record Backfill & Verified Promotion', async (t) => {
  await t.test('promotes both capabilities to verified with GPS neutrality, honest fingerprints, and 0 security/hash findings', () => {
    const xhsSite = readJson('xiaohongshu.com/creator/site.json');
    const xhsPage = readJson('xiaohongshu.com/creator/pages/canonical/publish_note.json');
    const xhsCap = readJson('xiaohongshu.com/creator/capabilities/publish_note/capability.json');

    const mpSite = readJson('weixin.qq.com/mp/site.json');
    const mpShell = readJson('weixin.qq.com/mp/shared/shell.json');
    const mpHome = readJson('weixin.qq.com/mp/pages/canonical/mp_home.json');
    const mpDrafts = readJson('weixin.qq.com/mp/pages/canonical/draft_box.json');
    const mpEditor = readJson('weixin.qq.com/mp/pages/parameterized/article_editor.json');
    const mpCap = readJson('weixin.qq.com/mp/capabilities/publish_article/capability.json');

    // Verified promotion checks
    assert.equal(xhsSite.status, 'verified');
    assert.equal(xhsPage.status, 'verified');
    assert.equal(xhsPage.verify_count, 1);
    assert.equal(xhsCap.status, 'verified');
    assert.equal(xhsCap.verify_count, 1);
    assert.equal(xhsSite.capabilities.find((c) => c.id === 'publish_note')?.status, 'verified');

    assert.equal(mpSite.status, 'verified');
    assert.equal(mpHome.status, 'verified');
    assert.equal(mpHome.verify_count, 1);
    assert.equal(mpDrafts.status, 'verified');
    assert.equal(mpDrafts.verify_count, 1);
    assert.equal(mpEditor.status, 'verified');
    assert.equal(mpEditor.verify_count, 1);
    assert.equal(mpCap.status, 'verified');
    assert.equal(mpCap.verify_count, 1);
    assert.equal(mpSite.capabilities.find((c) => c.id === 'publish_article')?.status, 'verified');

    // GPS neutrality: no hardcoded default_mode, terminal publish buttons strictly in slots.optional
    assert.equal(xhsCap.default_mode, undefined);
    assert.equal(mpCap.default_mode, undefined);
    assert.equal(xhsCap.annotations.consequentialHint, true);
    assert.equal(mpCap.annotations.consequentialHint, true);

    const xhsSlotStrat = xhsCap.strategies.find((s) => s.type === 'slot_workflow');
    assert.ok(xhsSlotStrat.slots.optional.includes('publish_btn'));
    assert.ok(!xhsSlotStrat.slots.required.includes('publish_btn'));
    assert.ok(xhsSlotStrat.slots.optional.includes('save_draft_role_btn'));

    const mpSlotStrat = mpCap.strategies.find((s) => s.type === 'slot_workflow');
    assert.ok(mpSlotStrat.slots.optional.includes('publish_btn'));
    assert.ok(!mpSlotStrat.slots.required.includes('publish_btn'));
    assert.ok(mpSlotStrat.slots.optional.includes('save_draft_btn'));

    // Honest fingerprint counts:
    // XHS: 19 real light-DOM fingerprints (+ 2 closed-shadow AX buttons without fabricated fingerprints)
    const xhsAll = collectAllLocators(xhsPage);
    const xhsFps = xhsAll.filter(([, s]) => Boolean(s.fingerprint));
    assert.equal(xhsFps.length, 19);
    assert.equal(xhsPage.locators.save_draft_role_btn.fingerprint, undefined);
    assert.equal(xhsPage.locators.publish_btn.fingerprint, undefined);

    // WeChat MP: mp_home (>=1, preserving verified home_new_article_entry) + 1 (draft_box) + 22 (article_editor) + 2 (shell)
    const mpHomeFps = collectAllLocators(mpHome).filter(([, s]) => Boolean(s.fingerprint));
    const mpDraftFps = collectAllLocators(mpDrafts).filter(([, s]) => Boolean(s.fingerprint));
    const mpEditorFps = collectAllLocators(mpEditor).filter(([, s]) => Boolean(s.fingerprint));
    const mpShellFps = collectAllLocators(mpShell).filter(([, s]) => Boolean(s.fingerprint));
    assert.ok(mpHomeFps.length >= 1 && Boolean(mpHome.locators.home_new_article_entry?.fingerprint));
    assert.equal(mpDraftFps.length, 1);
    assert.equal(mpEditorFps.length, 22);
    assert.equal(mpShellFps.length, 2); // mp_sidebar + sidebar_draft_box_link

    // Zero security violations & zero hash classes across all XHS & MP files
    const targetFiles = [
      'xiaohongshu.com/creator/site.json',
      'xiaohongshu.com/creator/pages/canonical/publish_note.json',
      'xiaohongshu.com/creator/capabilities/publish_note/capability.json',
      'xiaohongshu.com/creator/capabilities/publish_note/GUIDE.md',
      'xiaohongshu.com/creator/capabilities/publish_note/runner.js',
      'weixin.qq.com/mp/site.json',
      'weixin.qq.com/mp/shared/shell.json',
      'weixin.qq.com/mp/pages/canonical/mp_home.json',
      'weixin.qq.com/mp/pages/canonical/draft_box.json',
      'weixin.qq.com/mp/pages/parameterized/article_editor.json',
      'weixin.qq.com/mp/capabilities/publish_article/capability.json',
      'weixin.qq.com/mp/capabilities/publish_article/GUIDE.md',
    ];
    for (const rel of targetFiles) {
      const full = path.join(SITES_DIR, rel);
      const raw = fs.readFileSync(full, 'utf8');
      assert.deepEqual(scanContentSecurity(raw, rel), [], `Security violation in ${rel}`);
    }

    for (const doc of [xhsPage, mpShell, mpHome, mpDrafts, mpEditor]) {
      for (const [name, spec] of collectAllLocators(doc)) {
        if (spec.primary?.type === 'css') {
          for (const cls of extractClassTokensFromCss(spec.primary.selector)) {
            assert.equal(isLikelyHashClass(cls), false, `Hash class .${cls} in ${name}`);
          }
        }
        for (const cls of spec.fingerprint?.semanticClasses || []) {
          assert.equal(isLikelyHashClass(cls), false, `Hash class .${cls} in ${name} fingerprint`);
        }
        for (const anc of spec.fingerprint?.ancestorSig || []) {
          for (const cls of anc.semanticClasses || []) {
            assert.equal(isLikelyHashClass(cls), false, `Hash class .${cls} in ${name} ancestorSig`);
          }
        }
      }
    }

    const val = validateSites({ repoRoot: REPO_ROOT, sitesDir: SITES_DIR });
    assert.equal(val.ok, true, JSON.stringify(val.errors, null, 2));
    assert.equal(val.warnings.length, 0, JSON.stringify(val.warnings, null, 2));
    assert.equal(val.securityViolations.length, 0);
  });

  await t.test('XHS: filters off-screen left:-9726px cloned .creator-tab and uniquely anchors content_type_select across 5 .d-selects', () => {
    const xhsPage = readJson('xiaohongshu.com/creator/pages/canonical/publish_note.json');
    const runnerSrc = fs.readFileSync(
      path.join(SITES_DIR, 'xiaohongshu.com/creator/capabilities/publish_note/runner.js'),
      'utf8'
    );

    // 1. Pre-upload entry surface: off-screen clone vs viewport-visible tab_image_text
    const wPre = new Window({ url: 'https://creator.xiaohongshu.com/publish/publish', width: 1280, height: 800 });
    wPre.document.documentElement.lang = 'zh-CN';
    wPre.document.body.innerHTML = `
      <div id="web" class="publish-vue-container">
        <div class="outarea upload-c">
          <div class="upload-wrapper">
            <div class="upload-container">
              <div class="header">
                <div class="header-tabs">
                  <div class="creator-tab" id="offscreen-clone" style="position:absolute;left:-9726px"><span class="title">上传图文</span></div>
                  <div class="creator-tab" id="visible-video-tab"><span class="title">上传视频</span></div>
                  <div class="creator-tab" id="visible-image-tab" data-hp-kind="creator-tab-上传图文"><span class="title">上传图文</span></div>
                </div>
                <div class="header-draft">草稿箱(2)</div>
              </div>
              <div class="upload-content"><input class="upload-input" type="file" accept=".mp4,.mov" /></div>
            </div>
          </div>
        </div>
      </div>`;

    mockRect(wPre.document.body, { left: 0, top: 0, width: 1280, height: 800 });
    const offscreenTab = wPre.document.querySelector('#offscreen-clone');
    const offscreenSpan = offscreenTab.querySelector('span');
    const visibleVideoTab = wPre.document.querySelector('#visible-video-tab');
    const visibleVideoSpan = visibleVideoTab.querySelector('span');
    const visibleImageTab = wPre.document.querySelector('#visible-image-tab');
    const visibleImageSpan = visibleImageTab.querySelector('span');
    const draftBadge = wPre.document.querySelector('.header-draft');

    mockRect(offscreenTab, { left: -9726, top: 78, width: 96, height: 40 });
    mockRect(offscreenSpan, { left: -9720, top: 84, width: 72, height: 24 });
    mockRect(visibleVideoTab, { left: 260, top: 78, width: 96, height: 40 });
    mockRect(visibleVideoSpan, { left: 268, top: 84, width: 72, height: 24 });
    mockRect(visibleImageTab, { left: 385, top: 78, width: 96, height: 40 });
    mockRect(visibleImageSpan, { left: 393, top: 84, width: 72, height: 24 });
    mockRect(draftBadge, { left: 1150, top: 78, width: 90, height: 38 });

    wPre.eval(RADAR_SRC);
    wPre.eval(runnerSrc);

    const preAudit = wPre.__gps.audit(
      {
        tab_image_text: xhsPage.modes.pre_upload_entry.locators.tab_image_text,
        draft_box_entry_btn: xhsPage.modes.pre_upload_entry.locators.draft_box_entry_btn,
      },
      { selfHeal: false, includeRect: true }
    );
    assert.equal(preAudit.results.tab_image_text.status, 'ok');
    assert.equal(preAudit.results.tab_image_text.matches_count, 1, 'Must exclude off-screen left:-9726px clone');
    assert.ok(preAudit.results.tab_image_text.rect.left > 300, 'Resolved tab must be the viewport-visible node');
    assert.equal(preAudit.results.tab_image_text.rect.inView, true);
    assert.equal(preAudit.results.draft_box_entry_btn.status, 'ok');

    // Pre-upload bridge honestly returns EMPTY_RESULT (lazy-mounted form not yet present)
    const preBridge = wPre.__gpsRunners['xiaohongshu.com/creator/publish_note'].probeCreatorBridge();
    assert.equal(preBridge.ok, false);
    assert.equal(preBridge.error.code, 'EMPTY_RESULT');
    wPre.close();

    // 2. Post-upload editor (?from=tab_switch): 5 distinct .d-selects (with declaration-control NOT first!) + 3 .d-switches
    const wPost = new Window({
      url: 'https://creator.xiaohongshu.com/publish/publish?from=tab_switch',
      width: 1280,
      height: 800,
    });
    wPost.document.documentElement.lang = 'zh-CN';
    wPost.document.body.innerHTML = `
      <div id="web" class="publish-vue-container">
        <div class="outarea publish-c">
          <div class="publish-page-content">
            <div class="edit-container">
              <input class="d-text" type="text" placeholder="填写标题会有更多赞哦" />
              <div class="tiptap ProseMirror" contenteditable="true" role="textbox">
                <p>Body <a class="tiptap-topic">#AI</a></p>
              </div>
              <button id="topicBtn" class="contentBtn topic-btn">话题</button>
            </div>
            <div class="publish-page-content-setting-content">
              <div class="address-card-wrapper">
                <div class="d-select-wrapper address-card-select">
                  <div class="d-select" data-testid="loc-sel"><span>添加地点</span></div>
                </div>
              </div>
              <div class="group-card-wrapper">
                <div class="d-select-wrapper">
                  <div class="d-select" data-testid="grp-sel"><span>选择群聊</span></div>
                </div>
              </div>
              <div class="widget-card-wrapper">
                <div class="d-select-wrapper">
                  <div class="d-select" data-testid="wgt-sel"><span>添加小工具</span></div>
                </div>
              </div>
              <div class="declaration-control">
                <div class="d-select-wrapper custom-select-44">
                  <div class="d-select" data-testid="decl-sel"><span>添加内容类型声明</span></div>
                </div>
              </div>
              <div class="permission-card-wrapper">
                <div class="d-select-wrapper permission-card-select">
                  <div class="d-select" data-testid="vis-sel"><span>公开可见</span></div>
                </div>
              </div>
              <div class="custom-switch-card"><div class="d-switch" data-testid="schedule-sw"></div></div>
              <div class="custom-switch-card"><div class="d-switch" data-testid="copy-sw"></div></div>
              <div class="original-wrapper">
                <div class="custom-switch-card"><div class="d-switch" data-testid="orig-sw"></div></div>
              </div>
            </div>
            <xhs-publish-btn is-publish="true" is-save-draft="true" submit-text="发布" save-text="暂存离开"></xhs-publish-btn>
          </div>
        </div>
      </div>`;

    wPost.eval(RADAR_SRC);
    wPost.eval(runnerSrc);

    const postAudit = wPost.__gps.audit(
      {
        note_title_input: xhsPage.locators.note_title_input,
        note_body_editor: xhsPage.locators.note_body_editor,
        topic_btn: xhsPage.locators.topic_btn,
        content_type_select: xhsPage.locators.content_type_select,
        location_select: xhsPage.locators.location_select,
        visibility_select: xhsPage.locators.visibility_select,
        original_switch: xhsPage.locators.original_switch,
        publish_btn_host: xhsPage.locators.publish_btn_host,
      },
      { selfHeal: false }
    );

    assert.equal(postAudit.results.content_type_select.status, 'ok');
    assert.equal(postAudit.results.content_type_select.matches_count, 1);
    assert.equal(postAudit.results.location_select.status, 'ok');
    assert.equal(postAudit.results.location_select.matches_count, 1);
    assert.equal(postAudit.results.visibility_select.status, 'ok');
    assert.equal(postAudit.results.visibility_select.matches_count, 1);
    assert.equal(postAudit.results.original_switch.status, 'ok');
    assert.equal(postAudit.results.original_switch.matches_count, 1);

    // Ensure all 3 anchored selects resolve to 3 strictly different refs!
    const selectRefs = new Set([
      postAudit.results.content_type_select.ref,
      postAudit.results.location_select.ref,
      postAudit.results.visibility_select.ref,
    ]);
    assert.equal(selectRefs.size, 3, 'content_type_select, location_select, and visibility_select must never collide');

    // Verify DOM-only bridge mode (has_pinia=false -> match_level='stable')
    const postBridge = wPost.__gpsRunners['xiaohongshu.com/creator/publish_note'].probeCreatorBridge();
    assert.equal(postBridge.ok, true);
    assert.equal(postBridge.match_level, 'stable');
    assert.equal(postBridge.data.has_pinia, false);
    assert.equal(postBridge.data.has_closed_publish_host, true);
    assert.equal(postBridge.data.tiptap_topic_count, 1);
    wPost.close();
  });

  await t.test('WeChat MP: strictly isolates dual .ProseMirror title vs body (0 collision, including bidirectional self-healing)', () => {
    const mpEditor = readJson('weixin.qq.com/mp/pages/parameterized/article_editor.json');

    const buildMpEditorDom = ({
      titleHostId = 'js_title_main',
      titleWrapClass = 'title-editor__input',
      iframeHolderId = 'edui1_iframeholder',
      bodyHostId = 'ueditor_0',
      bodyWrapClass = 'mock-iframe-body',
    } = {}) => `
      <div id="js_appmsg_editor" class="appmsg_editor_wrp">
        <div class="appmsg_editor">
          <div class="appmsg_editor_inner">
            <div id="appmsg_content">
              <div id="js_ueditor" class="appmsg_edit_item content_edit">
                <div id="js_editor" class="edui_editor_wrp edui-default">
                  <div class="edui-default">
                    <div id="edui1" class="edui-editor edui-editor-v edui-default">
                      <div id="${titleHostId}" class="js_title_main appmsg_edit_item title frm_textarea_box edui-default with_counter">
                        <div class="title-editor-overlay">
                          <div>
                            <div class="${titleWrapClass}">
                              <div class="ProseMirror" contenteditable="true" translate="no" data-placeholder="请在这里输入标题"></div>
                            </div>
                          </div>
                        </div>
                        <textarea id="title" name="title" class="frm_input js_title js_article_title" max-length="64"></textarea>
                      </div>
                      <div id="js_author_area">
                        <input id="author" name="author" type="text" placeholder="请输入作者" class="frm_input js_author" />
                      </div>
                      <div class="js_editor_area editor_area edui-default">
                        <div id="${iframeHolderId}" class="edui-editor-iframeholder edui-default">
                          <div class="editor-v-root">
                            <div>
                              <div id="${bodyHostId}" class="mock-iframe">
                                <div class="mock-iframe-document">
                                  <div class="${bodyWrapClass}">
                                    <div class="view rich_media_content autoTypeSetting24psection">
                                      <div class="ProseMirror ProseMirror-focused" contenteditable="true" translate="no"><p>Existing body paragraph</p><img src="https://mmbiz.qpic.cn/mmbiz_jpg/sample/0" /><img class="ProseMirror-separator" /></div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <ul id="js_media_list" class="tpl_list">
          <li id="js_editor_insertimage" class="tpl_item tpl_item_dropdown jsInsertIcon img">
            <ul class="tpl_dropdown_menu js_img_dropdown_menu">
              <li class="tpl_dropdown_menu_item"><input type="file" name="file" multiple accept="image/jpeg,image/png,image/webp" /></li>
            </ul>
          </li>
        </ul>
        <div id="article_setting_area" class="appsmg-editor__after-area">
          <div id="js_cover_description_area">
            <div id="js_cover_area" class="setting-group__cover setting-group__cover_primary">拖拽或选择封面</div>
            <div id="js_cover_null"><a href="javascript:;" class="pop-opr__button js_imagedialog">从图片库选择</a></div>
            <div id="js_description_span"><textarea id="js_description" name="digest" max-length="120"></textarea></div>
          </div>
          <div id="js_original_box">
            <div id="js_original" class="appmsg-editor__setting-group js_original_apply_cell">
              <div class="setting-group__content js_original_type">
                <div class="setting-group__switch js_original_apply js_edit_ori" role="checkbox">
                  <div class="js_unset_original_title">未声明</div>
                </div>
              </div>
            </div>
          </div>
          <div id="js_comment_and_fansmsg_area" class="appmsg-editor__setting-group js_interaction_cell" role="button">
            <div class="setting-group__content">
              <div class="setting-group__switch js_interaction">
                <input type="checkbox" class="weui-desktop-switch__input js_interaction_setting" checked />
              </div>
            </div>
          </div>
          <div id="js_claim_source_area" class="setting-group__checkbox-item">创作来源</div>
        </div>
        <div id="js_button_area" class="js_bot_bar tool_area">
          <div class="tool_bar">
            <span id="js_submit"><button type="button">保存为草稿</button></span>
            <span id="js_send"><button type="button" class="mass_send">发表</button></span>
          </div>
        </div>
      </div>`;

    // 1. Strict isolation check: title (#0) vs body (#1) + original_declare_btn + inline uploader + draft/publish separation
    const w = new Window({
      url: 'https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2&action=edit&isNew=1&type=77&createType=0',
      width: 1440,
      height: 900,
    });
    w.document.documentElement.lang = 'zh-CN';
    w.document.body.innerHTML = buildMpEditorDom();
    w.eval(RADAR_SRC);

    const strict = w.__gps.audit(
      {
        article_title_input: mpEditor.locators.article_title_input,
        article_body_editor: mpEditor.locators.article_body_editor,
        author_input: mpEditor.locators.author_input,
        digest_textarea: mpEditor.locators.digest_textarea,
        toolbar_local_image_file_input: mpEditor.locators.toolbar_local_image_file_input,
        cover_area_trigger: mpEditor.locators.cover_area_trigger,
        cover_option_from_library: mpEditor.locators.cover_option_from_library,
        original_declare_btn: mpEditor.locators.original_declare_btn,
        comment_switch_input: mpEditor.locators.comment_switch_input,
        claim_source_area: mpEditor.locators.claim_source_area,
        save_draft_btn: mpEditor.locators.save_draft_btn,
        publish_btn: mpEditor.locators.publish_btn,
      },
      { selfHeal: false }
    );

    assert.equal(strict.summary.broken, 0, JSON.stringify(strict.results, null, 2));
    assert.equal(strict.results.article_title_input.matches_count, 1);
    assert.equal(strict.results.article_body_editor.matches_count, 1);
    assert.notEqual(
      strict.results.article_title_input.ref,
      strict.results.article_body_editor.ref,
      'Title and Body ProseMirror refs must NEVER collide'
    );
    assert.notEqual(strict.results.save_draft_btn.ref, strict.results.publish_btn.ref);

    // Action isolation: writing title and body mutates ONLY their respective ProseMirror surface
    w.__gps.fillRichParagraphs(mpEditor.locators.article_title_input, ['Clean Headline']);
    w.__gps.fillRichParagraphs(mpEditor.locators.article_body_editor, ['Body Paragraph One', 'Body Paragraph Two']);
    assert.equal(w.document.querySelector('#js_title_main .ProseMirror').textContent.trim(), 'Clean Headline');
    assert.match(w.document.querySelector('#ueditor_0 .ProseMirror').textContent, /Body Paragraph One/);
    assert.doesNotMatch(w.document.querySelector('#js_title_main .ProseMirror').textContent, /Body Paragraph/);
    w.close();

    // 2. Self-healing regression A: break all article_body_editor selectors while #js_title_main .ProseMirror remains live
    const wHealBody = new Window({
      url: 'https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2&action=edit&isNew=1',
      width: 1440,
      height: 900,
    });
    wHealBody.document.documentElement.lang = 'zh-CN';
    wHealBody.document.body.innerHTML = buildMpEditorDom({
      iframeHolderId: 'edui1_iframeholder_v3',
      bodyHostId: 'ueditor_v3_drifted',
      bodyWrapClass: 'mock-body-drifted',
    });
    mockRect(wHealBody.document.body, { left: 0, top: 0, width: 1440, height: 900 });
    mockRect(wHealBody.document.querySelector('#js_title_main .ProseMirror'), { left: 527, top: 0, width: 443, height: 59 });
    mockRect(wHealBody.document.querySelector('#ueditor_v3_drifted .ProseMirror'), { left: 524, top: 10, width: 449, height: 860 });
    wHealBody.eval(RADAR_SRC);

    const bodyHeal = wHealBody.__gps.audit(
      { article_body_editor: mpEditor.locators.article_body_editor },
      { selfHeal: true }
    );
    assert.equal(bodyHeal.results.article_body_editor.status, 'healed', JSON.stringify(bodyHeal.results, null, 2));
    // Verify healed target is body, NEVER title!
    wHealBody.__gps.fillRichParagraphs(bodyHeal.results.article_body_editor.ref, ['Healed Body Only']);
    assert.equal(wHealBody.document.querySelector('#ueditor_v3_drifted .ProseMirror').textContent.trim(), 'Healed Body Only');
    assert.equal(wHealBody.document.querySelector('#js_title_main .ProseMirror').textContent.trim(), '');
    wHealBody.close();

    // 3. Self-healing regression B: break all article_title_input selectors while #ueditor_0 .ProseMirror remains live
    const wHealTitle = new Window({
      url: 'https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2&action=edit&isNew=1',
      width: 1440,
      height: 900,
    });
    wHealTitle.document.documentElement.lang = 'zh-CN';
    wHealTitle.document.body.innerHTML = buildMpEditorDom({
      titleHostId: 'js_title_v3_drifted',
      titleWrapClass: 'title-editor-drifted',
    });
    // Remove backing textarea#title so CSS fallback doesn't short-circuit fingerprint self-healing
    wHealTitle.document.querySelector('textarea#title').remove();
    mockRect(wHealTitle.document.body, { left: 0, top: 0, width: 1440, height: 900 });
    mockRect(wHealTitle.document.querySelector('#js_title_v3_drifted .ProseMirror'), { left: 527, top: 0, width: 443, height: 59 });
    mockRect(wHealTitle.document.querySelector('#ueditor_0 .ProseMirror'), { left: 524, top: 10, width: 449, height: 860 });
    wHealTitle.eval(RADAR_SRC);

    const titleHeal = wHealTitle.__gps.audit(
      { article_title_input: mpEditor.locators.article_title_input },
      { selfHeal: true }
    );
    assert.equal(titleHeal.results.article_title_input.status, 'healed', JSON.stringify(titleHeal.results, null, 2));
    wHealTitle.__gps.fillRichParagraphs(titleHeal.results.article_title_input.ref, ['Healed Title Only']);
    assert.equal(wHealTitle.document.querySelector('#js_title_v3_drifted .ProseMirror').textContent.trim(), 'Healed Title Only');
    assert.doesNotMatch(wHealTitle.document.querySelector('#ueditor_0 .ProseMirror').textContent, /Healed Title Only/);
    wHealTitle.close();
  });

  await t.test('Routing: matches mp.weixin.qq.com/ root, /cgi-bin/home, /cgi-bin/appmsg?type=77&action=list_card drafts, editor v2/v1, and preserves /s/:id', () => {
    const cases = [
      ['https://mp.weixin.qq.com/', 'weixin.qq.com/mp', 'mp_home', {}],
      ['https://mp.weixin.qq.com/cgi-bin/home?t=home/index&lang=zh_CN&token=123456', 'weixin.qq.com/mp', 'mp_home', {}],
      [
        'https://mp.weixin.qq.com/cgi-bin/appmsg?begin=0&count=10&type=77&action=list_card&lang=zh_CN',
        'weixin.qq.com/mp',
        'draft_box',
        {},
      ],
      [
        'https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2&action=edit&isNew=1&type=77&createType=0&lang=zh_CN',
        'weixin.qq.com/mp',
        'article_editor',
        {},
      ],
      [
        'https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit&action=edit&appmsgid=2247483649&lang=zh_CN',
        'weixin.qq.com/mp',
        'article_editor',
        { appmsgid: '2247483649' },
      ],
      [
        'https://mp.weixin.qq.com/s/PublicSlug99',
        'weixin.qq.com/article',
        'article_detail',
        { article_id: 'PublicSlug99' },
      ],
      [
        'https://creator.xiaohongshu.com/publish/publish?from=tab_switch',
        'xiaohongshu.com/creator',
        'publish_note',
        {},
      ],
    ];

    for (const [url, expectedSite, expectedPage, expectedParams] of cases) {
      const m = matchUrl(url, { sitesDir: SITES_DIR });
      assert.equal(m.matched, true, `Expected match for ${url}`);
      assert.equal(m.site.id, expectedSite, `Wrong site for ${url}`);
      assert.equal(m.page?.id, expectedPage, `Wrong page for ${url}`);
      assert.deepEqual(m.page.params, expectedParams, `Wrong params for ${url}`);
    }
  });
});
