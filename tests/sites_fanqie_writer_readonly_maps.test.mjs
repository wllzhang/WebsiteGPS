import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { matchUrl } from '../core/matcher.mjs';
import { isLikelyHashClass, scanContentSecurity } from '../core/validator.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SITES_DIR = path.join(REPO_ROOT, 'sites');
const RADAR_SRC = fs.readFileSync(path.join(REPO_ROOT, 'core', 'dom_radar.js'), 'utf8');

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(SITES_DIR, rel), 'utf8'));
}

function buildShortSignDom({ rowsHtml, includeDrawer = false } = {}) {
  return `
    <div id="app">
      <div>
        <div class="muye-header">
          <div class="muye-header-bg">
            <div class="muye-header-content">
              <div class="muye-header-content-right">
                <div class="muye-header-nav">
                  <a href="/main/writer/home">首页</a>
                  <a href="/main/writer/short-manage">作品管理</a>
                </div>
                <div class="muye-header-user">Author</div>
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
                      <div class="arco-table-pagination arco-table-pagination-center">
                        <ul class="arco-pagination"><li>1</li></ul>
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
    ${
      includeDrawer
        ? `
      <div class="arco-drawer-wrapper">
        <div class="arco-drawer-mask"></div>
        <div class="arco-drawer short-apply-sign-drawer slideRight-appear-done slideRight-enter-done">
          <div class="arco-drawer-inner">
            <div class="arco-drawer-scroll">
              <span class="arco-icon-hover arco-drawer-close-icon" role="button"><svg class="serial-icon"></svg></span>
              <div class="arco-drawer-content">
                <form class="arco-form">
                  <div class="arco-form-item"><label>姓名</label><input type="text" readonly /></div>
                  <div class="arco-form-item"><label>手机号</label><input type="text" readonly /></div>
                </form>
              </div>
              <div class="arco-drawer-footer">
                <button type="button" class="arco-btn arco-btn-secondary arco-btn-size-default arco-btn-shape-square">取消</button>
                <button type="button" class="arco-btn arco-btn-primary arco-btn-size-default arco-btn-shape-square">确定</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `
        : ''
    }
  `;
}

