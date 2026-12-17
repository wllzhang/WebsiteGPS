import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SITES_DIR = path.join(REPO_ROOT, 'sites');
const RADAR_SRC = fs.readFileSync(path.join(REPO_ROOT, 'core', 'dom_radar.js'), 'utf8');

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(SITES_DIR, rel), 'utf8'));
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

test('5-Platform Scheduled Publish, AI Disclosure & Checkpoint Guardrails', async (t) => {
  await t.test('Douyin: resolves schedule_time_input, Semi DatePicker HH:MM tab, and filmstrip + 上传封面 trigger', () => {
    const dySite = readJson('douyin.com/creator/selectors.json');
    const dyPage = dySite.pages.upload_publish;

    assert.equal(dySite.id, 'douyin.com/creator');
    assert.equal(dyPage.locators.schedule_time_input.fingerprint, undefined);
    assert.ok(dyPage.overlays.cover_studio_modal.locators.cover_modal_upload_trigger);
    assert.ok(dyPage.overlays.cover_studio_modal.locators.cover_modal_file_input);
    assert.equal(dyPage.overlays.cover_studio_modal.locators.cover_modal_upload_trigger.fingerprint, undefined);

    const w = new Window({ url: 'https://creator.douyin.com/creator-micro/content/publish', width: 1280, height: 680 });
    w.document.documentElement.lang = 'zh-CN';
    w.document.body.innerHTML = `
      <div id="root">
        <div id="offmodal-decoy">上传封面</div>
        <input id="sched-input" placeholder="日期和时间" value="2026-12-17 09:30" />
        <div class="semi-portal-inner">
          <div class="datepicker-footer"><span id="hhmm-tab">09:30</span></div>
        </div>
        <div class="dy-creator-content-modal" role="dialog" id="cover-dlg">
          <div class="ai-cover-side">
            <div class="list-demo">
              <div class="semi-upload"><input id="ai-ref-file" type="file" accept="image/*" class="semi-upload-hidden-input" /></div>
            </div>
          </div>
          <div class="main-upload-zone">
            <div class="semi-upload upload-demo">
              <input id="real-cover-file" type="file" accept="image/*" class="semi-upload-hidden-input" />
              <div class="upload-drop-area"><span id="drop-tip">点击上传文件或拖拽文件到这里</span></div>
            </div>
          </div>
          <div class="filmstrip-strip">
            <div class="upload-tips-wrapper"><span id="plus-upload">+ 上传封面</span></div>
          </div>
        </div>
      </div>
    `;
    mockRect(w.document.body, { left: 0, top: 0, width: 1280, height: 680 });
    mockRect(w.document.getElementById('offmodal-decoy'), { left: 10, top: 10, width: 80, height: 24 });
    mockRect(w.document.getElementById('sched-input'), { left: 300, top: 500, width: 220, height: 32 });
    mockRect(w.document.querySelector('.semi-portal-inner'), { left: 300, top: 200, width: 280, height: 280 });
    mockRect(w.document.getElementById('hhmm-tab'), { left: 360, top: 440, width: 48, height: 24 });
    mockRect(w.document.getElementById('cover-dlg'), { left: 200, top: 60, width: 800, height: 540 });
    mockRect(w.document.querySelector('.ai-cover-side'), { left: 220, top: 100, width: 180, height: 200 });
    mockRect(w.document.querySelector('.list-demo'), { left: 220, top: 120, width: 160, height: 140 });
    mockRect(w.document.querySelector('.list-demo .semi-upload'), { left: 220, top: 120, width: 120, height: 80 });
    mockRect(w.document.querySelector('.main-upload-zone'), { left: 420, top: 100, width: 320, height: 200 });
    mockRect(w.document.querySelector('.main-upload-zone .semi-upload'), { left: 430, top: 110, width: 280, height: 160 });
    mockRect(w.document.querySelector('.upload-drop-area'), { left: 440, top: 130, width: 240, height: 100 });
    mockRect(w.document.getElementById('drop-tip'), { left: 460, top: 160, width: 200, height: 24 });
    mockRect(w.document.querySelector('.upload-tips-wrapper'), { left: 500, top: 300, width: 96, height: 60 });
    mockRect(w.document.getElementById('plus-upload'), { left: 500, top: 318, width: 96, height: 24 });
    w.eval(RADAR_SRC);

    assert.equal(w.__gps.resolveLocator(dyPage.locators.schedule_time_input).el.id, 'sched-input');
    const fileInputHit = w.__gps.resolveLocator(dyPage.overlays.cover_studio_modal.locators.cover_modal_file_input);
    assert.equal(fileInputHit.found, true);
    assert.equal(fileInputHit.el.id, 'real-cover-file', 'Must resolve real cover upload input, NEVER AI reference input #1');
    assert.equal(
      w.__gps.resolveLocator(dyPage.overlays.schedule_datepicker_popover.locators.schedule_time_tab).el.id,
      'hhmm-tab'
    );
    const triggerHit = w.__gps.resolveLocator(dyPage.overlays.cover_studio_modal.locators.cover_modal_upload_trigger);
    assert.equal(triggerHit.found, true);
    assert.equal(triggerHit.match_level, 'exact');
    assert.equal(triggerHit.el.id, 'plus-upload', 'Must resolve modal-scoped + 上传封面 card, ignoring off-modal decoy');
    assert.equal(
      w.__gps.resolveLocator(dyPage.overlays.cover_studio_modal.locators.cover_modal_upload_tab).el.id,
      'offmodal-decoy'
    );

    // Fallback check when modal upload card text is replaced by icon-only upload-tips wrapper
    w.document.getElementById('plus-upload').textContent = '+';
    const triggerFallback = w.__gps.resolveLocator(dyPage.overlays.cover_studio_modal.locators.cover_modal_upload_trigger);
    assert.equal(triggerFallback.found, true);
    assert.equal(triggerFallback.match_level, 'stable');
    assert.ok(triggerFallback.el.className.includes('upload-tips'));

    w.__gps.dispose();
    w.close();
  });

  await t.test('WeChat Channels: resolves schedule_radio_timed & schedule_time_input in shadow:wujie-app and documents whitelist/mutex/account-gated rules', () => {
    const chSite = readJson('weixin.qq.com/channels/selectors.json');
    const chPage = chSite.pages.post_create;

    assert.equal(chSite.id, 'weixin.qq.com/channels');
    assert.equal(chPage.locators.schedule_radio_timed.fingerprint, undefined);

    const w = new Window({ url: 'https://channels.weixin.qq.com/platform/post/create', width: 1280, height: 800 });
    w.document.body.innerHTML = `<wujie-app id="ch"></wujie-app>`;
    const sr = w.document.getElementById('ch').attachShadow({ mode: 'open' });
    sr.innerHTML = `
      <div class="post-position-wrap">
        <div class="position-display-wrap" id="loc-inner">深圳市</div>
      </div>
      <div class="mark-tag-options">
        <div class="mark-tag-option" id="ai-opt"><span>含AI生成内容</span></div>
      </div>
      <div class="post-time-wrap">
        <label class="weui-desktop-form__check-label"><input id="rad-now" type="radio" class="weui-desktop-form__radio" /><span>不定时</span></label>
        <label class="weui-desktop-form__check-label"><input id="rad-sched" type="radio" class="weui-desktop-form__radio" /><span>定时发表</span></label>
        <input id="sched-dt" type="text" placeholder="请选择发表时间" />
      </div>
    `;
    for (const el of sr.querySelectorAll('div, label, input, span')) {
      mockRect(el, { left: 100, top: 200, width: 140, height: 32 });
    }
    w.eval(RADAR_SRC);

    assert.equal(w.__gps.resolveLocator(chPage.locators.schedule_radio_timed).el.id, 'rad-sched');
    assert.equal(w.__gps.resolveLocator(chPage.locators.schedule_time_input).el.id, 'sched-dt');
    assert.equal(w.__gps.resolveLocator(chPage.locators.location_trigger).el.id, 'loc-inner');
    const aiOptHit = w.__gps.resolveLocator(chPage.overlays.video_annotation_dropdown.locators.video_annotation_ai_option);
    assert.equal(aiOptHit.found, true);
    assert.equal(aiOptHit.el.textContent.trim(), '含AI生成内容');
    assert.equal((chPage.overlays.video_annotation_dropdown.locators.video_annotation_ai_option.rejected || []).includes("[class*='option']"), false);
    w.__gps.dispose();
    w.close();
  });

  await t.test('Bilibili: resolves span.submit-add fallback, .statement-main li.bcc-option fallback, geetest checkpoint & submit_success_banner', () => {
    const blSite = readJson('bilibili.com/member/selectors.json');
    const blPage = blSite.pages.video_upload;

    assert.equal(blSite.id, 'bilibili.com/member');

    const w = new Window({ url: 'https://member.bilibili.com/platform/upload/video/frame', width: 1280, height: 800 });
    w.document.documentElement.lang = 'zh-CN';
    w.document.body.innerHTML = `
      <div id="video-up-app">
        <div class="statement-main">
          <div class="bcc-select-input-wrap" id="stmt-wrap"></div>
          <ul><li class="bcc-option" id="stmt-ai">含AI生成内容</li></ul>
        </div>
        <div class="schedule-row">
          <span>定时发布</span>
          <input id="bili-sched-sw" type="checkbox" />
          <input id="bili-sched-dt" type="text" />
        </div>
        <span id="bili-submit-span" class="submit-add">立即投稿</span>
        <div class="geetest_panel" id="gt-panel"></div>
        <div id="ok-banner">稿件投递成功</div>
      </div>
    `;
    for (const el of w.document.querySelectorAll('#video-up-app, #video-up-app *')) {
      mockRect(el, { left: 100, top: 100, width: 240, height: 36 });
    }
    w.eval(RADAR_SRC);

    assert.equal(w.__gps.resolveLocator(blPage.locators.creator_declaration_opt_ai).el.id, 'stmt-ai');
    assert.equal(w.__gps.resolveLocator(blPage.locators.publish_btn).el.id, 'bili-submit-span');
    assert.equal(w.__gps.resolveLocator(blPage.locators.schedule_switch).el.id, 'bili-sched-sw');
    assert.equal(w.__gps.resolveLocator(blPage.locators.schedule_time_input).el.id, 'bili-sched-dt');
    assert.equal(
      w.__gps.resolveLocator(blPage.overlays.geetest_captcha_gate.locators.geetest_captcha_panel).el.id,
      'gt-panel'
    );
    assert.equal(w.__gps.resolveLocator(blPage.locators.submit_success_banner).el.id, 'ok-banner');
    w.__gps.dispose();
    w.close();
  });

  await t.test('Xiaohongshu: resolves .post-time-wrapper schedule_time_input (empty placeholder) + legacy fallback, disambiguates schedule_switch vs bottom AX schedule_publish_btn, and resolves content_type_option_ai', () => {
    const xhsSite = readJson('xiaohongshu.com/creator/selectors.json');
    const xhsPage = xhsSite.pages.publish_note;

    assert.equal(xhsSite.id, 'xiaohongshu.com/creator');
    assert.equal(xhsPage.locators.schedule_time_input.fingerprint, undefined);

    // 1. Live DOM layout: .post-time-wrapper sibling with <input class="d-text"> (no explicit type attr) + .original-wrapper wrapping .custom-switch-card
    const wLive = new Window({ url: 'https://creator.xiaohongshu.com/publish/publish?from=tab_switch', width: 1280, height: 800 });
    wLive.document.documentElement.lang = 'zh-CN';
    wLive.document.body.innerHTML = `
      <div class="publish-page">
        <div class="d-options">
          <div class="d-option">虚构演绎，仅供娱乐</div>
          <div class="d-option" id="opt-ai">笔记含AI合成内容</div>
        </div>
        <div class="original-wrapper">
          <div class="custom-switch-card">
            <div class="d-switch" id="xhs-orig-sw"></div>
          </div>
        </div>
        <div class="post-time-switch-container">
          <span class="custom-switch-text-content" id="switch-label">定时发布</span>
          <div class="d-switch" id="xhs-sched-sw"></div>
        </div>
        <div class="post-time-wrapper">
          <input class="d-text" placeholder="" id="xhs-sched-dt-live" />
        </div>
        <button id="bottom-sched-btn" type="button">定时发布</button>
      </div>
    `;
    for (const el of wLive.document.querySelectorAll('.publish-page, .publish-page *')) {
      mockRect(el, { left: 100, top: 200, width: 200, height: 36 });
    }
    wLive.eval(RADAR_SRC);

    assert.equal(
      wLive.__gps.resolveLocator(xhsPage.overlays.content_type_dropdown.locators.content_type_option_ai).el.id,
      'opt-ai'
    );
    const origHit = wLive.__gps.resolveLocator(xhsPage.locators.original_switch);
    assert.equal(origHit.found, true);
    assert.equal(origHit.el.id, 'xhs-orig-sw');
    assert.equal((xhsPage.locators.original_switch.rejected || []).includes('.custom-switch-card .d-switch'), false);
    assert.equal(wLive.__gps.resolveLocator(xhsPage.locators.schedule_switch).el.id, 'xhs-sched-sw');
    const liveDtHit = wLive.__gps.resolveLocator(xhsPage.locators.schedule_time_input);
    assert.equal(liveDtHit.found, true);
    assert.equal(liveDtHit.match_level, 'exact');
    assert.equal(liveDtHit.el.id, 'xhs-sched-dt-live');

    // Fallback 0: .post-time-wrapper input without .d-text class
    wLive.document.getElementById('xhs-sched-dt-live').className = '';
    const wrapperFallbackHit = wLive.__gps.resolveLocator(xhsPage.locators.schedule_time_input);
    assert.equal(wrapperFallbackHit.found, true);
    assert.equal(wrapperFallbackHit.match_level, 'stable');
    assert.equal(wrapperFallbackHit.el.id, 'xhs-sched-dt-live');

    const submitHit = wLive.__gps.resolveLocator(xhsPage.locators.schedule_publish_btn);
    assert.equal(submitHit.found, true);
    assert.equal(submitHit.el.id, 'bottom-sched-btn', 'Must resolve strictly to role:button[name="定时发布"], NEVER the switch label');
    wLive.__gps.dispose();
    wLive.close();

    // 2. Legacy layout fallback: input nested directly inside .post-time-switch-container without .post-time-wrapper
    const wLegacy = new Window({ url: 'https://creator.xiaohongshu.com/publish/publish?from=tab_switch', width: 1280, height: 800 });
    wLegacy.document.documentElement.lang = 'zh-CN';
    wLegacy.document.body.innerHTML = `
      <div class="publish-page">
        <div class="post-time-switch-container">
          <span class="custom-switch-text-content" id="switch-label">定时发布</span>
          <div class="d-switch" id="xhs-sched-sw"></div>
          <input class="d-text" type="text" id="xhs-sched-dt-legacy" />
        </div>
      </div>
    `;
    for (const el of wLegacy.document.querySelectorAll('.publish-page, .publish-page *')) {
      mockRect(el, { left: 100, top: 200, width: 200, height: 36 });
    }
    wLegacy.eval(RADAR_SRC);

    const legacyDtHit = wLegacy.__gps.resolveLocator(xhsPage.locators.schedule_time_input);
    assert.equal(legacyDtHit.found, true);
    assert.equal(legacyDtHit.match_level, 'stable');
    assert.equal(legacyDtHit.el.id, 'xhs-sched-dt-legacy');
    wLegacy.__gps.dispose();
    wLegacy.close();
  });

  await t.test('WeChat MP: resolves js_reward_switch, publish_settings_modal switches, secondary 继续发表, and admin_qr_verify_gate safeqrcode', () => {
    const mpSite = readJson('weixin.qq.com/mp/selectors.json');
    const mpPage = mpSite.pages.article_editor;

    assert.equal(mpSite.id, 'weixin.qq.com/mp');

    const w = new Window({ url: 'https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2&action=edit', width: 1280, height: 800 });
    w.document.documentElement.lang = 'zh-CN';
    w.document.body.innerHTML = `
      <div class="weui-desktop-dialog_img-picker">
        <div class="weui-desktop-img-picker__img-thumb" id="thumb-1"></div>
      </div>
      <div class="claim__original-dialog">
        <input id="js_reward_switch" type="checkbox" checked />
      </div>
      <div class="weui-desktop-dialog" role="dialog" aria-modal="true">
        <div class="setting-row"><span>群发通知</span><input id="sw-notify" type="checkbox" role="switch" /></div>
        <div class="setting-row"><span>定时发表</span><input id="sw-sched" type="checkbox" role="switch" class="weui-desktop-switch__input" /></div>
        <button id="modal-pub-btn" type="button">发表</button>
      </div>
      <div class="weui-desktop-dialog">
        <p>未开启群发通知，确认继续发表？</p>
        <button id="continue-pub-btn" type="button">继续发表</button>
      </div>
      <div class="dialog_wrp" id="qr-dlg">
        <h3>微信验证</h3>
        <img id="qr-img" src="https://mp.weixin.qq.com/safeqrcode?ticket=demo" />
      </div>
    `;
    for (const el of w.document.querySelectorAll('body *')) {
      mockRect(el, { left: 100, top: 100, width: 220, height: 36 });
    }
    w.eval(RADAR_SRC);

    assert.equal(w.__gps.resolveLocator(mpPage.overlays.cover_picker_modal.locators.cover_picker_thumb_item).el.id, 'thumb-1');
    assert.equal(w.__gps.resolveLocator(mpPage.overlays.original_modal.locators.original_reward_switch).el.id, 'js_reward_switch');
    assert.equal(w.__gps.resolveLocator(mpPage.overlays.publish_settings_modal.locators.mass_notify_switch).el.id, 'sw-notify');
    assert.equal(w.__gps.resolveLocator(mpPage.overlays.publish_settings_modal.locators.schedule_publish_switch).el.id, 'sw-sched');
    assert.equal(w.__gps.resolveLocator(mpPage.overlays.publish_settings_modal.locators.publish_modal_submit_btn).el.id, 'modal-pub-btn');
    assert.equal(w.__gps.resolveLocator(mpPage.overlays.publish_secondary_confirm_modal.locators.publish_continue_btn).el.id, 'continue-pub-btn');
    assert.equal(w.__gps.resolveLocator(mpPage.overlays.admin_verify_qr_modal.locators.admin_verify_qr_dialog).el.id, 'qr-dlg');
    assert.equal(w.__gps.resolveLocator(mpPage.overlays.admin_verify_qr_modal.locators.admin_verify_qr_img).el.id, 'qr-img');
    w.__gps.dispose();
    w.close();
  });
});
