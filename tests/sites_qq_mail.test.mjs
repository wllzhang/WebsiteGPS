import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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

test('QQ Mail (qq.com/mail) Hash-SPA Routing, AUTH_REQUIRED, 32-Fingerprint Backfill & 24/33 Verified', async (t) => {
  await t.test('routes wx.mail.qq.com entry, inbox, compose, saved draft (?mailid=), and drafts (#/list/4) via CLI match --compact', () => {
    const cases = [
      ['https://wx.mail.qq.com/', 'qq.com/mail', 'home', {}],
      ['https://wx.mail.qq.com/home/index', 'qq.com/mail', 'home', {}],
      ['https://wx.mail.qq.com/home/index?sid=redacted_sid_demo', 'qq.com/mail', 'home', {}],
      ['https://wx.mail.qq.com/home/index?sid=redacted_sid_demo#/list/1', 'qq.com/mail', 'home', {}],
      ['https://wx.mail.qq.com/home/index?sid=redacted_sid_demo#/compose', 'qq.com/mail', 'compose', {}],
      [
        'https://wx.mail.qq.com/home/index?sid=redacted_sid_demo#/compose?mailid=ZD_DEMO_001',
        'qq.com/mail',
        'compose',
        { mailid: 'ZD_DEMO_001' },
      ],
      ['https://wx.mail.qq.com/home/index?sid=redacted_sid_demo#/list/4', 'qq.com/mail', 'drafts_list', {}],
      // Non-regression: weixin.qq.com subapps stay isolated from sites/qq.com
      ['https://mp.weixin.qq.com/', 'weixin.qq.com/mp', 'mp_home', {}],
      ['https://channels.weixin.qq.com/platform', 'weixin.qq.com/channels', 'platform_home', {}],
    ];

    for (const [url, expectedSite, expectedPage, expectedParams] of cases) {
      const cli = runCli(['match', '--compact', url, '--sites-dir', SITES_DIR]);
      assert.equal(cli.exitCode, EXIT_CODES.SUCCESS, `Expected exit 0 for ${url}, got ${cli.exitCode}: ${cli.output}`);
      assert.equal(cli.envelope.ok, true, `Expected ok=true for ${url}`);
      assert.equal(cli.envelope.data.site.id, expectedSite, `Wrong site for ${url}`);
      assert.equal(cli.envelope.data.page?.id, expectedPage, `Wrong page for ${url}`);
      assert.deepEqual(cli.envelope.data.page?.params || {}, expectedParams, `Wrong params for ${url}`);
    }

    // Shared shell locators are merged into every matched qq.com/mail page
    const composeMatch = matchUrl('https://wx.mail.qq.com/home/index?sid=demo#/compose', { sitesDir: SITES_DIR });
    assert.ok(composeMatch.sharedLoaded.includes('shared/shell.json'));
    assert.ok(composeMatch.page.locators.shell_user_email_anchor);
    assert.ok(composeMatch.page.locators.sidebar_compose_btn);
    assert.ok(composeMatch.page.locators.compose_subject_input);
    assert.ok(composeMatch.page.locators.send_btn);
  });

  await t.test('qq.com/mail auth_redirect_hosts and auth_redirect_paths deterministically return AUTH_REQUIRED (exit 77)', () => {
    const authCases = [
      ['https://mail.qq.com/', 'mail.qq.com', null],
      ['https://mail.qq.com/cgi-bin/loginpage', 'mail.qq.com', null],
      ['https://ssl.ptlogin2.qq.com/ptqrshow?appid=522005705', 'ssl.ptlogin2.qq.com', null],
      ['https://xui.ptlogin2.qq.com/cgi-bin/xlogin?appid=522005705', 'xui.ptlogin2.qq.com', null],
      ['https://wx.mail.qq.com/cgi-bin/loginpage?t=login', 'wx.mail.qq.com', '/cgi-bin/loginpage'],
      ['https://wx.mail.qq.com/cgi-bin/login', 'wx.mail.qq.com', '/cgi-bin/login'],
      ['https://wx.mail.qq.com/ptlogin?from=mail', 'wx.mail.qq.com', '/ptlogin'],
    ];

    for (const [url, expectedHost, expectedAuthPath] of authCases) {
      const m = matchUrl(url, { sitesDir: SITES_DIR });
      assert.equal(m.matched, true, `Expected matched=true for ${url}`);
      assert.equal(m.authRedirect, true, `Expected authRedirect=true for ${url}`);
      assert.equal(m.redirectHost, expectedHost, `Wrong redirectHost for ${url}`);
      assert.ok(m.affectedSites.includes('qq.com/mail'), `Expected qq.com/mail in affectedSites for ${url}`);
      if (expectedAuthPath) {
        assert.equal(m.matchedAuthPath, expectedAuthPath, `Wrong matchedAuthPath for ${url}`);
      }

      const cli = runCli(['match', '--compact', url, '--sites-dir', SITES_DIR]);
      assert.equal(cli.exitCode, EXIT_CODES.AUTH_REQUIRED, `Expected exit 77 for ${url}`);
      assert.equal(cli.exitCode, 77);
      assert.equal(cli.envelope.ok, false);
      assert.equal(cli.envelope.error.code, ERROR_CODES.AUTH_REQUIRED);
    }
  });

  await t.test('qq.com/mail#compose_email is verified, GPS-neutral, carries 32 sanitized fingerprints, 0 security/hash alerts, and registry reaches 24/33 verified', () => {
    const registry = readJson('registry.json');
    const allCaps = registry.tiers.capabilities;
    const verifiedCaps = allCaps.filter((c) => c.status === 'verified');
    assert.ok(registry.summary.sites >= 17, 'Expected at least 17 root domains in sites/registry.json');
    assert.ok(registry.summary.subapps >= 25, 'Expected at least 25 subapps in sites/registry.json');
    assert.ok(allCaps.length >= 33, 'Expected at least 33 total capabilities in sites/registry.json');
    assert.ok(verifiedCaps.length >= 24, 'Expected at least 24 verified capabilities in sites/registry.json');

    const site = readJson('qq.com/mail/site.json');
    const shell = readJson('qq.com/mail/shared/shell.json');
    const home = readJson('qq.com/mail/pages/canonical/home.json');
    const compose = readJson('qq.com/mail/pages/canonical/compose.json');
    const drafts = readJson('qq.com/mail/pages/canonical/drafts_list.json');
    const cap = readJson('qq.com/mail/capabilities/compose_email/capability.json');
    const regEntry = allCaps.find((c) => c.site_id === 'qq.com/mail' && c.id === 'compose_email');

    // Site & VALIDATOR-GOTCHA-01 compliance
    assert.equal(site.status, 'verified');
    assert.deepEqual(site.domains, ['wx.mail.qq.com']);
    assert.deepEqual(site.path_prefixes, ['/']);
    assert.deepEqual(site.auth_redirect_hosts, ['mail.qq.com', 'ssl.ptlogin2.qq.com', 'xui.ptlogin2.qq.com']);
    assert.deepEqual(site.auth_redirect_paths, ['/cgi-bin/loginpage', '/cgi-bin/login', '/ptlogin']);

    // Capability verified & GPS neutrality
    assert.equal(cap.status, 'verified');
    assert.equal(cap.verify_count, 1);
    assert.equal(cap.default_mode, undefined, 'qq.com/mail#compose_email must omit default_mode');
    assert.deepEqual(cap.modes, ['draft', 'ready_handoff', 'submit']);
    assert.equal(cap.annotations.readOnlyHint, false);
    assert.equal(cap.annotations.consequentialHint, true);
    assert.equal(cap.retry_policy, 'check_first');
    assert.equal(regEntry?.status, 'verified');
    assert.equal(regEntry?.default_mode, null);

    const slotStrat = cap.strategies.find((s) => s.type === 'slot_workflow');
    assert.ok(slotStrat, 'Expected slot_workflow strategy');
    assert.equal(slotStrat.slots.required.includes('send_btn'), false, 'send_btn must NOT be in slots.required');
    assert.equal(slotStrat.slots.optional.includes('send_btn'), true, 'send_btn MUST be in slots.optional');

    // Exact 32 sanitized fingerprints across shell (4) + compose (25) + drafts (3)
    const shellLocs = collectAllLocators(shell);
    const homeLocs = collectAllLocators(home);
    const composeLocs = collectAllLocators(compose);
    const draftsLocs = collectAllLocators(drafts);
    const allLocs = [...shellLocs, ...homeLocs, ...composeLocs, ...draftsLocs];
    assert.equal(shellLocs.length, 4);
    assert.equal(composeLocs.length, 25);
    assert.equal(draftsLocs.length, 3);
    assert.equal(allLocs.length, 32);

    for (const [name, spec] of allLocs) {
      assert.equal(spec.status, 'verified', `Expected verified status on ${name}`);
      assert.ok(spec.fingerprint && typeof spec.fingerprint === 'object', `Missing fingerprint on ${name}`);
      assert.equal('match_text' in spec, false, `Non-schema field match_text found on ${name}`);
      assert.notEqual(spec.fingerprint.bboxNorm, null, `bboxNorm must never be null on ${name}`);
      if (spec.primary?.type === 'css') {
        for (const cls of extractClassTokensFromCss(spec.primary.selector)) {
          assert.equal(isLikelyHashClass(cls), false, `Hash class .${cls} in ${name} primary`);
        }
      }
      for (const cls of spec.fingerprint.semanticClasses || []) {
        assert.equal(isLikelyHashClass(cls), false, `Hash class ${cls} in ${name} semanticClasses`);
      }
      for (const anc of spec.fingerprint.ancestorSig || []) {
        for (const cls of anc.semanticClasses || []) {
          assert.equal(isLikelyHashClass(cls), false, `Hash class ${cls} in ${name} ancestorSig`);
        }
      }
    }

    // Volatile data-mailid stripped from drafts_list_row fingerprint
    assert.equal(drafts.locators.drafts_list_row.fingerprint.stableAttrs['data-mailid'], undefined);
    // compose_normal_attach_input omitted null bboxNorm cleanly
    assert.equal('bboxNorm' in compose.locators.compose_normal_attach_input.fingerprint, false);

    // Security scan across every file in sites/qq.com/mail/
    const qqFiles = [
      'qq.com/mail/site.json',
      'qq.com/mail/shared/shell.json',
      'qq.com/mail/pages/canonical/home.json',
      'qq.com/mail/pages/canonical/compose.json',
      'qq.com/mail/pages/canonical/drafts_list.json',
      'qq.com/mail/capabilities/compose_email/capability.json',
      'qq.com/mail/capabilities/compose_email/GUIDE.md',
    ];
    for (const rel of qqFiles) {
      const raw = fs.readFileSync(path.join(SITES_DIR, rel), 'utf8');
      assert.deepEqual(scanContentSecurity(raw, rel), [], `Security finding in ${rel}`);
      assert.equal(/\bsid=[A-Za-z0-9_-]{6,}/.test(raw), false, `Raw sid= token leaked in ${rel}`);
    }

    // Full repo validateSites: 0 errors, 0 warnings, 0 security violations
    const val = validateSites({ repoRoot: REPO_ROOT, sitesDir: SITES_DIR });
    assert.equal(val.ok, true, JSON.stringify(val.errors, null, 2));
    assert.equal(val.warnings.length, 0, JSON.stringify(val.warnings, null, 2));
    assert.equal(val.securityViolations.length, 0);
  });

  await t.test('dom_radar resolves qq.com/mail shell, compose, narrow-viewport popup, attachment card, and drafts locators offline', () => {
    const shell = readJson('qq.com/mail/shared/shell.json');
    const compose = readJson('qq.com/mail/pages/canonical/compose.json');
    const drafts = readJson('qq.com/mail/pages/canonical/drafts_list.json');

    const w = new Window({ url: 'https://wx.mail.qq.com/home/index#/compose', width: 1280, height: 800 });
    w.document.documentElement.lang = 'zh-CN';
    w.document.body.innerHTML = `
      <div class="xmail-page-root">
        <div class="frame-header">
          <div class="xmail-cmp-profile-btn" role="button" id="profile-btn">
            <div class="profile-user-info"><span class="user-email" id="user-email">sender@example.com</span></div>
          </div>
        </div>
        <div class="frame-sidebar">
          <div class="frame-sidebar-compose-btn" role="button" id="compose-btn">写信</div>
          <div class="frame-sidebar-menu" data-sidebar-dir-id="4" role="button" id="drafts-nav">草稿箱</div>
        </div>
        <div class="mail-compose-page">
          <div class="mail-compose-header">
            <div class="xmail-ui-btn ui-btn-them-blue-lighten" role="button" id="send-btn">发送</div>
            <div class="xmail-ui-split-btn"><div class="ui-split-btn-left" role="button" id="normal-attach-btn">附件</div></div>
            <div class="xmail-ui-btn" role="button" id="large-attach-btn">超大附件</div>
            <div class="xmail-ui-btn" role="button" id="more-btn">更多</div>
            <div class="mail-compose-save-tips" id="save-tips">上次保存 21:05</div>
            <div class="xmail-ui-btn ui-btn-only-icon" role="button" id="contacts-btn"></div>
            <div class="xmail-ui-btn ui-btn-only-icon" role="button" id="popout-btn"></div>
            <div class="xmail-ui-btn ui-btn-only-icon close-btn" role="button" id="close-btn"></div>
          </div>
          <div class="receiver-editor cmp-accounts-focus" id="to-box">
            <input class="cmp-account-input" aria-label="收件人" id="to-input" />
            <div class="xmail-cmp-accounts-editor-account-btn" role="button" id="to-chip">user@example.com</div>
          </div>
          <input class="subject-input" aria-label="主题" maxlength="500" id="subject-input" />
          <div class="xmail-cmp-editor-content mail-content-editor-inner" contenteditable="true" id="body-editor"></div>
          <div class="mail-compose-attaches-wrap">
            <input type="file" class="attach-file-input" id="file-input" />
            <div class="mail-compose-attaches" id="attach-list">
              <div class="mail-compose-attach-card attach-card-success">
                <div class="attach-file-info" id="attach-card">
                  <div class="attach-name">report</div>
                  <div class="attach-suffix">.pdf</div>
                  <div class="attach-size">(1.2MB, 30天)</div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="xmail-ui-popup" id="popup-root">
          <div class="xmail-ui-panel-item"><div class="ui-panel-item-content" id="popup-large-attach">超大附件</div></div>
          <div class="xmail-ui-panel-item" role="button" id="popup-local-upload">本地上传</div>
        </div>
        <div class="mail-list-page">
          <div class="xmail-ui-btn" role="button" id="delete-draft-btn">删除草稿</div>
          <div class="mail-list-page-item" data-a11y="listitem" id="draft-row">
            <div class="xmail-ui-checkbox mail-checkbox" role="button" id="draft-chk"></div>
          </div>
        </div>
      </div>
    `;

    const ids = [
      'profile-btn', 'user-email', 'compose-btn', 'drafts-nav', 'send-btn',
      'normal-attach-btn', 'large-attach-btn', 'more-btn', 'save-tips',
      'contacts-btn', 'popout-btn', 'close-btn', 'to-box', 'to-input', 'to-chip',
      'subject-input', 'body-editor', 'attach-list', 'attach-card',
      'popup-root', 'popup-large-attach', 'popup-local-upload',
      'delete-draft-btn', 'draft-row', 'draft-chk',
    ];
    ids.forEach((id, i) => {
      mockRect(w.document.getElementById(id), { left: 40 + (i % 5) * 80, top: 40 + Math.floor(i / 5) * 50, width: 120, height: 32 });
    });

    w.eval(RADAR_SRC);
    assert.equal(w.__gps.resolveLocator(shell.locators.shell_user_email_anchor).el.id, 'user-email');
    assert.equal(w.__gps.resolveLocator(shell.locators.sidebar_compose_btn).el.id, 'compose-btn');
    assert.equal(w.__gps.resolveLocator(shell.locators.sidebar_drafts_nav).el.id, 'drafts-nav');
    assert.equal(w.__gps.resolveLocator(compose.locators.compose_to_input).el.id, 'to-input');
    assert.equal(w.__gps.resolveLocator(compose.locators.compose_subject_input).el.id, 'subject-input');
    assert.equal(w.__gps.resolveLocator(compose.locators.compose_body_editor).el.id, 'body-editor');
    assert.equal(w.__gps.resolveLocator(compose.locators.compose_normal_attach_btn).el.id, 'normal-attach-btn');
    assert.equal(w.__gps.resolveLocator(compose.locators.compose_normal_attach_input).el.id, 'file-input');
    assert.equal(w.__gps.resolveLocator(compose.locators.compose_large_attach_btn).el.id, 'large-attach-btn');
    assert.equal(w.__gps.resolveLocator(compose.locators.compose_toolbar_more_btn_narrow).el.id, 'more-btn');
    assert.equal(
      w.__gps.resolveLocator(compose.overlays.large_attach_popup.locators.compose_more_popup_large_attach_item).el.id,
      'popup-large-attach'
    );
    assert.equal(
      w.__gps.resolveLocator(compose.overlays.large_attach_popup.locators.compose_large_attach_local_upload_item).el.id,
      'popup-local-upload'
    );
    assert.equal(w.__gps.resolveLocator(compose.locators.compose_normal_attach_card).el.id, 'attach-card');
    assert.equal(w.__gps.resolveLocator(compose.locators.compose_save_tips_status).el.id, 'save-tips');
    assert.equal(w.__gps.resolveLocator(compose.locators.compose_save_and_close_btn).el.id, 'close-btn');
    assert.equal(w.__gps.resolveLocator(compose.locators.send_btn).el.id, 'send-btn');
    assert.equal(w.__gps.resolveLocator(compose.locators.compose_toggle_contacts_icon_btn).el.id, 'contacts-btn');
    assert.equal(w.__gps.resolveLocator(compose.locators.compose_popout_window_icon_btn).el.id, 'popout-btn');
    assert.equal(w.__gps.resolveLocator(drafts.locators.drafts_list_row).el.id, 'draft-row');
    assert.equal(w.__gps.resolveLocator(drafts.locators.drafts_list_row_checkbox).el.id, 'draft-chk');
    assert.equal(w.__gps.resolveLocator(drafts.locators.drafts_toolbar_delete_btn).el.id, 'delete-draft-btn');

    w.__gps.dispose();
    w.close();
  });
});
