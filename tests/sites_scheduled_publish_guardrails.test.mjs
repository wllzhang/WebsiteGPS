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
  await t.test('Douyin: resolves schedule_time_input, Semi DatePicker HH:MM tab, and + 上传封面 trigger', () => {
    const dyPage = readJson('douyin.com/creator/pages/canonical/upload_publish.json');
    const dyCap = readJson('douyin.com/creator/capabilities/publish_video/capability.json');

    assert.ok(dyCap.inputSchema.properties.schedule_time);
    assert.equal(dyPage.locators.schedule_time_input.fingerprint, undefined);

    const w = new Window({ url: 'https://creator.douyin.com/creator-micro/content/publish', width: 1280, height: 680 });
    w.document.documentElement.lang = 'zh-CN';
    w.document.body.innerHTML = `
      <div id="root">
        <input id="sched-input" placeholder="日期和时间" value="2026-12-17 09:30" />
        <div class="semi-portal-inner">
          <div class="datepicker-footer"><span id="hhmm-tab">09:30</span></div>
        </div>
        <div role="dialog" id="cover-dlg">
          <div class="upload-tips-wrapper"><span id="plus-upload">+ 上传封面</span></div>
        </div>
      </div>
    `;
    mockRect(w.document.body, { left: 0, top: 0, width: 1280, height: 680 });
    mockRect(w.document.getElementById('sched-input'), { left: 300, top: 500, width: 220, height: 32 });
    mockRect(w.document.querySelector('.semi-portal-inner'), { left: 300, top: 200, width: 280, height: 280 });
    mockRect(w.document.getElementById('hhmm-tab'), { left: 360, top: 440, width: 48, height: 24 });
    mockRect(w.document.getElementById('plus-upload'), { left: 500, top: 300, width: 96, height: 24 });
    w.eval(RADAR_SRC);

    assert.equal(w.__gps.resolveLocator(dyPage.locators.schedule_time_input).el.id, 'sched-input');
    assert.equal(
      w.__gps.resolveLocator(dyPage.overlays.schedule_datepicker_popover.locators.schedule_time_tab).el.id,
      'hhmm-tab'
    );
    assert.equal(
      w.__gps.resolveLocator(dyPage.overlays.cover_studio_modal.locators.cover_modal_upload_tab).el.id,
      'plus-upload'
    );
    w.__gps.dispose();
    w.close();
  });

  await t.test('WeChat Channels: resolves schedule_radio_timed & schedule_time_input in shadow:wujie-app and documents whitelist/mutex/account-gated rules', () => {
    const chPage = readJson('weixin.qq.com/channels/pages/canonical/post_create.json');
    const chCap = readJson('weixin.qq.com/channels/capabilities/publish_post/capability.json');

    assert.ok(chCap.inputSchema.properties.schedule_time);
    assert.ok(chCap.constraints.rules.some((r) => r.field === 'title' && r.kind === 'format'));
    assert.ok(chCap.constraints.rules.some((r) => r.field === 'schedule_time' && r.kind === 'mutex'));
    assert.ok(chCap.constraints.rules.some((r) => r.field === 'original' && r.kind === 'custom'));
    assert.equal(chPage.locators.schedule_radio_timed.fingerprint, undefined);

    const w = new Window({ url: 'https://channels.weixin.qq.com/platform/post/create', width: 1280, height: 800 });
    w.document.body.innerHTML = `<wujie-app id="ch"></wujie-app>`;
    const sr = w.document.getElementById('ch').attachShadow({ mode: 'open' });
    sr.innerHTML = `
      <div class="post-time-wrap">
        <label class="weui-desktop-form__check-label"><input id="rad-now" type="radio" class="weui-desktop-form__radio" /><span>不定时</span></label>
        <label class="weui-desktop-form__check-label"><input id="rad-sched" type="radio" class="weui-desktop-form__radio" /><span>定时发表</span></label>
        <input id="sched-dt" type="text" placeholder="请选择发表时间" />
      </div>
    `;
    for (const el of sr.querySelectorAll('label, input, span')) {
      mockRect(el, { left: 100, top: 200, width: 140, height: 32 });
    }
    w.eval(RADAR_SRC);

    assert.equal(w.__gps.resolveLocator(chPage.locators.schedule_radio_timed).el.id, 'rad-sched');
    assert.equal(w.__gps.resolveLocator(chPage.locators.schedule_time_input).el.id, 'sched-dt');
    w.__gps.dispose();
    w.close();
  });

  await t.test('Bilibili: resolves span.submit-add fallback, .statement-main li.bcc-option fallback, geetest checkpoint & submit_success_banner', () => {
    const blPage = readJson('bilibili.com/member/pages/canonical/video_upload.json');
    const blCap = readJson('bilibili.com/member/capabilities/publish_video/capability.json');

    assert.ok(blCap.inputSchema.properties.schedule_time);
    assert.ok(blCap.modes.includes('checkpoint'));
    assert.equal(blCap.checkpoints[0].id, 'geetest_captcha_gate');
    assert.equal(blCap.checkpoints[0].kind, 'captcha_gate');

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

  await t.test('Xiaohongshu: disambiguates in-form schedule_switch vs bottom AX schedule_publish_btn and resolves content_type_option_ai', () => {
    const xhsPage = readJson('xiaohongshu.com/creator/pages/canonical/publish_note.json');
    const xhsCap = readJson('xiaohongshu.com/creator/capabilities/publish_note/capability.json');

    assert.ok(xhsCap.inputSchema.properties.schedule_time);
    assert.ok(xhsCap.constraints.rules.some((r) => r.field === 'topics' && r.description.includes('新建话题')));

    const w = new Window({ url: 'https://creator.xiaohongshu.com/publish/publish?from=tab_switch', width: 1280, height: 800 });
    w.document.documentElement.lang = 'zh-CN';
    w.document.body.innerHTML = `
      <div class="publish-page">
        <div class="d-options">
          <div class="d-option">虚构演绎，仅供娱乐</div>
          <div class="d-option" id="opt-ai">笔记含AI合成内容</div>
        </div>
        <div class="post-time-switch-container">
          <span class="custom-switch-text-content" id="switch-label">定时发布</span>
          <div class="d-switch" id="xhs-sched-sw"></div>
          <input class="d-text" type="text" id="xhs-sched-dt" />
        </div>
        <button id="bottom-sched-btn" type="button">定时发布</button>
      </div>
    `;
    for (const el of w.document.querySelectorAll('.publish-page, .publish-page *')) {
      mockRect(el, { left: 100, top: 200, width: 200, height: 36 });
    }
    w.eval(RADAR_SRC);

    assert.equal(
      w.__gps.resolveLocator(xhsPage.overlays.content_type_dropdown.locators.content_type_option_ai).el.id,
      'opt-ai'
    );
    assert.equal(w.__gps.resolveLocator(xhsPage.locators.schedule_switch).el.id, 'xhs-sched-sw');
    assert.equal(w.__gps.resolveLocator(xhsPage.locators.schedule_time_input).el.id, 'xhs-sched-dt');
    const submitHit = w.__gps.resolveLocator(xhsPage.locators.schedule_publish_btn);
    assert.equal(submitHit.found, true);
    assert.equal(submitHit.el.id, 'bottom-sched-btn', 'Must resolve strictly to role:button[name="定时发布"], NEVER the switch label');
    w.__gps.dispose();
    w.close();
  });

  await t.test('WeChat MP: resolves js_reward_switch, publish_settings_modal switches, secondary 继续发表, and admin_qr_verify_gate safeqrcode', () => {
    const mpPage = readJson('weixin.qq.com/mp/pages/parameterized/article_editor.json');
    const mpCap = readJson('weixin.qq.com/mp/capabilities/publish_article/capability.json');

    assert.ok(mpCap.inputSchema.properties.no_mass_notify);
    assert.ok(mpCap.inputSchema.properties.schedule_time);
    assert.ok(mpCap.modes.includes('checkpoint'));
    assert.equal(mpCap.checkpoints[0].id, 'admin_qr_verify_gate');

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
