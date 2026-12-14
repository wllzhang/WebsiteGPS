import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Browser, Window } from 'happy-dom';
import { matchUrl } from '../core/matcher.mjs';
import { runCli } from '../core/cli.mjs';
import { ERROR_CODES, EXIT_CODES } from '../core/errors.mjs';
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

test('Wave 2C · WeChat Channels Wujie Engine Fix, 6 Drift Fixes, 40-Fingerprint Backfill & 5/5 Self-Media Verified', async (t) => {
  await t.test('DRIFT-05: dom_radar.js#getViewportRect skips Wujie 0x0 hidden sandbox iframe clipping while preserving normal visible iframe & genuine 0x0 iframe clipping', async () => {
    const browser = new Browser();
    try {
      const page = browser.newPage();
      page.setViewport({ width: 1280, height: 649 });
      page.url = 'https://channels.weixin.qq.com/platform/post/create';
      page.content = `
        <!DOCTYPE html>
        <html lang="zh-CN"><body>
          <iframe id="wujie-sandbox" name="content" srcdoc="<button id='truly-hidden-btn'>Hidden Sandbox Btn</button>" style="display:none;width:0;height:0"></iframe>
          <wujie-app id="channels-wujie"></wujie-app>
          <iframe id="visible-iframe" style="border-left:4px solid #ccc;border-top:6px solid #ccc;padding-left:10px;padding-top:8px;padding-right:10px;padding-bottom:8px;" srcdoc="<button id='vis-in-btn'>Visible Frame Btn</button><button id='vis-out-btn'>Clipped Frame Btn</button>"></iframe>
        </body></html>
      `;
      await page.waitUntilComplete();
      const win = page.mainFrame.window;
      const doc = page.mainFrame.document;
      assert.equal(win.innerWidth, 1280);
      assert.equal(win.innerHeight, 649);
      win.eval(RADAR_SRC);
      const gps = win.__gps;

      // 1. Configure hidden 0x0 Wujie sandbox iframe (real browser exposes sandboxWin.frameElement === sandboxIframe)
      const sandboxIframe = doc.getElementById('wujie-sandbox');
      const sandboxDoc = sandboxIframe.contentDocument;
      assert.ok(sandboxDoc, 'sandbox iframe contentDocument must exist');
      Object.defineProperty(sandboxIframe, 'offsetWidth', { value: 0, configurable: true });
      Object.defineProperty(sandboxIframe, 'offsetHeight', { value: 0, configurable: true });
      Object.defineProperty(sandboxIframe, 'clientWidth', { value: 0, configurable: true });
      Object.defineProperty(sandboxIframe, 'clientHeight', { value: 0, configurable: true });
      mockRect(sandboxIframe, { left: 0, top: 0, width: 0, height: 0 });
      const sandboxWin = sandboxDoc.defaultView;
      Object.defineProperty(sandboxWin, 'frameElement', { value: sandboxIframe, configurable: true });
      Object.defineProperty(sandboxWin, 'innerWidth', { value: 0, configurable: true });
      Object.defineProperty(sandboxWin, 'innerHeight', { value: 0, configurable: true });

      // Mount Wujie open shadowRoot containing visible & offscreen nodes whose ownerDocument === sandboxDoc
      const wujieHost = doc.getElementById('channels-wujie');
      const sr = wujieHost.attachShadow({ mode: 'open' });
      sr.innerHTML = `
        <div class="wujie-body">
          <button id="wujie-visible-btn" class="weui-desktop-btn">保存草稿</button>
          <button id="wujie-offscreen-confirm" class="weui-desktop-btn">确认</button>
        </div>
      `;
      const wujieVisibleBtn = sr.getElementById('wujie-visible-btn');
      const wujieOffscreenBtn = sr.getElementById('wujie-offscreen-confirm');
      Object.defineProperty(wujieVisibleBtn, 'ownerDocument', { value: sandboxDoc, configurable: true });
      Object.defineProperty(wujieOffscreenBtn, 'ownerDocument', { value: sandboxDoc, configurable: true });
      mockRect(wujieVisibleBtn, { left: 400, top: 300, width: 120, height: 40 });
      mockRect(wujieOffscreenBtn, { left: 880, top: 726, width: 106, height: 32 });

      // Wujie visible shadow node must skip 0x0 sandbox clipping -> inView: true, frames: []
      const visibleRect = gps.getViewportRect(wujieVisibleBtn);
      assert.equal(visibleRect.inView, true, 'Visible node in shadow:wujie-app must be inView=true');
      assert.equal(visibleRect.frames.length, 0, '0x0 Wujie sandbox iframe must not be recorded as a clipping frame');
      assert.equal(Math.round(visibleRect.x), 460);
      assert.equal(Math.round(visibleRect.y), 320);

      // Wujie offscreen shadow node (y=726 in 649px viewport) must still accurately report inView=false
      const offscreenRect = gps.getViewportRect(wujieOffscreenBtn);
      assert.equal(offscreenRect.inView, false, 'Off-screen button (y=726 > 649) must remain inView=false until scrolled');
      assert.equal(offscreenRect.frames.length, 0);

      // 2. Genuinely hidden 0x0 iframe node (NOT mounted in a top shadowRoot) must remain clipped (inView=false)
      const trulyHiddenBtn = sandboxDoc.getElementById('truly-hidden-btn');
      mockRect(trulyHiddenBtn, { left: 10, top: 10, width: 80, height: 30 });
      const hiddenFrameRect = gps.getViewportRect(trulyHiddenBtn);
      assert.equal(hiddenFrameRect.inView, false, 'Node actually inside a 0x0 iframe must remain clipped');
      assert.equal(hiddenFrameRect.frames.length, 1);

      // 3. Normal visible iframe must preserve exact offset/border/padding clipping & coordinate math
      const visIframe = doc.getElementById('visible-iframe');
      const visDoc = visIframe.contentDocument;
      const visWin = visDoc.defaultView;
      Object.defineProperty(visWin, 'frameElement', { value: visIframe, configurable: true });
      Object.defineProperty(visIframe, 'offsetWidth', { value: 400, configurable: true });
      Object.defineProperty(visIframe, 'offsetHeight', { value: 200, configurable: true });
      Object.defineProperty(visIframe, 'clientWidth', { value: 392, configurable: true });
      Object.defineProperty(visIframe, 'clientHeight', { value: 188, configurable: true });
      mockRect(visIframe, { left: 100, top: 50, width: 400, height: 200 });
      Object.defineProperty(visWin, 'innerWidth', { value: 372, configurable: true });
      Object.defineProperty(visWin, 'innerHeight', { value: 172, configurable: true });

      const visInBtn = visDoc.getElementById('vis-in-btn');
      const visOutBtn = visDoc.getElementById('vis-out-btn');
      mockRect(visInBtn, { left: 20, top: 10, width: 60, height: 30 });
      mockRect(visOutBtn, { left: 20, top: 240, width: 60, height: 30 });

      // contentLeft = 100 + (4 + 10) = 114, contentTop = 50 + (6 + 8) = 64
      // visInBtn center = (114 + 50, 64 + 25) = (164, 89)
      const inFrameRect = gps.getViewportRect(visInBtn);
      assert.equal(inFrameRect.inView, true);
      assert.equal(inFrameRect.frames.length, 1);
      assert.equal(Math.round(inFrameRect.x), 164);
      assert.equal(Math.round(inFrameRect.y), 89);

      const outFrameRect = gps.getViewportRect(visOutBtn);
      assert.equal(outFrameRect.inView, false, 'Node below visible iframe bottom edge must be clipped');
      assert.equal(outFrameRect.frames.length, 1);
    } finally {
      await browser.close();
    }
  });

  await t.test('DRIFT-01, DRIFT-02, DRIFT-03: resolves scoped short_title_input (0 collision with hidden collection input), leaf .mark-tag-option (no .mark-tag-options mis-click), dual-slot covers, location & 2-step originality modal inside shadow:wujie-app', () => {
    const postCreate = readJson('weixin.qq.com/channels/pages/canonical/post_create.json');
    const draftList = readJson('weixin.qq.com/channels/pages/canonical/draft_list.json');

    const w = new Window({ url: 'https://channels.weixin.qq.com/platform/post/create', width: 1280, height: 800 });
    w.document.documentElement.lang = 'zh-CN';
    w.document.body.innerHTML = `<wujie-app id="channels-host"></wujie-app>`;
    const host = w.document.getElementById('channels-host');
    const sr = host.attachShadow({ mode: 'open' });
    sr.innerHTML = `
      <div class="post-create-wrap">
        <div class="form">
          <!-- Hidden collection dialog input placed FIRST in DOM to prove zero collision -->
          <div class="post-album-wrap">
            <div class="finder-common-dialog">
              <div class="weui-desktop-dialog__wrp" style="display:none">
                <div class="create-dialog-wrap">
                  <div class="create-collection-input weui-desktop-form__input-area">
                    <span class="weui-desktop-form__input-wrp">
                      <input id="hidden-collection-title" type="text" class="weui-desktop-form__input" placeholder="有趣的合集标题更容易吸引粉丝" />
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="form-item-body short-title-wrap">
            <div class="post-short-title-wrap">
              <div class="input weui-desktop-form__input-area">
                <span class="weui-desktop-form__input-wrp">
                  <input id="real-short-title" type="text" class="weui-desktop-form__input" placeholder="填写短标题有机会获得更多流量" />
                </span>
              </div>
            </div>
          </div>

          <div class="cover-preview-wrap">
            <div class="vertical-cover-wrap img-popover-wrap">
              <div class="vertical-img-wrap" id="vert-cover-slot"><span class="edit-btn" style="pointer-events:none">编辑</span></div>
            </div>
            <div class="horizon-cover-wrap img-popover-wrap">
              <div class="horizon-img-wrap" id="horiz-cover-slot"><span class="edit-btn" style="pointer-events:none">编辑</span></div>
            </div>
            <div class="img-recommend-wrap">
              <div class="btn-wrap">
                <div class="weui-desktop-btn_wrp btn-directly-edit" id="direct-edit-btn">直接编辑</div>
              </div>
            </div>
            <div class="edit-cover-dialog-container">
              <div class="finder-common-dialog edit-cover-dialog">
                <div class="weui-desktop-dialog__wrp" id="cover-dialog-wrp">
                  <div class="weui-desktop-dialog">
                    <div class="weui-desktop-dialog__hd">
                      <button class="weui-desktop-icon-btn weui-desktop-dialog__close-btn" id="cover-close-btn"></button>
                    </div>
                    <div class="single-cover-uploader-wrap">
                      <div class="wrap" id="cover-upload-wrap">上传封面</div>
                      <input type="file" id="cover-file-input" accept="image/jpeg,image/jpg,image/png" />
                    </div>
                    <div class="weui-desktop-dialog__ft">
                      <div class="finder-dialog-footer">
                        <div class="cover-set-footer">
                          <div class="weui-desktop-btn_wrp cancel"><button type="button" class="weui-desktop-btn weui-desktop-btn_default weui-desktop-btn_mini" id="cover-cancel-btn">取消</button></div>
                          <div class="weui-desktop-btn_wrp"><button type="button" class="weui-desktop-btn weui-desktop-btn_primary weui-desktop-btn_mini" id="cover-confirm-btn">确认</button></div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="post-position-wrap" id="loc-trigger">位置</div>
          <div class="location-filter-wrap">
            <div class="common-option-list-wrap">
              <div class="option-item"><div class="location-item"><div class="location-item-info" id="loc-none">不显示位置</div></div></div>
              <div class="option-item"><div class="location-item"><div class="location-item-info" id="loc-city">北京市</div></div></div>
            </div>
          </div>

          <div class="declare-original-checkbox">
            <label class="ant-checkbox-wrapper" id="orig-label">
              <span class="ant-checkbox"><input type="checkbox" class="ant-checkbox-input" id="orig-checkbox" /></span>
              <span>声明后，作品将展示原创标记，有机会获得广告收入。</span>
            </label>
          </div>
          <div class="declare-original-dialog">
            <div class="weui-desktop-dialog__wrp" id="orig-modal-wrp">
              <div class="weui-desktop-dialog">
                <div class="weui-desktop-dialog__bd">
                  <div class="declare-body-wrapper">
                    <div class="original-proto-wrapper">
                      <label class="ant-checkbox-wrapper"><span class="ant-checkbox"><input type="checkbox" class="ant-checkbox-input" id="orig-modal-agree" /></span></label>
                    </div>
                  </div>
                </div>
                <div class="weui-desktop-dialog__ft">
                  <div class="weui-desktop-btn_wrp cancel-btn"><button type="button" class="weui-desktop-btn weui-desktop-btn_default" id="orig-modal-cancel">取消</button></div>
                  <div class="weui-desktop-btn_wrp"><button type="button" class="weui-desktop-btn weui-desktop-btn_primary" id="orig-modal-confirm">声明原创</button></div>
                </div>
              </div>
            </div>
          </div>

          <div class="mark-tag-select" id="mark-tag-trigger">
            <div class="mark-tag-options" id="mark-tag-parent">
              <div class="mark-tag-option" id="opt-none"><div class="option-main">无需标注</div></div>
              <div class="mark-tag-option" id="opt-ai"><div class="option-main" id="opt-ai-main">含AI生成内容</div></div>
              <div class="mark-tag-option" id="opt-fiction"><div class="option-main">内容为虚构剧情，仅供娱乐</div></div>
              <div class="mark-tag-option" id="opt-opinion"><div class="option-main">个人观点，仅供参考</div></div>
              <div class="mark-tag-option" id="opt-ad"><div class="option-main">内容包含营销广告</div></div>
              <div class="mark-tag-option" id="opt-self"><div class="option-main">内容为自行拍摄</div></div>
              <div class="mark-tag-option" id="opt-repost"><div class="option-main">内容为转载</div></div>
            </div>
          </div>
        </div>
      </div>
    `;

    // Give visible bounding boxes inside happy-dom
    for (const id of [
      'real-short-title', 'vert-cover-slot', 'horiz-cover-slot', 'direct-edit-btn',
      'cover-dialog-wrp', 'cover-upload-wrap', 'cover-confirm-btn', 'cover-cancel-btn',
      'cover-close-btn', 'loc-trigger', 'loc-none', 'loc-city', 'orig-label',
      'orig-checkbox', 'orig-modal-wrp', 'orig-modal-agree', 'orig-modal-confirm',
      'orig-modal-cancel', 'mark-tag-trigger', 'mark-tag-parent', 'opt-none',
      'opt-ai', 'opt-ai-main', 'opt-fiction', 'opt-opinion', 'opt-ad', 'opt-self', 'opt-repost',
    ]) {
      const el = sr.getElementById(id);
      if (el) mockRect(el, { left: 100, top: 100, width: 200, height: 36 });
    }
    mockRect(sr.getElementById('mark-tag-parent'), { left: 100, top: 100, width: 260, height: 280 });
    mockRect(sr.getElementById('opt-ai'), { left: 100, top: 140, width: 260, height: 36 });
    mockRect(sr.getElementById('opt-ai-main'), { left: 104, top: 144, width: 240, height: 28 });

    w.eval(RADAR_SRC);
    const gps = w.__gps;

    // 1. DRIFT-01: short_title_input must match real short title, NEVER hidden collection input
    const shortTitleHit = gps.resolveLocator(postCreate.locators.short_title_input);
    assert.equal(shortTitleHit.found, true);
    assert.equal(shortTitleHit.el.id, 'real-short-title');
    assert.notEqual(shortTitleHit.el.id, 'hidden-collection-title');
    assert.ok(
      postCreate.locators.short_title_input.rejected.some((r) =>
        r.selector.includes('.create-collection-input')
      ),
      'short_title_input.rejected must exclude hidden collection title input'
    );

    // 2. DRIFT-02: video_annotation_ai_option must resolve to leaf AI option, NEVER parent .mark-tag-options
    const aiOptSpec = postCreate.overlays.video_annotation_dropdown.locators.video_annotation_ai_option;
    const aiHit = gps.resolveLocator(aiOptSpec);
    assert.equal(aiHit.found, true);
    assert.notEqual(aiHit.el.id, 'mark-tag-parent', 'Must NEVER resolve to parent .mark-tag-options');
    assert.notEqual(aiHit.el.id, 'opt-ad', 'Must NEVER hit 内容包含营销广告');
    assert.ok(aiHit.el.id === 'opt-ai' || aiHit.el.id === 'opt-ai-main');
    assert.equal(aiHit.el.textContent.trim(), '含AI生成内容');
    assert.ok(
      aiOptSpec.rejected.some((r) => r.selector === '.mark-tag-options'),
      'video_annotation_ai_option.rejected must explicitly block .mark-tag-options'
    );

    // 3. DRIFT-02: dual-slot covers, direct edit popover, cover editor dialog & location
    assert.equal(gps.resolveLocator(postCreate.locators.cover_vertical_img_wrap).el.id, 'vert-cover-slot');
    assert.equal(gps.resolveLocator(postCreate.locators.cover_horizontal_img_wrap).el.id, 'horiz-cover-slot');
    assert.equal(
      gps.resolveLocator(postCreate.overlays.cover_direct_edit_popover.locators.cover_second_slot_direct_edit_btn).el.id,
      'direct-edit-btn'
    );
    assert.equal(
      gps.resolveLocator(postCreate.overlays.cover_editor_dialog.locators.cover_upload_trigger).el.id,
      'cover-upload-wrap'
    );
    assert.equal(
      gps.resolveLocator(postCreate.overlays.cover_editor_dialog.locators.cover_dialog_confirm_btn).el.id,
      'cover-confirm-btn'
    );
    assert.equal(gps.resolveLocator(postCreate.locators.location_trigger).el.id, 'loc-trigger');
    assert.equal(
      gps.resolveLocator(postCreate.overlays.location_dropdown.locators.location_no_location_option).el.id,
      'loc-none'
    );

    // 4. DRIFT-03: 2-step original_checkbox + original_declaration_modal
    assert.equal(gps.resolveLocator(postCreate.locators.original_checkbox).el.id, 'orig-checkbox');
    assert.equal(
      gps.resolveLocator(postCreate.overlays.original_declaration_modal.locators.original_modal_agree_checkbox).el.id,
      'orig-modal-agree'
    );
    assert.equal(
      gps.resolveLocator(postCreate.overlays.original_declaration_modal.locators.original_modal_confirm_btn).el.id,
      'orig-modal-confirm'
    );
    assert.equal(
      gps.resolveLocator(postCreate.overlays.original_declaration_modal.locators.original_modal_cancel_btn).el.id,
      'orig-modal-cancel'
    );

    // 5. DRIFT-04: Draft Box page (.post-draft-item + edit/delete actions)
    const wDraft = new Window({ url: 'https://channels.weixin.qq.com/platform/post/draftListManager', width: 1280, height: 800 });
    wDraft.document.documentElement.lang = 'zh-CN';
    wDraft.document.body.innerHTML = `<wujie-app id="draft-host"></wujie-app>`;
    const dsr = wDraft.document.getElementById('draft-host').attachShadow({ mode: 'open' });
    dsr.innerHTML = `
      <div class="list-wrapper draft-list-wrapper">
        <div class="post-list-body">
          <div class="post-draft-item" id="draft-row-1">
            <div class="opr">
              <div class="opr-item"><div class="weui-desktop-tooltip__wrp"><span class="weui-desktop-tooltip" id="draft-edit">编辑</span></div></div>
              <div class="opr-item"><div class="weui-desktop-tooltip__wrp"><span class="weui-desktop-tooltip" id="draft-del">删除</span></div></div>
            </div>
          </div>
        </div>
      </div>
    `;
    for (const id of ['draft-row-1', 'draft-edit', 'draft-del']) {
      mockRect(dsr.getElementById(id), { left: 100, top: 100, width: 120, height: 40 });
    }
    wDraft.eval(RADAR_SRC);
    assert.equal(wDraft.__gps.resolveLocator(draftList.locators.draft_rows).el.id, 'draft-row-1');
    assert.equal(wDraft.__gps.resolveLocator(draftList.locators.draft_row_edit_btn).el.id, 'draft-edit');
    assert.equal(wDraft.__gps.resolveLocator(draftList.locators.draft_row_delete_btn).el.id, 'draft-del');
  });

  await t.test('DRIFT-04 & DRIFT-06: clean enabled fingerprints, verified promotion (18/27 & 5/5 self-media), GPS neutrality, auth_redirect_paths non-regression, 0 security/hash warnings', () => {
    const chSite = readJson('weixin.qq.com/channels/site.json');
    const chShell = readJson('weixin.qq.com/channels/shared/shell.json');
    const chPostCreate = readJson('weixin.qq.com/channels/pages/canonical/post_create.json');
    const chDraftList = readJson('weixin.qq.com/channels/pages/canonical/draft_list.json');
    const chCap = readJson('weixin.qq.com/channels/capabilities/publish_post/capability.json');
    const registry = readJson('registry.json');

    // 1. Verified promotion & honest draft retention for unverified items
    assert.equal(chSite.status, 'verified');
    assert.equal(chPostCreate.status, 'verified');
    assert.equal(chPostCreate.verify_count, 1);
    assert.equal(chDraftList.status, 'verified');
    assert.equal(chDraftList.verify_count, 1);
    assert.equal(chCap.status, 'verified');
    assert.equal(chCap.verify_count, 1);
    assert.equal(chSite.capabilities.find((c) => c.id === 'publish_post')?.status, 'verified');
    // Unobserved controls stay draft without fabricated fingerprints
    assert.equal(chShell.locators.channels_toast.status, 'draft');
    assert.equal(chShell.locators.channels_toast.fingerprint, undefined);
    assert.equal(chPostCreate.overlays.cover_crop_submodal.locators.cover_crop_widget.status, 'draft');
    assert.equal(chPostCreate.overlays.cover_crop_submodal.locators.cover_crop_widget.fingerprint, undefined);

    // 2. DRIFT-06: save_draft_btn & publish_btn drop transient weui-desktop-btn_disabled
    assert.ok(!chPostCreate.locators.save_draft_btn.fingerprint.semanticClasses.includes('weui-desktop-btn_disabled'));
    assert.ok(!chPostCreate.locators.publish_btn.fingerprint.semanticClasses.includes('weui-desktop-btn_disabled'));

    // 3. DRIFT-04: draftListManager (.post-draft-item) is primary verification target
    assert.equal(chCap.verify.strategy, 'dom_state');
    assert.equal(chCap.verify.locator, 'draft_rows');

    // 4. GPS neutrality
    assert.equal(chCap.default_mode, undefined);
    assert.equal(chCap.annotations.consequentialHint, true);
    const strat = chCap.strategies.find((s) => s.type === 'slot_workflow');
    assert.ok(strat.slots.optional.includes('publish_btn'));
    assert.ok(!strat.slots.required.includes('publish_btn'));
    assert.ok(strat.slots.optional.includes('save_draft_btn'));

    // 5. Same-host auth_redirect_paths non-regression
    assert.ok(chSite.auth_redirect_paths.includes('/login.html'));
    const loginMatch = matchUrl('https://channels.weixin.qq.com/login.html', { sitesDir: SITES_DIR });
    assert.equal(loginMatch.authRedirect, true);
    assert.equal(loginMatch.matchedAuthPath, '/login.html');
    const cliLogin = runCli(['match', '--compact', 'https://channels.weixin.qq.com/login.html', '--sites-dir', SITES_DIR]);
    assert.equal(cliLogin.exitCode, EXIT_CODES.AUTH_REQUIRED);
    assert.equal(cliLogin.envelope.error.code, ERROR_CODES.AUTH_REQUIRED);

    // 6. Registry >=18/27 (Wave 4B: 24/33) verified & all 5/5 self-media creator platforms verified
    const allCaps = registry.tiers.capabilities;
    const verifiedCaps = allCaps.filter((c) => c.status === 'verified');
    assert.equal(allCaps.length, 33);
    assert.equal(verifiedCaps.length, 24);

    const selfMediaPlatforms = [
      ['xiaohongshu.com/creator', 'publish_note'],
      ['weixin.qq.com/mp', 'publish_article'],
      ['douyin.com/creator', 'publish_video'],
      ['bilibili.com/member', 'publish_video'],
      ['weixin.qq.com/channels', 'publish_post'],
    ];
    for (const [siteId, capId] of selfMediaPlatforms) {
      const entry = allCaps.find((c) => c.site_id === siteId && c.id === capId);
      assert.equal(entry?.status, 'verified', `Expected ${siteId}#${capId} to be verified`);
    }

    // 7. Zero security violations, zero hash classes, no user-specific collection name leaked
    const files = [
      'weixin.qq.com/channels/site.json',
      'weixin.qq.com/channels/shared/shell.json',
      'weixin.qq.com/channels/pages/canonical/post_create.json',
      'weixin.qq.com/channels/pages/canonical/draft_list.json',
      'weixin.qq.com/channels/capabilities/publish_post/capability.json',
      'weixin.qq.com/channels/capabilities/publish_post/GUIDE.md',
    ];
    for (const rel of files) {
      const raw = fs.readFileSync(path.join(SITES_DIR, rel), 'utf8');
      assert.deepEqual(scanContentSecurity(raw, rel), [], `Security violation in ${rel}`);
      assert.equal(raw.includes('买车查证'), false, `Personal collection name must be scrubbed from ${rel}`);
    }

    for (const doc of [chShell, chPostCreate, chDraftList]) {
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
});
