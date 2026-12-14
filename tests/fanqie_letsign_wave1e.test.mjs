import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { matchUrl } from '../core/matcher.mjs';
import { runCli } from '../core/cli.mjs';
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

function buildShortSignTableDom(rowsHtml) {
  return `
    <div id="app">
      <div>
        <div class="muye-header">
          <div class="muye-header-bg">
            <div class="muye-header-content">
              <div class="muye-header-content-right">
                <div class="muye-header-nav"><a href="/main/writer/short-manage">作品管理</a></div>
              </div>
            </div>
          </div>
        </div>
        <div class="content new-content">
          <div class="serial-card serial-card-large content-card-wrap path-prefix-short-sign">
            <div>
              <div>
                <div class="arco-table arco-table-size-default arco-table-hover short-sign-table">
                  <div class="arco-spin">
                    <div class="arco-spin-children">
                      <div class="arco-table-container">
                        <div class="arco-table-content-scroll">
                          <div class="arco-table-content-inner">
                            <table>
                              <thead>
                                <tr>
                                  <th>短故事名称</th>
                                  <th>签约状态</th>
                                  <th>字数</th>
                                  <th>时间</th>
                                  <th>操作</th>
                                </tr>
                              </thead>
                              <tbody>
                                ${rowsHtml}
                              </tbody>
                            </table>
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
  `;
}

function rowHtml({ title, statusText, actionHtml }) {
  return `
    <tr class="arco-table-tr">
      <td class="arco-table-td"><div class="arco-table-cell"><span class="arco-table-cell-wrap-value">${title}</span></div></td>
      <td class="arco-table-td"><div class="arco-table-cell"><span class="arco-table-cell-wrap-value">${statusText}</span></div></td>
      <td class="arco-table-td"><div class="arco-table-cell"><span class="arco-table-cell-wrap-value">11864</span></div></td>
      <td class="arco-table-td"><div class="arco-table-cell"><span class="arco-table-cell-wrap-value">2026-12-14</span></div></td>
      <td class="arco-table-td">
        <div class="arco-table-cell">
          <span class="arco-table-cell-wrap-value">
            <div class="short-sign-table-action-wrapper">
              ${actionHtml}
            </div>
          </span>
        </div>
      </td>
    </tr>
  `;
}

function collectAllLocators(pageDoc) {
  const out = [];
  for (const [k, v] of Object.entries(pageDoc.locators || {})) out.push([`locators.${k}`, v]);
  for (const [mk, m] of Object.entries(pageDoc.modes || {})) {
    for (const [k, v] of Object.entries(m.locators || {})) out.push([`modes.${mk}.${k}`, v]);
  }
  for (const [ok, o] of Object.entries(pageDoc.overlays || {})) {
    for (const [k, v] of Object.entries(o.locators || {})) out.push([`overlays.${ok}.${k}`, v]);
  }
  return out;
}

