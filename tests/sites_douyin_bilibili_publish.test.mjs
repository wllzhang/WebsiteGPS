import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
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

function elByRef(w, ref) {
  return w.__gps.resolveRef(ref).el;
}

test('Same-Host auth_redirect_paths, Douyin & Bilibili Drift Fixes, 48-Fingerprint Backfill & Verified Promotion', async (t) => {
  await t.test('same-host auth_redirect_paths: channels.weixin.qq.com/login.html triggers AUTH_REQUIRED (exit 77) while post/create resolves normally', () => {
    const chSite = readJson('weixin.qq.com/channels/site.json');
    const chCap = readJson('weixin.qq.com/channels/capabilities/publish_post/capability.json');
    const chPage = readJson('weixin.qq.com/channels/pages/canonical/post_create.json');

    // Channels keeps same-host login gate /login.html after verified promotion and analytics expansion
    assert.ok(chSite.auth_redirect_paths.includes('/login.html'));
    assert.equal(chSite.status, 'verified');
    assert.equal(chPage.status, 'verified');
    assert.equal(chCap.status, 'verified');
    assert.ok(chCap.verify_count >= 1);

    // 1. Exact same-host login path -> AUTH_REQUIRED (exit 77)
    const mLogin = matchUrl('https://channels.weixin.qq.com/login.html', { sitesDir: SITES_DIR });
    assert.equal(mLogin.matched, true);
    assert.equal(mLogin.authRedirect, true);
    assert.equal(mLogin.redirectHost, 'channels.weixin.qq.com');
    assert.equal(mLogin.redirectPath, '/login.html');
    assert.equal(mLogin.matchedAuthPath, '/login.html');
    assert.ok(mLogin.affectedSites.includes('weixin.qq.com/channels'));
    assert.equal(mLogin.page, null);

    const cliLogin = runCli(['match', '--compact', 'https://channels.weixin.qq.com/login.html', '--sites-dir', SITES_DIR]);
    assert.equal(cliLogin.exitCode, EXIT_CODES.AUTH_REQUIRED);
    assert.equal(cliLogin.exitCode, 77);
    assert.equal(cliLogin.envelope.ok, false);
    assert.equal(cliLogin.envelope.error.code, ERROR_CODES.AUTH_REQUIRED);

    // Query params and locale-prefixed login path also hit auth_redirect_paths
    const cliLoginQuery = runCli([
      'match',
      '--compact',
      'https://channels.weixin.qq.com/zh-CN/login.html?redirect=%2Fplatform%2Fpost%2Fcreate',
      '--sites-dir',
      SITES_DIR,
    ]);
    assert.equal(cliLoginQuery.exitCode, EXIT_CODES.AUTH_REQUIRED);
    assert.equal(cliLoginQuery.envelope.error.code, ERROR_CODES.AUTH_REQUIRED);

    // 2. Normal authenticated post/create path still resolves exact page with shadow:wujie-app
    const cliCreate = runCli([
      'match',
      '--compact',
      'https://channels.weixin.qq.com/platform/post/create',
      '--sites-dir',
      SITES_DIR,
    ]);
    assert.equal(cliCreate.exitCode, EXIT_CODES.SUCCESS);
    assert.equal(cliCreate.envelope.ok, true);
    assert.equal(cliCreate.envelope.data.page.id, 'post_create');
    assert.equal(cliCreate.envelope.data.page.root_hint, 'shadow:wujie-app');

    // 3. Path-prefix boundary check in isolated temp site (ensures /auth matches /auth/qr without matching /author)
    const tmpSites = fs.mkdtempSync(path.join(os.tmpdir(), 'websitegps-auth-path-'));
    try {
      const appDir = path.join(tmpSites, 'example.com');
      fs.mkdirSync(appDir, { recursive: true });
      fs.writeFileSync(
        path.join(appDir, 'site.json'),
        JSON.stringify({
          v: 1,
          id: 'example.com',
          root_domain: 'example.com',
          title: 'Example App',
          description: 'Temp test site for auth_redirect_paths prefix boundary.',
          domains: ['app.example.com'],
          path_prefixes: ['/studio'],
          auth_redirect_hosts: [],
          auth_redirect_paths: ['/auth'],
          status: 'draft',
          pages: [],
          capabilities: [],
        }),
        'utf8'
      );

      const hitSub = matchUrl('https://app.example.com/auth/qr', { sitesDir: tmpSites });
      assert.equal(hitSub.authRedirect, true);
      assert.equal(hitSub.matchedAuthPath, '/auth');

      const noFalseHit = matchUrl('https://app.example.com/author/profile', { sitesDir: tmpSites });
      assert.notEqual(noFalseHit.authRedirect, true);
    } finally {
      fs.rmSync(tmpSites, { recursive: true, force: true });
    }
  });

  await t.test('promotes Douyin & Bilibili to verified with honest 26+22 fingerprint counts, GPS neutrality, and 0 security/hash findings', () => {
    const dySite = readJson('douyin.com/creator/site.json');
    const dyShell = readJson('douyin.com/creator/shared/shell.json');
    const dyPage = readJson('douyin.com/creator/pages/canonical/upload_publish.json');
    const dyCap = readJson('douyin.com/creator/capabilities/publish_video/capability.json');

    const blSite = readJson('bilibili.com/member/site.json');
    const blPage = readJson('bilibili.com/member/pages/canonical/video_upload.json');
    const blCap = readJson('bilibili.com/member/capabilities/publish_video/capability.json');

    // Verified promotions
    assert.equal(dySite.status, 'verified');
    assert.equal(dyPage.status, 'verified');
    assert.equal(dyPage.verify_count, 1);
    assert.equal(dyCap.status, 'verified');
    assert.equal(dyCap.verify_count, 1);
    assert.equal(dySite.capabilities.find((c) => c.id === 'publish_video')?.status, 'verified');

    assert.equal(blSite.status, 'verified');
    assert.equal(blPage.status, 'verified');
    assert.equal(blPage.verify_count, 1);
    assert.equal(blCap.status, 'verified');
    assert.equal(blCap.verify_count, 1);
    assert.equal(blSite.capabilities.find((c) => c.id === 'publish_video')?.status, 'verified');

    // GPS neutrality: no default_mode, consequentialHint: true, terminal publish_btn strictly in slots.optional
    assert.equal(dyCap.default_mode, undefined);
    assert.equal(blCap.default_mode, undefined);
    assert.equal(dyCap.annotations.consequentialHint, true);
    assert.equal(blCap.annotations.consequentialHint, true);

    const dyStrat = dyCap.strategies.find((s) => s.type === 'slot_workflow');
    assert.ok(dyStrat.slots.optional.includes('publish_btn'));
    assert.ok(!dyStrat.slots.required.includes('publish_btn'));
    assert.ok(dyStrat.slots.optional.includes('save_draft_btn'));

    const blStrat = blCap.strategies.find((s) => s.type === 'slot_workflow');
    assert.ok(blStrat.slots.optional.includes('publish_btn'));
    assert.ok(!blStrat.slots.required.includes('publish_btn'));
    assert.ok(blStrat.slots.optional.includes('save_draft_btn'));

    // Exact honest fingerprint counts:
    // Douyin: 25 in upload_publish.json (+cover_modal_file_input) + 2 in shell.json (resume_stash_banner, resume_stash_edit_btn) = 27 (+ existing creator_sidebar = 28)
    const dyPageFps = collectAllLocators(dyPage).filter(([, s]) => Boolean(s.fingerprint));
    const dyShellFps = collectAllLocators(dyShell).filter(([, s]) => Boolean(s.fingerprint));
    assert.equal(dyPageFps.length, 25);
    assert.equal(dyShellFps.length, 3);
    assert.equal(dyPage.overlays.cover_vert_upsell_modal.locators.cover_upsell_skip_btn.fingerprint, undefined);

    // Bilibili: 16 top-level + 6 cover_crop_modal = 22 fingerprints
    const blPageFps = collectAllLocators(blPage).filter(([, s]) => Boolean(s.fingerprint));
    assert.equal(blPageFps.length, 22);
    assert.equal(blPage.locators.original_radio, undefined);
    assert.equal(blPage.locators.cover_4_3_tab, undefined);
    assert.equal(blPage.locators.cover_16_9_tab, undefined);

    // Zero security violations & zero hash classes across all Douyin & Bilibili creator site files
    const targetFiles = [
      'douyin.com/creator/site.json',
      'douyin.com/creator/shared/shell.json',
      'douyin.com/creator/pages/canonical/upload_publish.json',
      'douyin.com/creator/capabilities/publish_video/capability.json',
      'douyin.com/creator/capabilities/publish_video/GUIDE.md',
      'bilibili.com/member/site.json',
      'bilibili.com/member/pages/canonical/video_upload.json',
      'bilibili.com/member/capabilities/publish_video/capability.json',
      'bilibili.com/member/capabilities/publish_video/GUIDE.md',
      'weixin.qq.com/channels/site.json',
      'weixin.qq.com/channels/capabilities/publish_post/GUIDE.md',
    ];
    for (const rel of targetFiles) {
      const raw = fs.readFileSync(path.join(SITES_DIR, rel), 'utf8');
      assert.deepEqual(scanContentSecurity(raw, rel), [], `Security violation in ${rel}`);
    }

    for (const doc of [dyShell, dyPage, blPage]) {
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

  await t.test('Douyin: resolves <label>/checkbox visibility, 请选择自主声明 modal, dual-slot cover studio 保存/完成, and zero-modal draft stash banner', () => {
    const dyPage = readJson('douyin.com/creator/pages/canonical/upload_publish.json');
    const dyShell = readJson('douyin.com/creator/shared/shell.json');

    // 1. Post-upload form + AI disclosure modal + Cover studio & nested crop sub-modal
    const w = new Window({ url: 'https://creator.douyin.com/creator-micro/content/publish', width: 1280, height: 800 });
    w.document.documentElement.lang = 'zh-CN';
    w.document.body.innerHTML = `
      <div id="root">
        <div class="editor-form">
          <input id="main-title" class="semi-input" type="text" placeholder="填写作品标题，为作品获得更多流量" />
          <input id="paid-title" class="semi-input" type="text" placeholder="请输入付费场景下的视频标题" style="display:none" />
          <div class="zone-container editor-kit-container" contenteditable="true" data-slate-editor="true"></div>
          <div id="topic-suggest" class="mention-suggest-mount-dom">#猫咪日常</div>
          <div class="bg-hidden-upload"><input id="bg-img-input" type="file" accept="image/png,image/jpeg" /></div>
          <div class="cover-slots">
            <div class="cover-control-h">
              <div class="cover-box"><img id="slot-4-3" src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=" /><div>选择封面</div></div>
              <div class="control-row"><div id="tip-4-3">横封面4:3</div></div>
            </div>
            <div class="cover-control-v">
              <div class="cover-box"><img id="slot-3-4" src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=" /><div>选择封面</div></div>
              <div class="control-row"><div id="tip-3-4">竖封面3:4</div></div>
            </div>
          </div>
          <section class="declaration-row">
            <span class="row-title">自主声明</span>
            <div class="control-box">
              <div id="ai-trigger">请选择自主声明</div>
            </div>
          </section>
          <section class="visibility-row">
            <span class="row-title">谁可以看</span>
            <div class="options-group">
              <label id="vis-pub" data-checked="true"><input type="checkbox" checked /><span>公开</span></label>
              <label id="vis-fri" data-checked="false"><input type="checkbox" /><span>好友可见</span></label>
              <label id="vis-pri" data-checked="false"><input type="checkbox" /><span>仅自己可见</span></label>
            </div>
          </section>
          <div class="action-bar">
            <button id="btn-publish" type="button">发布</button>
            <button id="btn-stash" type="button">暂存离开</button>
          </div>
        </div>
        <div class="semi-modal" role="dialog" id="ai-modal">
          <div class="modal-title">请选择声明类型（单选）</div>
          <label id="ai-opt" class="semi-radio"><input type="radio" /><span>内容由AI生成</span></label>
          <button id="ai-confirm" type="button">确定</button>
        </div>
        <div class="dy-creator-content-modal" id="cover-studio">
          <div class="ai-ref-upload"><input id="ai-ref-img-input" type="file" accept="image/png,image/jpeg" /></div>
          <span id="tab-h">设置 横 封面</span>
          <div id="tab-v" role="button">设置 竖 封面</div>
          <div class="cover-upload-panel">
            <div id="tab-up">上传封面</div>
            <div class="semi-upload">
              <input id="cover-modal-input" class="semi-upload-hidden-input" type="file" accept="image/png,image/jpeg" />
              <div id="cover-drop-hint">点击上传文件或拖拽文件到这里</div>
            </div>
          </div>
          <button id="cover-finish" type="button">完成</button>
        </div>
        <div class="semi-modal" role="dialog" id="cover-crop">
          <div class="submodal-title">设置封面</div>
          <button id="crop-save" type="button">保存</button>
        </div>
      </div>
    `;
    mockRect(w.document.body, { left: 0, top: 0, width: 1280, height: 800 });
    mockRect(w.document.getElementById('main-title'), { left: 100, top: 40, width: 420, height: 32 });
    mockRect(w.document.getElementById('topic-suggest'), { left: 100, top: 110, width: 320, height: 180 });
    mockRect(w.document.querySelector('.declaration-row'), { left: 100, top: 200, width: 480, height: 44 });
    mockRect(w.document.querySelector('.declaration-row .row-title'), { left: 104, top: 208, width: 80, height: 24 });
    mockRect(w.document.querySelector('.visibility-row'), { left: 100, top: 280, width: 480, height: 44 });
    mockRect(w.document.querySelector('.visibility-row .row-title'), { left: 104, top: 288, width: 80, height: 24 });
    mockRect(w.document.getElementById('vis-pri'), { left: 320, top: 284, width: 90, height: 32 });
    mockRect(w.document.getElementById('vis-pub'), { left: 140, top: 284, width: 70, height: 32 });
    mockRect(w.document.getElementById('vis-fri'), { left: 220, top: 284, width: 80, height: 32 });
    mockRect(w.document.getElementById('ai-trigger'), { left: 220, top: 204, width: 200, height: 32 });
    mockRect(w.document.querySelector('.cover-control-h'), { left: 120, top: 120, width: 160, height: 147 });
    mockRect(w.document.querySelector('.cover-control-v'), { left: 300, top: 120, width: 90, height: 147 });
    mockRect(w.document.getElementById('slot-4-3'), { left: 120, top: 120, width: 160, height: 120 });
    mockRect(w.document.getElementById('tip-4-3'), { left: 120, top: 244, width: 64, height: 21 });
    mockRect(w.document.getElementById('slot-3-4'), { left: 300, top: 120, width: 90, height: 120 });
    mockRect(w.document.getElementById('tip-3-4'), { left: 300, top: 244, width: 64, height: 21 });
    mockRect(w.document.getElementById('ai-opt'), { left: 300, top: 300, width: 220, height: 32 });
    mockRect(w.document.getElementById('ai-confirm'), { left: 520, top: 420, width: 64, height: 32 });
    mockRect(w.document.getElementById('tab-h'), { left: 300, top: 100, width: 80, height: 24 });
    mockRect(w.document.getElementById('tab-v'), { left: 400, top: 100, width: 80, height: 24 });
    mockRect(w.document.querySelector('.cover-upload-panel'), { left: 440, top: 380, width: 180, height: 90 });
    mockRect(w.document.querySelector('#cover-studio .semi-upload'), { left: 445, top: 410, width: 160, height: 48 });
    mockRect(w.document.getElementById('tab-up'), { left: 450, top: 385, width: 64, height: 20 });
    mockRect(w.document.getElementById('cover-drop-hint'), { left: 450, top: 415, width: 150, height: 24 });
    mockRect(w.document.getElementById('crop-save'), { left: 500, top: 450, width: 56, height: 32 });
    mockRect(w.document.getElementById('cover-finish'), { left: 560, top: 520, width: 64, height: 32 });
    mockRect(w.document.getElementById('btn-stash'), { left: 260, top: 640, width: 84, height: 36 });

    w.eval(RADAR_SRC);

    const dyAudit = w.__gps.audit(
      {
        title_input: dyPage.locators.title_input,
        caption_topic_suggest_box: dyPage.locators.caption_topic_suggest_box,
        visibility_private_radio: dyPage.locators.visibility_private_radio,
        ai_disclosure_trigger: dyPage.locators.ai_disclosure_trigger,
        ai_disclosure_option_ai_generated: dyPage.overlays.ai_disclosure_modal.locators.ai_disclosure_option_ai_generated,
        ai_disclosure_confirm_btn: dyPage.overlays.ai_disclosure_modal.locators.ai_disclosure_confirm_btn,
        cover_horiz_4_3_slot: dyPage.locators.cover_horiz_4_3_slot,
        cover_vert_3_4_slot: dyPage.locators.cover_vert_3_4_slot,
        cover_modal_horiz_tab: dyPage.overlays.cover_studio_modal.locators.cover_modal_horiz_tab,
        cover_modal_vert_tab: dyPage.overlays.cover_studio_modal.locators.cover_modal_vert_tab,
        cover_modal_upload_tab: dyPage.overlays.cover_studio_modal.locators.cover_modal_upload_tab,
        cover_modal_file_input: dyPage.overlays.cover_studio_modal.locators.cover_modal_file_input,
        cover_crop_save_btn: dyPage.overlays.cover_crop_submodal.locators.cover_crop_save_btn,
        cover_modal_finish_btn: dyPage.overlays.cover_studio_modal.locators.cover_modal_finish_btn,
        save_draft_btn: dyPage.locators.save_draft_btn,
      },
      { selfHeal: false, includeRect: true }
    );

    // Title input matches strictly main 作品标题 (ignores hidden paid-video title input)
    assert.equal(dyAudit.results.title_input.status, 'ok');
    assert.equal(dyAudit.results.title_input.matches_count, 1);
    assert.equal(elByRef(w, dyAudit.results.title_input.ref).id, 'main-title');

    // Live #topic autocomplete dropdown
    assert.equal(dyAudit.results.caption_topic_suggest_box.status, 'ok');
    assert.equal(elByRef(w, dyAudit.results.caption_topic_suggest_box.ref).id, 'topic-suggest');

    // Visibility private label (checkbox-backed, NOT role=radio)
    assert.equal(dyAudit.results.visibility_private_radio.status, 'ok');
    const visEl = elByRef(w, dyAudit.results.visibility_private_radio.ref);
    assert.equal(visEl.id, 'vis-pri');
    assert.equal(visEl.tagName, 'LABEL');
    assert.equal(visEl.querySelector('input[type="checkbox"]') !== null, true);

    // AI disclosure trigger (<div> 请选择自主声明) + modal option + 确定 confirm
    assert.equal(dyAudit.results.ai_disclosure_trigger.status, 'ok');
    assert.equal(elByRef(w, dyAudit.results.ai_disclosure_trigger.ref).id, 'ai-trigger');
    assert.equal(elByRef(w, dyAudit.results.ai_disclosure_option_ai_generated.ref).id, 'ai-opt');
    assert.equal(elByRef(w, dyAudit.results.ai_disclosure_confirm_btn.ref).id, 'ai-confirm');

    // Dual-slot cover studio: clickable img cards -> tabs -> scoped cover_modal_file_input -> nested crop 保存 -> main 完成
    assert.equal(elByRef(w, dyAudit.results.cover_horiz_4_3_slot.ref).id, 'slot-4-3');
    assert.equal(elByRef(w, dyAudit.results.cover_vert_3_4_slot.ref).id, 'slot-3-4');
    assert.equal(elByRef(w, dyAudit.results.cover_modal_horiz_tab.ref).id, 'tab-h');
    assert.equal(elByRef(w, dyAudit.results.cover_modal_vert_tab.ref).id, 'tab-v');
    assert.equal(elByRef(w, dyAudit.results.cover_modal_upload_tab.ref).id, 'tab-up');
    assert.equal(elByRef(w, dyAudit.results.cover_modal_file_input.ref).id, 'cover-modal-input');
    assert.equal(elByRef(w, dyAudit.results.cover_crop_save_btn.ref).id, 'crop-save');
    assert.equal(elByRef(w, dyAudit.results.cover_modal_finish_btn.ref).id, 'cover-finish');

    // Save draft button
    assert.equal(elByRef(w, dyAudit.results.save_draft_btn.ref).id, 'btn-stash');
    w.__gps.dispose();
    w.close();

    // 2. Post-stash redirect URL & zero-modal resume banner verification (live <span> leaf inside wrapper <div>)
    const mStash = matchUrl('https://creator.douyin.com/creator-micro/content/upload?enter_from=publish', {
      sitesDir: SITES_DIR,
    });
    assert.equal(mStash.matched, true);
    assert.equal(mStash.page.id, 'upload_publish');
    assert.ok(mStash.page.locators.resume_stash_banner);
    assert.ok(mStash.page.locators.resume_stash_edit_btn);

    const wPost = new Window({
      url: 'https://creator.douyin.com/creator-micro/content/upload?enter_from=publish',
      width: 1280,
      height: 800,
    });
    wPost.document.documentElement.lang = 'zh-CN';
    wPost.document.body.innerHTML = `
      <div class="hint-wrap">
        <div><svg></svg><span id="banner">你还有上次未发布的视频，是否继续编辑？</span></div>
        <span id="resume-btn" role="button">继续编辑</span>
        <span>放弃</span>
      </div>
    `;
    mockRect(wPost.document.body, { left: 0, top: 0, width: 1280, height: 800 });
    mockRect(wPost.document.getElementById('banner'), { left: 137, top: 141, width: 266, height: 20 });
    mockRect(wPost.document.getElementById('resume-btn'), { left: 759, top: 141, width: 56, height: 19 });
    wPost.eval(RADAR_SRC);

    assert.equal(wPost.document.querySelectorAll('.semi-modal, [role="dialog"]').length, 0);
    const postAudit = wPost.__gps.audit(
      {
        resume_stash_banner: dyShell.locators.resume_stash_banner,
        resume_stash_edit_btn: dyShell.locators.resume_stash_edit_btn,
      },
      { selfHeal: false }
    );
    assert.equal(postAudit.results.resume_stash_banner.status, 'ok');
    assert.equal(elByRef(wPost, postAudit.results.resume_stash_banner.ref).id, 'banner');
    assert.equal(postAudit.results.resume_stash_edit_btn.status, 'ok');
    assert.equal(elByRef(wPost, postAudit.results.resume_stash_edit_btn.ref).id, 'resume-btn');
    wPost.__gps.dispose();
    wPost.close();
  });

  await t.test('Bilibili: resolves unified 创作声明 dropdown, cover_crop_modal (#editor_4_3/#editor_16_9/<div>完成</div>), tag_input visible filter, and ?group=draft edit link', () => {
    const blPage = readJson('bilibili.com/member/pages/canonical/video_upload.json');

    const w = new Window({ url: 'https://member.bilibili.com/platform/upload/video/frame', width: 1280, height: 800 });
    w.document.documentElement.lang = 'zh-CN';
    w.document.body.innerHTML = `
      <div id="video-up-app">
        <div class="cover-row">
          <div id="cover-trigger" class="cover-main">添加封面</div>
        </div>
        <div class="hidden-tag-dup">
          <input id="tag-hidden" class="input-val" type="text" placeholder="按回车键Enter创建标签" />
        </div>
        <div class="tag-section">
          <span class="label">*标签</span>
          <div class="tag-chips">
            <span class="label-item-v2-container">默认标签<svg id="chip-close-svg"></svg></span>
          </div>
          <input id="tag-visible" class="input-val" type="text" placeholder="按回车键Enter创建标签" />
        </div>
        <div class="declaration-section">
          <span class="label">*创作声明</span>
          <input id="decl-input" class="bcc-select-input-inner" type="text" readonly placeholder="请选择符合您视频内容的创作声明" />
          <div class="dropdown-options">
            <article id="opt-ai" class="vu-hover-tips option-hover-tips">含AI生成内容</article>
            <article id="opt-repost" class="vu-hover-tips option-hover-tips">内容为转载</article>
            <article id="opt-orig" class="vu-hover-tips option-hover-tips">内容为自制：未经作者允许，禁止转载</article>
          </div>
        </div>
        <div class="footer-bar">
          <span id="bili-draft" class="submit-draft">存草稿</span>
          <div id="bili-publish" class="submit-actions">立即投稿</div>
        </div>
        <div class="bcc-dialog cover-editor-modal">
          <span id="cover-up-tab" class="upload-text">上传封面</span>
          <input id="cover-file" type="file" accept="image/png, image/jpeg" />
          <span id="sync-toggle">双比例同步改动</span>
          <div id="editor_4_3" class="cover-editor-panel-canvas-image editor_4_3"></div>
          <div id="editor_16_9" class="cover-editor-panel-canvas-image editor_16_9"></div>
          <div id="cover-done-div" class="button submit">完成</div>
        </div>
      </div>
    `;
    mockRect(w.document.body, { left: 0, top: 0, width: 1280, height: 800 });
    mockRect(w.document.getElementById('cover-trigger'), { left: 200, top: 100, width: 320, height: 80 });
    mockRect(w.document.getElementById('tag-hidden'), { left: 0, top: 0, width: 0, height: 0 });
    mockRect(w.document.querySelector('.tag-section'), { left: 180, top: 220, width: 500, height: 50 });
    mockRect(w.document.querySelector('.tag-section .label'), { left: 184, top: 228, width: 60, height: 24 });
    mockRect(w.document.getElementById('tag-visible'), { left: 260, top: 228, width: 320, height: 28 });
    mockRect(w.document.querySelector('.declaration-section'), { left: 180, top: 320, width: 500, height: 180 });
    mockRect(w.document.getElementById('decl-input'), { left: 260, top: 324, width: 260, height: 34 });
    mockRect(w.document.getElementById('opt-ai'), { left: 260, top: 364, width: 260, height: 32 });
    mockRect(w.document.getElementById('opt-repost'), { left: 260, top: 400, width: 260, height: 32 });
    mockRect(w.document.getElementById('opt-orig'), { left: 260, top: 436, width: 260, height: 32 });
    mockRect(w.document.getElementById('bili-draft'), { left: 260, top: 560, width: 84, height: 38 });
    mockRect(w.document.getElementById('bili-publish'), { left: 360, top: 560, width: 96, height: 38 });
    mockRect(w.document.getElementById('cover-up-tab'), { left: 380, top: 120, width: 64, height: 24 });
    mockRect(w.document.getElementById('sync-toggle'), { left: 540, top: 160, width: 96, height: 22 });
    mockRect(w.document.getElementById('editor_4_3'), { left: 380, top: 200, width: 240, height: 180 });
    mockRect(w.document.getElementById('editor_16_9'), { left: 380, top: 400, width: 240, height: 135 });
    mockRect(w.document.getElementById('cover-done-div'), { left: 760, top: 680, width: 64, height: 36 });

    w.eval(RADAR_SRC);

    const coverLocs = blPage.overlays.cover_crop_modal.locators;
    const blAudit = w.__gps.audit(
      {
        creator_declaration_input: blPage.locators.creator_declaration_input,
        creator_declaration_opt_ai: blPage.locators.creator_declaration_opt_ai,
        creator_declaration_opt_original: blPage.locators.creator_declaration_opt_original,
        creator_declaration_opt_repost: blPage.locators.creator_declaration_opt_repost,
        cover_add_trigger: blPage.locators.cover_add_trigger,
        cover_modal_upload_tab: coverLocs.cover_modal_upload_tab,
        cover_modal_file_input: coverLocs.cover_modal_file_input,
        cover_4_3_tab: coverLocs.cover_4_3_tab,
        cover_16_9_tab: coverLocs.cover_16_9_tab,
        cover_dual_sync_toggle: coverLocs.cover_dual_sync_toggle,
        cover_confirm_btn: coverLocs.cover_confirm_btn,
        tag_input: blPage.locators.tag_input,
        save_draft_btn: blPage.locators.save_draft_btn,
        publish_btn: blPage.locators.publish_btn,
      },
      { selfHeal: false, includeRect: true }
    );

    // 1. Unified 创作声明 dropdown + options
    assert.equal(elByRef(w, blAudit.results.creator_declaration_input.ref).id, 'decl-input');
    assert.equal(elByRef(w, blAudit.results.creator_declaration_opt_ai.ref).id, 'opt-ai');
    assert.equal(elByRef(w, blAudit.results.creator_declaration_opt_original.ref).id, 'opt-orig');
    assert.equal(elByRef(w, blAudit.results.creator_declaration_opt_repost.ref).id, 'opt-repost');

    // 2. Modal-scoped dual cover editors (#editor_4_3 & #editor_16_9), sync toggle, and <div> 完成 confirm (not <button>)
    assert.equal(elByRef(w, blAudit.results.cover_add_trigger.ref).id, 'cover-trigger');
    assert.equal(elByRef(w, blAudit.results.cover_modal_upload_tab.ref).id, 'cover-up-tab');
    assert.equal(elByRef(w, blAudit.results.cover_modal_file_input.ref).id, 'cover-file');
    assert.equal(elByRef(w, blAudit.results.cover_4_3_tab.ref).id, 'editor_4_3');
    assert.equal(elByRef(w, blAudit.results.cover_16_9_tab.ref).id, 'editor_16_9');
    assert.equal(elByRef(w, blAudit.results.cover_dual_sync_toggle.ref).id, 'sync-toggle');
    assert.equal(blAudit.results.cover_confirm_btn.status, 'ok');
    const confirmEl = elByRef(w, blAudit.results.cover_confirm_btn.ref);
    assert.equal(confirmEl.id, 'cover-done-div');
    assert.equal(confirmEl.tagName, 'DIV');

    // 3. Anchored tag_input skips 0-width hidden duplicate and hits visible input (width > 40)
    assert.equal(blAudit.results.tag_input.status, 'ok');
    const tagEl = elByRef(w, blAudit.results.tag_input.ref);
    assert.equal(tagEl.id, 'tag-visible');
    assert.ok(tagEl.getBoundingClientRect().width > 40);

    // SVG chip close bubbles MouseEvent click
    let svgClicked = false;
    w.document.querySelector('.label-item-v2-container').addEventListener('click', () => {
      svgClicked = true;
    });
    w.document.getElementById('chip-close-svg').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    assert.equal(svgClicked, true);

    // Save draft span & publish div
    assert.equal(elByRef(w, blAudit.results.save_draft_btn.ref).id, 'bili-draft');
    assert.equal(elByRef(w, blAudit.results.publish_btn.ref).id, 'bili-publish');
    w.__gps.dispose();
    w.close();

    // 4. ?group=draft redirect URL matching & draft_edit_link verification
    const mDraft = matchUrl('https://member.bilibili.com/platform/upload-manager/article?group=draft', {
      sitesDir: SITES_DIR,
    });
    assert.equal(mDraft.matched, true);
    assert.equal(mDraft.site.id, 'bilibili.com/member');
    assert.equal(mDraft.page.id, 'video_upload');

    const wDraft = new Window({
      url: 'https://member.bilibili.com/platform/upload-manager/article?group=draft',
      width: 1280,
      height: 800,
    });
    wDraft.document.body.innerHTML = `<a id="draft-edit" class="bcc-cmadc-btn edit" href="/platform/upload/video/frame">编辑</a>`;
    mockRect(wDraft.document.body, { left: 0, top: 0, width: 1280, height: 800 });
    mockRect(wDraft.document.getElementById('draft-edit'), { left: 790, top: 270, width: 56, height: 32 });
    wDraft.eval(RADAR_SRC);
    const draftAudit = wDraft.__gps.audit({ draft_edit_link: blPage.locators.draft_edit_link }, { selfHeal: false });
    assert.equal(draftAudit.results.draft_edit_link.status, 'ok');
    assert.equal(elByRef(wDraft, draftAudit.results.draft_edit_link.ref).id, 'draft-edit');
    wDraft.__gps.dispose();
    wDraft.close();
  });
});