function rowHtml({ title, statusText, actionHtml }) {
  return `
    <tr class="arco-table-tr">
      <td class="arco-table-td"><div class="arco-table-cell"><span class="arco-table-cell-wrap-value">${title}</span></div></td>
      <td class="arco-table-td"><div class="arco-table-cell"><span class="arco-table-cell-wrap-value">${statusText}</span></div></td>
      <td class="arco-table-td"><div class="arco-table-cell"><span class="arco-table-cell-wrap-value">12000</span></div></td>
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

test('Wave 1C · Fanqie Short-Sign Drift Fixes, 13 Live Fingerprints & Collision Anti-Regression', async (t) => {
  await t.test('attaches exact 13 sanitized live fingerprints on short_sign and preserves honest draft lifecycle', () => {
    const signPage = readJson('fanqienovel.com/writer/pages/canonical/short_sign.json');
    const signCap = readJson('fanqienovel.com/writer/capabilities/initiate_contract_sign/capability.json');
    const letsignCap = readJson('letsign.com/capabilities/sign_contract/capability.json');
    const letsignPage = readJson('letsign.com/pages/parameterized/contract_sign.json');

    // Honest lifecycle: promoted to verified (verify_count >= 1) in Wave 1E after live Phase 2 (sign_status=4 -> letsign -> 5) verification
    assert.equal(signPage.status, 'verified');
    assert.ok(signPage.verify_count >= 1);
    assert.equal(signCap.status, 'verified');
    assert.ok(signCap.verify_count >= 1);
    assert.equal(signCap.default_mode, undefined);
    assert.equal(letsignCap.status, 'verified');
    assert.ok(letsignCap.verify_count >= 1);

    // Live-captured letsign.com fingerprints attached in Wave 1E
    const letsignFps = Object.values(letsignPage.locators || {}).filter((l) => Boolean(l.fingerprint));
    assert.ok(letsignFps.length >= 7);

    // Two-phase verify & checkpoint contract (FIX-05)
    assert.equal(signCap.verify.strategy, 'dom_state');
    assert.equal(signCap.verify.locator, 'action_none_evaluating_cell');
    assert.ok(signCap.checkpoints.some((c) => c.id === 'editorial_review_wait'));
    assert.ok(signCap.checkpoints.some((c) => c.id === 'contract_otp'));
    assert.equal(signCap.handoffs[0].$ref, 'letsign.com#/capabilities/sign_contract');
    // Terminal buttons stay optional per GPS neutrality
    for (const btn of ['apply_contract_btn', 'apply_drawer_confirm_btn', 'pending_sign_btn']) {
      assert.ok(signCap.strategies[0].slots.optional.includes(btn), `${btn} must remain in slots.optional`);
      assert.ok(!signCap.strategies[0].slots.required.includes(btn), `${btn} must not be in slots.required`);
    }

    // At least 13 live fingerprints from Wave 1C (10 page-level + 5 apply_drawer overlay after Wave 1E backfill)
    const pageFps = Object.entries(signPage.locators).filter(([, l]) => Boolean(l.fingerprint));
    const drawerFps = Object.entries(signPage.overlays.apply_drawer.locators).filter(([, l]) => Boolean(l.fingerprint));
    assert.ok(pageFps.length >= 8);
    assert.equal(drawerFps.length, 5);
    assert.ok(pageFps.length + drawerFps.length >= 13);
    assert.ok(Boolean(signPage.locators.pending_sign_btn.fingerprint));

    // Ensure bare '.short-sign-table-action' never appears in apply_contract_btn or pending_sign_btn
    for (const slotName of ['apply_contract_btn', 'pending_sign_btn']) {
      const spec = signPage.locators[slotName];
      const selectors = [
        spec.primary?.selector,
        spec.primary?.target?.selector,
        ...(spec.fallbacks || []).map((f) => f.locator?.selector || f.locator?.target?.selector),
      ].filter(Boolean);
      for (const sel of selectors) {
        const parts = sel.split(',').map((s) => s.trim());
        assert.ok(
          !parts.includes('.short-sign-table-action'),
          `${slotName} must never contain bare '.short-sign-table-action' selector (got: ${sel})`
        );
      }
    }

    // Security & hash-class hygiene across updated files
    for (const rel of [
      'fanqienovel.com/writer/shared/shell.json',
      'fanqienovel.com/writer/pages/canonical/short_sign.json',
      'fanqienovel.com/writer/capabilities/initiate_contract_sign/capability.json',
      'fanqienovel.com/writer/capabilities/initiate_contract_sign/GUIDE.md',
    ]) {
      const full = path.join(SITES_DIR, rel);
      const raw = fs.readFileSync(full, 'utf8');
      assert.deepEqual(scanContentSecurity(raw, rel), [], `Security violation in ${rel}`);
    }
    for (const [, spec] of [...pageFps, ...drawerFps]) {
      for (const cls of spec.fingerprint.semanticClasses || []) {
        assert.equal(isLikelyHashClass(cls), false, `Hash class detected in fingerprint: ${cls}`);
      }
    }
  });

  await t.test('FIX-01 & FIX-02 [HIGH]: zero collision on mixed table (signed download + eligible apply + evaluating)', () => {
    const matched = matchUrl('https://fanqienovel.com/main/writer/short-sign', { sitesDir: SITES_DIR });
    assert.equal(matched.matched, true);
    assert.equal(matched.page.id, 'short_sign');

    const mixedRows = [
      // Signed row FIRST in DOM to catch any greedy bare .short-sign-table-action collision!
      rowHtml({
        title: 'Work Signed Alpha',
        statusText: '已签约',
        actionHtml: '<svg class="serial-icon serial-icon-general_download short-sign-table-action" role="button"></svg>',
      }),
      rowHtml({
        title: 'Work Eligible Beta',
        statusText: '可申请签约',
        actionHtml:
          '<div class="short-sign-table-action short-sign-table-action--unread"><svg class="serial-icon serial-icon-general_qianyue" role="button"></svg></div>',
      }),
      rowHtml({
        title: 'Work Evaluating Gamma',
        statusText: '评估中',
        actionHtml: '<div class="short-sign-table-action-none">-</div>',
      }),
    ].join('\n');

    const w = new Window({ url: 'https://fanqienovel.com/main/writer/short-sign', width: 1280, height: 800 });
    try {
      w.document.documentElement.lang = 'zh-CN';
      w.document.body.className = 'serial-theme';
      w.document.body.innerHTML = buildShortSignDom({ rowsHtml: mixedRows });
      w.eval(RADAR_SRC);

      const locs = matched.page.locators;

      // 1. apply_contract_btn must resolve EXACTLY to the eligible row's unread qianyue div, never the signed download SVG
      const applyHits = w.__gps.resolvePrimitive(locs.apply_contract_btn.primary);
      assert.equal(applyHits.length, 1);
      assert.equal(applyHits[0].tagName.toLowerCase(), 'div');
      assert.ok(applyHits[0].className.includes('short-sign-table-action--unread'));
      assert.ok(!applyHits[0].className.includes('serial-icon-general_download'));
      assert.ok(applyHits[0].closest('tr').textContent.includes('可申请签约'));

      // 2. signed_contract_download_icon resolves to the 已签约 download SVG
      const dlHits = w.__gps.resolvePrimitive(locs.signed_contract_download_icon.primary);
      assert.equal(dlHits.length, 1);
      assert.equal(dlHits[0].tagName.toLowerCase(), 'svg');
      assert.ok(dlHits[0].getAttribute('class').includes('serial-icon-general_download'));

      // 3. action_none_evaluating_cell resolves to the 评估中 '-' cell
      const evalHits = w.__gps.resolvePrimitive(locs.action_none_evaluating_cell.primary);
      assert.equal(evalHits.length, 1);
      assert.equal(evalHits[0].textContent.trim(), '-');
      assert.ok(evalHits[0].closest('tr').textContent.includes('评估中'));

      // 4. pending_sign_btn MUST honestly return broken (missing) when 0 待签约 rows exist — even with selfHeal: true!
      const auditNoHeal = w.__gps.audit(
        {
          apply_contract_btn: locs.apply_contract_btn,
          apply_contract_icon_svg: locs.apply_contract_icon_svg,
          signed_contract_download_icon: locs.signed_contract_download_icon,
          action_none_evaluating_cell: locs.action_none_evaluating_cell,
          pending_sign_btn: locs.pending_sign_btn,
        },
        { selfHeal: false }
      );
      assert.equal(auditNoHeal.results.apply_contract_btn.status, 'ok');
      assert.equal(auditNoHeal.results.apply_contract_btn.match_level, 'exact');
      assert.equal(auditNoHeal.results.apply_contract_icon_svg.status, 'ok');
      assert.equal(auditNoHeal.results.signed_contract_download_icon.status, 'ok');
      assert.equal(auditNoHeal.results.action_none_evaluating_cell.status, 'ok');
      assert.equal(
        auditNoHeal.results.pending_sign_btn.status,
        'broken',
        `pending_sign_btn must NOT false-positive when 0 待签约 rows exist: ${JSON.stringify(auditNoHeal.results.pending_sign_btn)}`
      );

      const auditWithHeal = w.__gps.audit({ pending_sign_btn: locs.pending_sign_btn }, { selfHeal: true });
      assert.equal(auditWithHeal.results.pending_sign_btn.status, 'broken');
    } finally {
      w.close();
    }
  });

  await t.test('FIX-01 & FIX-02 [HIGH]: post-apply table (signed + evaluating only) yields 0 mis-hits even under self-heal, and 待签约 row matches cleanly', () => {
    const matched = matchUrl('https://fanqienovel.com/main/writer/short-sign', { sitesDir: SITES_DIR });
    const locs = matched.page.locators;

    // A. Post-apply catalog (88 已签约 + 1 评估中, 0 可申请签约, 0 待签约)
    const postApplyRows = [
      rowHtml({
        title: 'Work Evaluating Just Submitted',
        statusText: '评估中',
        actionHtml: '<div class="short-sign-table-action-none">-</div>',
      }),
      rowHtml({
        title: 'Work Signed Earlier 1',
        statusText: '已签约',
        actionHtml: '<svg class="serial-icon serial-icon-general_download short-sign-table-action" role="button"></svg>',
      }),
      rowHtml({
        title: 'Work Signed Earlier 2',
        statusText: '已签约',
        actionHtml: '<svg class="serial-icon serial-icon-general_download short-sign-table-action" role="button"></svg>',
      }),
    ].join('\n');

    const w1 = new Window({ url: 'https://fanqienovel.com/main/writer/short-sign', width: 1280, height: 800 });
    try {
      w1.document.documentElement.lang = 'zh-CN';
      w1.document.body.className = 'serial-theme';
      w1.document.body.innerHTML = buildShortSignDom({ rowsHtml: postApplyRows });
      w1.eval(RADAR_SRC);

      const postAudit = w1.__gps.audit(
        {
          apply_contract_btn: locs.apply_contract_btn,
          pending_sign_btn: locs.pending_sign_btn,
          action_none_evaluating_cell: locs.action_none_evaluating_cell,
        },
        { selfHeal: true }
      );
      assert.equal(
        postAudit.results.apply_contract_btn.status,
        'broken',
        `apply_contract_btn must NOT self-heal onto signed download icon or '-': ${JSON.stringify(postAudit.results.apply_contract_btn)}`
      );
      assert.equal(
        postAudit.results.pending_sign_btn.status,
        'broken',
        `pending_sign_btn must NOT false-match when 0 待签约 rows exist: ${JSON.stringify(postAudit.results.pending_sign_btn)}`
      );
      assert.equal(postAudit.results.action_none_evaluating_cell.status, 'ok');
    } finally {
      w1.close();
    }

    // B. Phase 2 ready catalog (已签约 + 可申请签约 + 待签约)
    const phase2Rows = [
      rowHtml({
        title: 'Work Signed Alpha',
        statusText: '已签约',
        actionHtml: '<svg class="serial-icon serial-icon-general_download short-sign-table-action" role="button"></svg>',
      }),
      rowHtml({
        title: 'Work Eligible Beta',
        statusText: '可申请签约',
        actionHtml:
          '<div class="short-sign-table-action short-sign-table-action--unread"><svg class="serial-icon serial-icon-general_qianyue" role="button"></svg></div>',
      }),
      rowHtml({
        title: 'Work Pending Delta',
        statusText: '待签约',
        actionHtml:
          '<div class="short-sign-table-action"><svg class="serial-icon serial-icon-general_sign" role="button"></svg></div>',
      }),
    ].join('\n');

    const w2 = new Window({ url: 'https://fanqienovel.com/main/writer/short-sign', width: 1280, height: 800 });
    try {
      w2.document.documentElement.lang = 'zh-CN';
      w2.document.body.className = 'serial-theme';
      w2.document.body.innerHTML = buildShortSignDom({ rowsHtml: phase2Rows });
      w2.eval(RADAR_SRC);

      const p2Audit = w2.__gps.audit(
        {
          apply_contract_btn: locs.apply_contract_btn,
          pending_sign_btn: locs.pending_sign_btn,
        },
        { selfHeal: false }
      );
      assert.equal(p2Audit.results.apply_contract_btn.status, 'ok');
      assert.equal(p2Audit.results.apply_contract_btn.match_level, 'exact');
      assert.equal(p2Audit.results.pending_sign_btn.status, 'ok');
      assert.equal(p2Audit.results.pending_sign_btn.match_level, 'exact');

      const pendingHits = w2.__gps.resolvePrimitive(locs.pending_sign_btn.primary);
      assert.ok(pendingHits.length >= 1);
      assert.ok(pendingHits[0].closest('tr').textContent.includes('待签约'));
      assert.ok(!pendingHits[0].closest('tr').textContent.includes('已签约'));
    } finally {
      w2.close();
    }
  });

  await t.test('FIX-03 & FIX-04 [MEDIUM]: resolves plain-div .muye-header/.muye-header-nav and .arco-drawer overlay with 0-token self-heal', () => {
    const matched = matchUrl('https://fanqienovel.com/main/writer/short-sign', { sitesDir: SITES_DIR });
    const locs = matched.page.locators;
    const drawerLocs = matched.page.overlays.apply_drawer.locators;

    const w = new Window({ url: 'https://fanqienovel.com/main/writer/short-sign', width: 1280, height: 800 });
    try {
      w.document.documentElement.lang = 'zh-CN';
      w.document.body.className = 'serial-theme';
      w.document.body.innerHTML = buildShortSignDom({
        rowsHtml: rowHtml({
          title: 'Work Eligible Beta',
          statusText: '可申请签约',
          actionHtml:
            '<div class="short-sign-table-action short-sign-table-action--unread"><svg class="serial-icon serial-icon-general_qianyue" role="button"></svg></div>',
        }),
        includeDrawer: true,
      });
      w.eval(RADAR_SRC);

      // Confirm zero <nav> / role="navigation" exist in DOM (live drift condition)
      assert.equal(w.document.querySelectorAll('nav, [role="navigation"]').length, 0);

      // FIX-03: writer_nav_brand (from shared/shell.json), muye_header, muye_header_nav, pagination
      const headerAudit = w.__gps.audit(
        {
          writer_nav_brand: locs.writer_nav_brand,
          muye_header: locs.muye_header,
          muye_header_nav: locs.muye_header_nav,
          short_sign_pagination: locs.short_sign_pagination,
        },
        { selfHeal: false }
      );
      for (const [k, r] of Object.entries(headerAudit.results)) {
        assert.equal(r.status, 'ok', `${k} should resolve without ARIA navigation: ${JSON.stringify(r)}`);
        assert.equal(r.match_level, 'exact', `${k} should match exact primary: ${JSON.stringify(r)}`);
      }

      // FIX-04: all 5 apply_drawer overlay locators resolve exact
      const drawerAudit = w.__gps.audit(drawerLocs, { selfHeal: false });
      assert.equal(drawerAudit.summary.ok, 5);
      assert.equal(drawerAudit.summary.broken, 0);
      for (const [k, r] of Object.entries(drawerAudit.results)) {
        assert.equal(r.match_level, 'exact', `Drawer locator ${k} expected exact: ${JSON.stringify(r)}`);
      }

      // Sabotage apply_drawer_confirm_btn primary + fallbacks -> 0-token fingerprint self-heal recovers '确定' (never '取消')
      const sabotagedConfirm = {
        ...structuredClone(drawerLocs.apply_drawer_confirm_btn),
        primary: { type: 'css', selector: '.legacy-removed-confirm-btn' },
        fallbacks: [],
      };
      const healed = w.__gps.audit({ apply_drawer_confirm_btn: sabotagedConfirm }).results.apply_drawer_confirm_btn;
      assert.equal(healed.status, 'healed', JSON.stringify(healed));
      assert.equal(healed.verified_unique, true);
      assert.equal(healed.el_summary.text, '确定');
      assert.notEqual(healed.el_summary.text, '取消');
    } finally {
      w.close();
    }
  });
});