test('Wave 1E · Fanqie Short-Sign Phase 2 & LetSign E2E Backfill, Disambiguation & Verified Promotion', async (t) => {
  await t.test('promotes both capabilities to verified with 24 new sanitized live fingerprints and 0 hash/security issues', () => {
    const shortSignPage = readJson('fanqienovel.com/writer/pages/canonical/short_sign.json');
    const initCap = readJson('fanqienovel.com/writer/capabilities/initiate_contract_sign/capability.json');
    const fanqieSite = readJson('fanqienovel.com/writer/site.json');
    const letsignSite = readJson('letsign.com/site.json');
    const letsignPage = readJson('letsign.com/pages/parameterized/contract_sign.json');
    const letsignCap = readJson('letsign.com/capabilities/sign_contract/capability.json');

    // Honest verified promotion
    assert.equal(shortSignPage.status, 'verified');
    assert.equal(shortSignPage.verify_count, 1);
    assert.equal(initCap.status, 'verified');
    assert.equal(initCap.verify_count, 1);
    assert.equal(fanqieSite.pages.find((p) => p.id === 'short_sign')?.status, 'verified');
    assert.equal(fanqieSite.capabilities.find((c) => c.id === 'initiate_contract_sign')?.status, 'verified');

    assert.equal(letsignSite.status, 'verified');
    assert.equal(letsignPage.status, 'verified');
    assert.equal(letsignPage.verify_count, 1);
    assert.equal(letsignCap.status, 'verified');
    assert.equal(letsignCap.verify_count, 1);

    // GPS neutrality: no hardcoded default_mode, terminal actions in slots.optional
    assert.equal(initCap.default_mode, undefined);
    assert.equal(letsignCap.default_mode, undefined);
    assert.equal(initCap.annotations.consequentialHint, true);
    assert.equal(letsignCap.annotations.consequentialHint, true);
    assert.equal(initCap.retry_policy, 'never');
    assert.equal(letsignCap.retry_policy, 'never');

    for (const terminalBtn of ['security_otp_confirm_btn', 'contract_sign_btn', 'intent_modal_confirm_btn']) {
      assert.ok(letsignCap.strategies[0].slots.optional.includes(terminalBtn), `${terminalBtn} must be in slots.optional`);
      assert.ok(!letsignCap.strategies[0].slots.required.includes(terminalBtn), `${terminalBtn} must not be in slots.required`);
    }

    // Fingerprint counts: 2 new on short_sign (15 total) + 22 on letsign contract_sign = 24 new Wave 1E fingerprints
    const shortSignAll = collectAllLocators(shortSignPage);
    const shortSignFps = shortSignAll.filter(([, s]) => Boolean(s.fingerprint));
    assert.equal(shortSignFps.length, 15);
    assert.ok(shortSignPage.locators.pending_sign_btn.fingerprint);
    assert.ok(shortSignPage.locators.pending_sign_edit_btn.fingerprint);

    const letsignAll = collectAllLocators(letsignPage);
    const letsignFps = letsignAll.filter(([, s]) => Boolean(s.fingerprint));
    assert.equal(letsignFps.length, 22);
    assert.equal(Object.keys(letsignPage.modes.security_otp_gate.locators).length, 6);
    assert.equal(Object.keys(letsignPage.locators).length, 7);
    assert.equal(Object.keys(letsignPage.overlays.intent_verification_modal.locators).length, 8);
    assert.equal(Object.keys(letsignPage.overlays.signing_result_modal.locators).length, 1);

    // Strict zero CSS-Modules hash-class check (both isLikelyHashClass AND triple-underscore CSS-Modules convention)
    const filesToScan = [
      'fanqienovel.com/writer/site.json',
      'fanqienovel.com/writer/pages/canonical/short_sign.json',
      'fanqienovel.com/writer/capabilities/initiate_contract_sign/capability.json',
      'fanqienovel.com/writer/capabilities/initiate_contract_sign/GUIDE.md',
      'letsign.com/site.json',
      'letsign.com/pages/parameterized/contract_sign.json',
      'letsign.com/capabilities/sign_contract/capability.json',
      'letsign.com/capabilities/sign_contract/GUIDE.md',
    ];
    for (const rel of filesToScan) {
      const raw = fs.readFileSync(path.join(SITES_DIR, rel), 'utf8');
      assert.deepEqual(scanContentSecurity(raw, rel), [], `Security violation in ${rel}`);
      assert.ok(!/result___2qoNW|footer___2_3oA|header___1E4MV|___[A-Za-z0-9_-]{4,}/.test(raw), `CSS-Modules hash leaked in ${rel}`);
    }

    for (const [slotPath, spec] of [...shortSignAll, ...letsignAll]) {
      const selectors = [
        spec.primary?.selector,
        spec.primary?.anchor?.css,
        spec.primary?.container?.selector,
        spec.primary?.target?.selector,
        ...(spec.fallbacks || []).flatMap((f) => [
          f.locator?.selector,
          f.locator?.anchor?.css,
          f.locator?.container?.selector,
          f.locator?.target?.selector,
        ]),
      ].filter(Boolean);
      for (const sel of selectors) {
        for (const cls of extractClassTokensFromCss(sel)) {
          assert.equal(isLikelyHashClass(cls), false, `Hash class .${cls} in ${slotPath} selector: ${sel}`);
        }
      }
      if (spec.fingerprint) {
        for (const cls of spec.fingerprint.semanticClasses || []) {
          assert.equal(isLikelyHashClass(cls), false, `Hash class ${cls} in ${slotPath}.fingerprint.semanticClasses`);
        }
        for (const anc of spec.fingerprint.ancestorSig || []) {
          for (const cls of anc.semanticClasses || []) {
            assert.equal(isLikelyHashClass(cls), false, `Hash class ${cls} in ${slotPath}.fingerprint.ancestorSig`);
          }
        }
      }
    }

    // Full validator check: 0 errors, 0 security violations, 0 hash warnings
    const val = validateSites({ repoRoot: REPO_ROOT, sitesDir: SITES_DIR });
    assert.equal(val.ok, true, JSON.stringify(val.errors, null, 2));
    assert.equal(val.securityViolations.length, 0);
    assert.equal(val.warnings.length, 0, JSON.stringify(val.warnings, null, 2));
  });

  await t.test('short_sign: 0 可申请签约 + 1 待签约 table -> pending_sign_btn exact hit, apply_contract_btn NEVER self-heals onto serial-icon-general_edit', () => {
    const matched = matchUrl('https://fanqienovel.com/main/writer/short-sign', { sitesDir: SITES_DIR });
    assert.equal(matched.matched, true);
    assert.equal(matched.page.id, 'short_sign');
    const locs = matched.page.locators;

    // Live-faithful mixed table: 0 可申请签约, 1 待签约 (with direct SVG general_sign + sibling div.short-sign-table-action > svg.general_edit), 2 已签约
    const rows = [
      rowHtml({
        title: 'Pending Sign Target',
        statusText: '待签约',
        actionHtml: [
          '<svg class="serial-icon serial-icon-general_sign " role="button" viewBox="0 0 32 32" fill="currentColor" xmlns="http://www.w3.org/2000/svg"></svg>',
          '<div class="short-sign-table-action"><svg class="serial-icon serial-icon-general_edit " role="button" viewBox="0 0 32 32"></svg></div>',
        ].join(''),
      }),
      rowHtml({
        title: 'Signed Historical Story 1',
        statusText: '已签约',
        actionHtml: '<svg class="serial-icon serial-icon-general_download short-sign-table-action" role="button"></svg>',
      }),
      rowHtml({
        title: 'Signed Historical Story 2',
        statusText: '已签约',
        actionHtml: '<svg class="serial-icon serial-icon-general_download short-sign-table-action" role="button"></svg>',
      }),
    ].join('\n');

    const w = new Window({ url: 'https://fanqienovel.com/main/writer/short-sign', width: 1423, height: 800 });
    try {
      w.document.documentElement.lang = 'zh-CN';
      w.document.body.className = 'serial-theme';
      w.document.body.innerHTML = buildShortSignTableDom(rows);
      w.eval(RADAR_SRC);

      const auditRes = w.__gps.audit(
        {
          pending_sign_btn: locs.pending_sign_btn,
          pending_sign_edit_btn: locs.pending_sign_edit_btn,
          apply_contract_btn: locs.apply_contract_btn,
          signed_contract_download_icon: locs.signed_contract_download_icon,
        },
        { selfHeal: true }
      );

      // 1. pending_sign_btn must hit exact primary with zero healing on svg.serial-icon-general_sign
      assert.equal(auditRes.results.pending_sign_btn.status, 'ok');
      assert.equal(auditRes.results.pending_sign_btn.match_level, 'exact');
      assert.equal(auditRes.results.pending_sign_btn.source, 'primary');
      assert.ok(!auditRes.results.pending_sign_btn.healed);
      const pendingHits = w.__gps.resolvePrimitive(locs.pending_sign_btn.primary);
      assert.equal(pendingHits.length, 1);
      assert.equal(pendingHits[0].tagName.toLowerCase(), 'svg');
      assert.ok(pendingHits[0].getAttribute('class').includes('serial-icon-general_sign'));
      assert.ok(pendingHits[0].closest('tr').textContent.includes('待签约'));

      // 2. pending_sign_edit_btn hits exact sibling edit wrapper
      assert.equal(auditRes.results.pending_sign_edit_btn.status, 'ok');
      assert.equal(auditRes.results.pending_sign_edit_btn.match_level, 'exact');

      // 3. CRITICAL: apply_contract_btn MUST NOT self-heal onto div.short-sign-table-action:has(svg.serial-icon-general_edit) or any other icon!
      assert.equal(
        auditRes.results.apply_contract_btn.status,
        'broken',
        `apply_contract_btn false-healed on 0 可申请签约 + 1 待签约 table: ${JSON.stringify(auditRes.results.apply_contract_btn)}`
      );
    } finally {
      w.close();
    }
  });

  await t.test('letsign.com: exact routing for /v2/open/sign (bare & query-parameterized) and legacy /sign/:contract_id', () => {
    // Bare /v2/open/sign via CLI --compact -> match_level: exact
    const cliBare = runCli(['match', '--compact', 'https://www.letsign.com/v2/open/sign', '--sites-dir', SITES_DIR]);
    assert.equal(cliBare.exitCode, 0, cliBare.output);
    assert.equal(cliBare.envelope.match_level, 'exact');
    assert.equal(cliBare.envelope.data.site.id, 'letsign.com');
    assert.equal(cliBare.envelope.data.site.status, 'verified');
    assert.equal(cliBare.envelope.data.page.id, 'contract_sign');
    assert.ok(cliBare.envelope.data.page.locator_names.includes('contract_sign_btn'));
    assert.ok(cliBare.envelope.data.page.mode_locators.security_otp_gate.includes('security_otp_input'));

    // Query-parameterized /v2/open/sign?signCode=...&token=... -> exact + param extraction
    const mQuery = matchUrl('https://www.letsign.com/v2/open/sign?signCode=demo_sign_code&token=demo_ephemeral', {
      sitesDir: SITES_DIR,
    });
    assert.equal(mQuery.matched, true);
    assert.equal(mQuery.site.id, 'letsign.com');
    assert.equal(mQuery.page.id, 'contract_sign');
    assert.deepEqual(mQuery.page.params, { signCode: 'demo_sign_code', token: 'demo_ephemeral' });

    // Legacy /sign/:contract_id remains intact
    const mLegacy = matchUrl('https://sign.letsign.com/sign/ct_legacy_01', { sitesDir: SITES_DIR });
    assert.equal(mLegacy.matched, true);
    assert.equal(mLegacy.page.id, 'contract_sign');
    assert.deepEqual(mLegacy.page.params, { contract_id: 'ct_legacy_01' });
  });

  await t.test('letsign.com: State 1/2/3/4 DOM fidelity & State 2 visible 签署 vs off-screen hidden 申请印章 disambiguation', () => {
    const matched = matchUrl('https://www.letsign.com/v2/open/sign', { sitesDir: SITES_DIR });
    const page = matched.page;

    // ── State 1: Data Security OTP Gate ──
    const w1 = new Window({ url: 'https://www.letsign.com/v2/open/sign', width: 1423, height: 664 });
    try {
      w1.document.documentElement.lang = 'zh-CN';
      w1.document.body.innerHTML = `
        <div id="root">
          <section class="letsign-layout letsign-layout-light">
            <main class="letsign-layout-content">
              <div><div><div>
                <div class="ds-captcha-block__wrapper">
                  <span class="letsign-input-wrapper letsign-input-wrapper-size-md letsign-can-input-grouped ds-captcha-block__input">
                    <label class="letsign-input-inner__wrapper letsign-input-inner__wrapper-border letsign-input-inner__wrapper-size-md letsign-input-inner__wrapper-add-suffix">
                      <input class="letsign-input letsign-input-size-md" placeholder="数字验证码" tabindex="0" type="text" maxlength="6" />
                      <span class="letsign-input-suffix">
                        <div class="ds-captcha-block__form-send" role="button">获取验证码</div>
                      </span>
                    </label>
                  </span>
                  <div class="ds-captcha-block__invoice">收不到短信，试试 语音验证码</div>
                  <button type="button" class="letsign-btn letsign-btn-size-md letsign-btn-type-primary letsign-btn-shape-angle letsign-can-input-grouped ds-captcha-block__footer">确定</button>
                </div>
              </div></div></div>
            </main>
          </section>
        </div>
      `;
      w1.eval(RADAR_SRC);

      const s1Audit = w1.__gps.audit(page.modes.security_otp_gate.locators, { selfHeal: false });
      assert.equal(s1Audit.summary.ok, 6, JSON.stringify(s1Audit.results));
      assert.equal(s1Audit.summary.broken, 0);
      for (const [k, r] of Object.entries(s1Audit.results)) {
        assert.equal(r.match_level, 'exact', `State 1 ${k} expected exact: ${JSON.stringify(r)}`);
      }
    } finally {
      w1.close();
    }

    // ── State 2: Contract Preview + Off-Screen Hidden Drawer '申请印章' Collision Guard ──
    const w2 = new Window({ url: 'https://www.letsign.com/v2/open/sign', width: 1423, height: 664 });
    try {
      w2.document.documentElement.lang = 'zh-CN';
      w2.document.body.innerHTML = `
        <div id="root">
          <section class="letsign-layout letsign-layout-light">
            <header class="letsign-layout-header header___1E4MV">签约主体：测试主体</header>
            <main class="letsign-layout-content">
              <div><div><div><div>
                <div class="ds-base-sign-board">
                  <div class="ds-base-sign-board__sider">
                    <div class="ds-signatures-sider__container">选择签章 签约详情 系统签名</div>
                  </div>
                  <div class="ds-base-sign-board__content">
                    <div class="ds-base-sign-board__content-file-list">
                      <div class="ds-base-sign-board__content-file-page">1 / 17</div>
                      <div class="ds-base-sign-file ds-base-sign-file__loaded ds-base-sign-board__content-sign-file">
                        <div class="happy-sign-wrapper">
                          <div class="happy-sign-viewport">
                            <div class="happy-sign-page-list-wrapper">
                              <img alt="page 1" src="about:blank" />
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
                <!-- Hidden/off-screen right drawer placed BEFORE bottom footer in DOM with identical primary button classes! -->
                <div class="letsign-drawer right-seal-drawer" style="display: none;">
                  <button type="button" class="letsign-btn letsign-btn-size-md letsign-btn-type-primary letsign-btn-shape-angle letsign-can-input-grouped">申请印章</button>
                </div>
                <!-- Even a rendered off-screen drawer without display:none must NEVER match contract_sign_btn -->
                <div class="letsign-drawer offscreen-seal-drawer">
                  <button type="button" class="letsign-btn letsign-btn-size-md letsign-btn-type-primary letsign-btn-shape-angle letsign-can-input-grouped">申请印章</button>
                </div>
              </div></div></div></div>
            </main>
          </section>
        </div>
        <div>
          <div class="footer___2_3oA">
            <button type="button" class="letsign-btn letsign-btn-size-md letsign-btn-type-primary letsign-btn-shape-angle letsign-can-input-grouped">签署</button>
          </div>
        </div>
      `;
      w2.eval(RADAR_SRC);

      const s2Audit = w2.__gps.audit(page.locators, { selfHeal: false });
      assert.equal(s2Audit.summary.ok, 7, JSON.stringify(s2Audit.results));
      assert.equal(s2Audit.summary.broken, 0);
      for (const [k, r] of Object.entries(s2Audit.results)) {
        assert.equal(r.match_level, 'exact', `State 2 ${k} expected exact: ${JSON.stringify(r)}`);
      }

      // Confirm contract_sign_btn matches ONLY '签署', never '申请印章'
      const signBtnHits = w2.__gps.resolvePrimitive(page.locators.contract_sign_btn.primary);
      assert.equal(signBtnHits.length, 1);
      assert.equal(signBtnHits[0].textContent.trim(), '签署');

      // Sabotage primary + fallbacks -> 0-token fingerprint self-heal STILL picks '签署' and rejects '申请印章'
      const sabotagedSignBtn = {
        ...structuredClone(page.locators.contract_sign_btn),
        primary: { type: 'css', selector: '.legacy-missing-sign-btn' },
        fallbacks: [],
      };
      const healedSign = w2.__gps.audit({ contract_sign_btn: sabotagedSignBtn }, { selfHeal: true }).results.contract_sign_btn;
      assert.equal(healedSign.status, 'healed', JSON.stringify(healedSign));
      assert.equal(healedSign.el_summary.text, '签署');
      assert.notEqual(healedSign.el_summary.text, '申请印章');
    } finally {
      w2.close();
    }

    // ── State 3: Intent Verification Modal (has_checkbox=false, 2nd container-scoped OTP) ──
    const w3 = new Window({ url: 'https://www.letsign.com/v2/open/sign', width: 1423, height: 664 });
    try {
      w3.document.documentElement.lang = 'zh-CN';
      w3.document.body.innerHTML = `
        <div id="root"><section class="letsign-layout"></section></div>
        <div>
          <div class="letsign-modal-wrapper">
            <div class="letsign-modal-body letsign-modal-body-no-top">
              <div class="letsign-content-container letsign-modal-content-container letsign-modal letsign-modal-size-sm letsign-modal-show ds-captcha-next__wrapper">
                <div class="letsign-content-header letsign-modal-content-header">意愿认证</div>
                <div class="letsign-content-inner letsign-modal-content-inner">
                  <div class="letsign-content-inner-wrapper letsign-modal-content-inner-wrapper">
                    <span class="letsign-icon letsign-icon-close-small letsign-modal-close-icon" role="button"></span>
                    <div>
                      <div class="ds-captcha-next__marked-title">已阅读并同意 电子牵用户协议、电子牵隐私政策</div>
                      <span class="letsign-input-wrapper letsign-input-wrapper-size-lg letsign-can-input-grouped ds-captcha-next__input">
                        <label class="letsign-input-inner__wrapper letsign-input-inner__wrapper-border letsign-input-inner__wrapper-size-lg letsign-input-inner__wrapper-add-suffix">
                          <input class="letsign-input letsign-input-size-lg" placeholder="数字验证码" tabindex="0" type="text" maxlength="6" />
                          <span class="letsign-input-suffix">
                            <div class="ds-captcha-next__form-send" role="button">获取验证码</div>
                          </span>
                        </label>
                      </span>
                      <div class="ds-captcha-next__input-bottom">
                        <span class="ds-captcha-next__input-bottom-info">
                          收不到短信，试试 <span class="ds-captcha-next__input-bottom-btn" role="button">语音验证码</span>
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
                <div class="letsign-content-footer letsign-modal-content-footer">
                  <div class="letsign-content-inner-wrapper letsign-modal-content-inner-wrapper">
                    <button type="button" class="letsign-btn letsign-btn-size-md letsign-btn-type-primary letsign-btn-shape-angle letsign-can-input-grouped">确定</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
      w3.eval(RADAR_SRC);

      assert.equal(w3.document.querySelectorAll('input[type="checkbox"]').length, 0);
      const s3Audit = w3.__gps.audit(page.overlays.intent_verification_modal.locators, { selfHeal: false });
      assert.equal(s3Audit.summary.ok, 8, JSON.stringify(s3Audit.results));
      assert.equal(s3Audit.summary.broken, 0);
      for (const [k, r] of Object.entries(s3Audit.results)) {
        assert.equal(r.match_level, 'exact', `State 3 ${k} expected exact: ${JSON.stringify(r)}`);
      }
    } finally {
      w3.close();
    }

    // ── State 4: Signing Result Modal (with live CSS-Modules class result___2qoNW in DOM, zero hash in map!) ──
    const w4 = new Window({ url: 'https://www.letsign.com/v2/open/sign', width: 1423, height: 664 });
    try {
      w4.document.documentElement.lang = 'zh-CN';
      w4.document.body.innerHTML = `
        <div>
          <div class="letsign-modal-wrapper">
            <div class="letsign-modal-body letsign-modal-body-no-top">
              <div class="letsign-content-container letsign-modal-content-container letsign-modal letsign-modal-size-sm letsign-modal-show">
                <div class="letsign-content-inner letsign-modal-content-inner letsign-modal-content-inner-no-footer">
                  <div class="letsign-content-inner-wrapper letsign-modal-content-inner-wrapper">
                    <div class="result___2qoNW">签署成功 恭喜你，签署成功！2秒后将自动跳转至合同发起平台</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
      w4.eval(RADAR_SRC);

      const s4Audit = w4.__gps.audit(page.overlays.signing_result_modal.locators, { selfHeal: false });
      assert.equal(s4Audit.summary.ok, 1, JSON.stringify(s4Audit.results));
      assert.equal(s4Audit.results.signing_result_container.match_level, 'exact');
      const hits = w4.__gps.resolvePrimitive(page.overlays.signing_result_modal.locators.signing_result_container.primary);
      assert.equal(hits.length, 1);
      assert.ok(hits[0].textContent.includes('签署成功'));
      assert.ok(hits[0].textContent.includes('自动跳转至合同发起平台'));
    } finally {
      w4.close();
    }
  });
});
