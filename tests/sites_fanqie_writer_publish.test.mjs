import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { matchUrl } from '../core/matcher.mjs';
import { runCli } from '../core/cli.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SITES_DIR = path.join(REPO_ROOT, 'sites');
const RADAR_SRC = fs.readFileSync(path.join(REPO_ROOT, 'core', 'dom_radar.js'), 'utf8');

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(SITES_DIR, rel), 'utf8'));
}

test('Fanqie Writer Publish & Short-Sign Backfill, 26 Fingerprints & Promotion', async (t) => {
  await t.test('routes publish_short, short_manage, and short_sign and enforces honest status & GPS neutrality', () => {
    const mPub = matchUrl('https://fanqienovel.com/main/writer/publish-short/draft_42?enter_from=NEWCHAPTER_1', {
      sitesDir: SITES_DIR,
    });
    assert.equal(mPub.matched, true);
    assert.equal(mPub.site.id, 'fanqienovel.com/writer');
    assert.equal(mPub.page.id, 'publish_short');
    assert.equal(mPub.page.params.draft_id, 'draft_42');
    assert.equal(mPub.capabilities.find((c) => c.id === 'publish_short_story')?.status, 'verified');

    const mManage = matchUrl('https://fanqienovel.com/main/writer/short-manage', { sitesDir: SITES_DIR });
    assert.equal(mManage.matched, true);
    assert.equal(mManage.page.id, 'short_manage');
    assert.equal(readJson('fanqienovel.com/writer/pages/canonical/publish_short.json').status, 'verified');
    assert.equal(readJson('fanqienovel.com/writer/pages/canonical/short_manage.json').status, 'verified');

    const mSign = matchUrl('https://www.fanqienovel.com/main/writer/short-sign/', { sitesDir: SITES_DIR });
    assert.equal(mSign.matched, true);
    assert.equal(mSign.page.id, 'short_sign');

    // Compact CLI match for short-sign
    const cliSign = runCli(['match', '--compact', 'https://fanqienovel.com/main/writer/short-sign', '--sites-dir', SITES_DIR]);
    assert.equal(cliSign.exitCode, 0, cliSign.output);
    assert.equal(cliSign.envelope.data.page.id, 'short_sign');
    assert.ok(cliSign.envelope.data.page.locator_names.includes('short_sign_table'));
    assert.ok(cliSign.envelope.data.page.locator_names.includes('apply_contract_btn'));

    // Capability promotion & neutrality invariants
    const pubCap = readJson('fanqienovel.com/writer/capabilities/publish_short_story/capability.json');
    assert.equal(pubCap.status, 'verified');
    assert.equal(pubCap.verify_count, 1);
    assert.equal(pubCap.default_mode, undefined);
    assert.equal(pubCap.verify.locator, 'publish_success_modal');
    assert.ok(pubCap.strategies[0].slots.optional.includes('next_step_btn'));
    assert.ok(pubCap.strategies[0].slots.optional.includes('save_draft_btn'));
    assert.ok(!pubCap.strategies[0].slots.required.includes('next_step_btn'));

    const signCap = readJson('fanqienovel.com/writer/capabilities/initiate_contract_sign/capability.json');
    assert.equal(signCap.status, 'verified');
    assert.ok(signCap.verify_count >= 1);
    assert.equal(signCap.default_mode, undefined);
    assert.ok(signCap.pages.includes('short_sign'));
    assert.ok(signCap.strategies[0].slots.optional.includes('apply_contract_btn'));
  });

  await t.test('attaches exactly 26 live fingerprints across publish_short (20), short_manage (4), and short_sign (2) with zero fabrication', () => {
    const pubPage = readJson('fanqienovel.com/writer/pages/canonical/publish_short.json');
    const managePage = readJson('fanqienovel.com/writer/pages/canonical/short_manage.json');
    const signPage = readJson('fanqienovel.com/writer/pages/canonical/short_sign.json');

    const pubFps = Object.values(pubPage.locators).filter((l) => Boolean(l.fingerprint));
    const manageFps = Object.values(managePage.locators).filter((l) => Boolean(l.fingerprint));
    const signFps = Object.values(signPage.locators).filter((l) => Boolean(l.fingerprint));

    assert.equal(Object.keys(pubPage.locators).length, 22);
    assert.equal(pubFps.length, 20);
    assert.equal(pubPage.locators.agreement_checkbox_label.fingerprint, undefined);
    assert.equal(pubPage.locators.publish_success_modal.fingerprint, undefined);

    assert.equal(Object.keys(managePage.locators).length, 4);
    assert.equal(manageFps.length, 4);

    assert.ok(signFps.length >= 2);
    assert.ok(Boolean(signPage.locators.pending_sign_btn.fingerprint));
    assert.ok(pubFps.length + manageFps.length + signFps.length >= 26);

    // Ensure no "<redacted>" placeholder leaked into stableAttrs
    for (const loc of [...pubFps, ...manageFps, ...signFps]) {
      for (const val of Object.values(loc.fingerprint.stableAttrs || {})) {
        assert.notEqual(val, '<redacted>');
      }
    }
  });

  await t.test('resolves all 22 publish_short slots with exact match on live-faithful DOM via dom_radar.js', () => {
    const pubPage = readJson('fanqienovel.com/writer/pages/canonical/publish_short.json');
    const w = new Window({ url: 'https://fanqienovel.com/main/writer/publish-short/', width: 1280, height: 800 });
    try {
      w.document.documentElement.lang = 'zh-CN';
      w.document.body.innerHTML = `
        <div id="app">
          <div class="publish-short arco-theme">
            <div class="publish-short-header">
              <div class="publish-short-header-right">
                <button type="button" data-apm-action="core_chain_short_story_save_draft" class="arco-btn short-publish-save-draft-btn">存草稿</button>
                <button type="button" data-apm-action="core_chain_short_story_next_confirm" class="arco-btn btn-primary-variant">下一步</button>
              </div>
            </div>
            <div class="publish-short-body">
              <textarea placeholder="请输入短故事名称" class="byte-textarea serial-textarea"></textarea>
              <div class="syl-editor pay-node-show-scale">
                <div class="ProseMirror payNode-helper-content" contenteditable="true" role="textbox">
                  <div class="serial-pay-node"><span class="serial-pay-node-badge">75%</span></div>
                </div>
                <div class="payNode-helper-wrap">
                  <div class="payNode-helper-wrap-line-selection" role="button"></div>
                </div>
              </div>
              <div class="publish-short-config">
                <div class="publish-short-config-cover">
                  <div class="publish-short-config-cover-container">
                    <div class="publish-short-config-book-cover-content-desc">封面制作</div>
                    <img alt="cover" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" />
                  </div>
                </div>
                <div class="publish-short-block-item publish_short_config_use_ai">
                  <div role="radiogroup" class="arco-radio-group">
                    <label class="arco-radio"><input type="radio" name="ai" value="1" /><span>是</span></label>
                    <label class="arco-radio"><input type="radio" name="ai" value="0" /><span>否</span></label>
                  </div>
                </div>
                <div class="publish-short-block-item publish-short-config-category">
                  <div class="publish-short-category-select" role="button" aria-label="请选择作品分类"></div>
                  <div class="publish-short-category-select-pop">
                    <div class="publish-short-category-select-item" role="button" aria-label="古风世情">古风世情</div>
                  </div>
                </div>
                <div class="publish-short-block-item publish-short-config-pay">
                  <button type="button" class="arco-btn"><div class="publish-short-config-pay-location-wrapper">去设置</div></button>
                </div>
                <div class="publish-short-block-item publish-short-config-signLicense">
                  <label class="arco-checkbox serial-checkbox"><input type="checkbox" />同意协议</label>
                </div>
              </div>
            </div>
          </div>
          <div class="byte-drawer-wrapper">
            <button type="button" class="byte-drawer-close-icon"></button>
            <div role="tab" class="arco-tabs-header-title">本地上传</div>
            <div class="byte-upload"><input type="file" accept="image/png, image/jpeg" /></div>
            <button type="button" class="arco-btn arco-btn-primary">确认上传</button>
            <button type="button" class="arco-btn arco-btn-primary ai-cover-local-content-btn">确定</button>
          </div>
          <div class="serial-modal publish-short-success-modal byte-modal">发布成功 已提交，预计1天内审核完成</div>
        </div>
      `;
      w.eval(RADAR_SRC);

      const audit = w.__gps.audit(pubPage.locators, { selfHeal: false });
      for (const [slotName, res] of Object.entries(audit.results)) {
        assert.equal(res.status, 'ok', `Expected ${slotName} to resolve cleanly: ${JSON.stringify(res)}`);
        assert.equal(res.match_level, 'exact', `Expected ${slotName} exact primary match: ${JSON.stringify(res)}`);
      }
      assert.equal(audit.summary.broken, 0);
      assert.equal(audit.summary.ok, 22);
    } finally {
      w.close();
    }
  });

  await t.test('resolves short_manage links and short_sign icon-only apply_contract_btn (exact + 0-token self-heal)', () => {
    // 1. short_manage
    const managePage = readJson('fanqienovel.com/writer/pages/canonical/short_manage.json');
    const w1 = new Window({ url: 'https://fanqienovel.com/main/writer/short-manage', width: 1280, height: 800 });
    try {
      w1.document.documentElement.lang = 'zh-CN';
      w1.document.body.innerHTML = `
        <div class="muye-header"><div class="muye-header-user">Author</div></div>
        <div class="short-article-header">
          <div>
            <a href="/main/writer/short-sign">签约管理</a>
            <a href="/main/writer/draft-box">草稿箱</a>
            <a href="/main/writer/publish-short" target="_blank">新建短故事</a>
          </div>
        </div>
      `;
      w1.eval(RADAR_SRC);
      const a1 = w1.__gps.audit(managePage.locators, { selfHeal: false });
      assert.equal(a1.summary.ok, 4);
      assert.equal(a1.summary.broken, 0);
    } finally {
      w1.close();
    }

    // 2. short_sign (exact + icon-only self-heal)
    const mSign = matchUrl('https://fanqienovel.com/main/writer/short-sign', { sitesDir: SITES_DIR });
    const w2 = new Window({ url: 'https://fanqienovel.com/main/writer/short-sign', width: 1280, height: 800 });
    try {
      w2.document.documentElement.lang = 'zh-CN';
      w2.document.body.innerHTML = `
        <div id="app">
          <div class="content new-content">
            <div class="serial-card serial-card-large content-card-wrap path-prefix-short-sign">
              <div class="arco-table arco-table-size-default arco-table-hover short-sign-table">
                <div class="arco-spin">
                  <div class="arco-spin-children">
                    <div class="arco-table-container">
                      <div class="arco-table-content-scroll">
                        <div class="arco-table-content-inner">
                          <table>
                            <tbody>
                              <tr class="arco-table-tr">
                                <td class="arco-table-td">Sample Work</td>
                                <td class="arco-table-td">
                                  <div class="arco-table-cell">
                                    <span class="arco-table-cell-wrap-value">
                                      <div class="short-sign-table-action-wrapper">
                                        <div class="short-sign-table-action short-sign-table-action--unread"><svg class="serial-icon"></svg></div>
                                      </div>
                                    </span>
                                  </div>
                                </td>
                              </tr>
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
      `;
      w2.eval(RADAR_SRC);
      const a2 = w2.__gps.audit(
        {
          short_sign_table: mSign.page.locators.short_sign_table,
          apply_contract_btn: mSign.page.locators.apply_contract_btn,
        },
        { selfHeal: false }
      );
      assert.equal(a2.results.short_sign_table.status, 'ok');
      assert.equal(a2.results.apply_contract_btn.status, 'ok');
      assert.equal(a2.results.apply_contract_btn.match_level, 'exact');

      // Sabotage primary & fallbacks -> verify 0-token fingerprint self-heal recovers icon-only div
      const sabotaged = {
        ...structuredClone(mSign.page.locators.apply_contract_btn),
        primary: { type: 'css', selector: '.legacy-removed-apply-btn' },
        fallbacks: [],
      };
      const healed = w2.__gps.audit({ apply_contract_btn: sabotaged }).results.apply_contract_btn;
      assert.equal(healed.status, 'healed', JSON.stringify(healed));
      assert.equal(healed.verified_unique, true);
    } finally {
      w2.close();
    }
  });

  await t.test('live dogfood regressions: Byte Design aria-hidden modal/drawer visibility, cover/modal button isolation, and dom_radar atoms', async () => {
    const pubPage = readJson('fanqienovel.com/writer/pages/canonical/publish_short.json');
    const pubCap = readJson('fanqienovel.com/writer/capabilities/publish_short_story/capability.json');

    assert.equal(pubCap.constraints.max_file_size_mb, 5);
    assert.deepEqual(pubCap.constraints.allowed_formats, ['jpg', 'jpeg', 'png']);

    const w = new Window({ url: 'https://fanqienovel.com/main/writer/publish-short/12345', width: 1280, height: 800 });
    try {
      w.document.documentElement.lang = 'zh-CN';
      w.document.body.innerHTML = `
        <div id="app">
          <textarea id="title-ta" placeholder="请输入短故事名称"></textarea>
          <span class="decorative" aria-hidden="true"><button type="button">装饰按钮</button></span>
          <div class="byte-drawer-wrapper" aria-hidden="true">
            <div role="tab" class="arco-tabs-header-title">制作封面</div>
            <div role="tab" class="arco-tabs-header-title">本地上传</div>
            <button type="button" class="arco-btn arco-btn-primary make-cover-deal-btns-finish">完成制作</button>
            <button type="button" class="arco-btn arco-btn-primary ai-cover-local-content-btn arco-btn-disabled">确定</button>
          </div>
          <div class="byte-modal-wrapper" aria-hidden="true">
            <div class="serial-modal byte-modal">
              <button type="button" class="byte-btn byte-btn-default">取消</button>
              <button type="button" class="byte-btn byte-btn-primary">继续发布</button>
            </div>
          </div>
          <div class="byte-modal-wrapper" style="display:none" aria-hidden="true">
            <div class="serial-modal byte-modal">
              <button type="button" class="byte-btn byte-btn-primary">隐藏确定</button>
            </div>
          </div>
          <div class="radix-stacked-bg" role="dialog" aria-hidden="true">
            <button type="button">背景弹窗按钮</button>
          </div>
          <div class="MuiDialog-root MuiModal-root" role="presentation" aria-hidden="true">
            <button type="button">MUI背景弹窗按钮</button>
          </div>
          <div class="popover fade" style="opacity:0" aria-hidden="true">
            <button type="button">透明气泡按钮</button>
          </div>
          <div class="ant-modal-mask" aria-hidden="true">
            <button type="button">遮罩层按钮</button>
          </div>
          <div class="byte-modal-wrapper" aria-hidden="true" inert>
            <div class="serial-modal byte-modal">
              <button type="button">惰性弹窗按钮</button>
            </div>
          </div>
          <div class="inert-section" inert>
            <button type="button">惰性区域按钮</button>
          </div>
        </div>
      `;
      w.eval(RADAR_SRC);
      const fanqieSite = JSON.parse(
        fs.readFileSync(path.join(SITES_DIR, 'fanqienovel.com/writer/site.json'), 'utf8')
      );
      w.__gps.configure(fanqieSite.dom_hints);

      // 1. Byte Design visible .byte-modal-wrapper[aria-hidden="true"] must NOT blind role_name locators when site dom_hints are configured
      const contRes = w.__gps.resolveLocator(pubPage.overlays.content_check_modal.locators.content_check_continue_btn);
      assert.equal(contRes.found, true, 'Expected 继续发布 inside visible aria-hidden Byte modal to resolve');
      assert.equal(contRes.el.textContent.trim(), '继续发布');

      // 2. Truly hidden display:none modal, non-overlay aria-hidden decorative nodes,
      // stacked background role="dialog" aria-hidden="true" dialogs, and inert wrappers must remain HIDDEN
      const hiddenModalBtn = w.__gps.resolveLocator({
        primary: { type: 'role_name', role: 'button', name: { zh: ['隐藏确定'] } },
      });
      assert.equal(hiddenModalBtn.found, false);
      const decorativeBtn = w.__gps.resolveLocator({
        primary: { type: 'role_name', role: 'button', name: { zh: ['装饰按钮'] } },
      });
      assert.equal(decorativeBtn.found, false);
      const stackedBgDialogBtn = w.__gps.resolveLocator({
        primary: { type: 'role_name', role: 'button', name: { zh: ['背景弹窗按钮'] } },
      });
      assert.equal(stackedBgDialogBtn.found, false, 'Stacked background role="dialog" aria-hidden="true" must stay HIDDEN');
      const muiStackedBtn = w.__gps.resolveLocator({
        primary: { type: 'role_name', role: 'button', name: { zh: ['MUI背景弹窗按钮'] } },
      });
      assert.equal(muiStackedBtn.found, false, 'Stacked MUI MuiDialog-root MuiModal-root aria-hidden="true" must stay HIDDEN');
      const opacityPopoverBtn = w.__gps.resolveLocator({
        primary: { type: 'role_name', role: 'button', name: { zh: ['透明气泡按钮'] } },
      });
      assert.equal(opacityPopoverBtn.found, false, 'Closed .popover.fade with opacity:0 aria-hidden="true" must stay HIDDEN');
      const antMaskBtn = w.__gps.resolveLocator({
        primary: { type: 'role_name', role: 'button', name: { zh: ['遮罩层按钮'] } },
      });
      assert.equal(antMaskBtn.found, false, '.ant-modal-mask aria-hidden="true" must stay HIDDEN');
      const inertOverlayBtn = w.__gps.resolveLocator({
        primary: { type: 'role_name', role: 'button', name: { zh: ['惰性弹窗按钮'] } },
      });
      assert.equal(inertOverlayBtn.found, false, 'inert overlay wrapper must stay HIDDEN even with byte-modal-wrapper class');
      const inertSectionBtn = w.__gps.resolveLocator({
        primary: { type: 'role_name', role: 'button', name: { zh: ['惰性区域按钮'] } },
      });
      assert.equal(inertSectionBtn.found, false, 'inert ancestor wrapper must stay HIDDEN');

      // 3. cover_drawer_confirm_done_btn must target .ai-cover-local-content-btn ('确定'), NOT earlier '完成制作'
      const doneRes = w.__gps.resolveLocator(pubPage.locators.cover_drawer_confirm_done_btn);
      assert.equal(doneRes.found, true);
      assert.equal(doneRes.el.textContent.trim(), '确定');
      assert.ok(doneRes.el.className.includes('ai-cover-local-content-btn'));

      // 4. cover_crop_confirm_upload_btn must NOT fall back to .ai-cover-local-content-btn ('确定')
      const cropRes = w.__gps.resolveLocator(pubPage.locators.cover_crop_confirm_upload_btn);
      assert.equal(cropRes.found, false);

      // 5. submit_confirm_ok_btn scoped to modal must NOT collide with drawer's '确定' button
      const modalOkRes = w.__gps.resolveLocator(pubPage.overlays.submit_confirm_modal.locators.submit_confirm_ok_btn);
      assert.equal(modalOkRes.found, false);

      // 6. waitEnabled must respect .arco-btn-disabled until removed
      const localDoneEl = doneRes.el;
      setTimeout(() => {
        localDoneEl.classList.remove('arco-btn-disabled');
      }, 40);
      const waitRes = await w.__gps.waitEnabled(pubPage.locators.cover_drawer_confirm_done_btn, {
        timeoutMs: 1000,
        intervalMs: 15,
      });
      assert.equal(waitRes.ok, true);
      assert.ok(waitRes.elapsedMs >= 20, `Expected waitEnabled to wait for arco-btn-disabled removal, got ${waitRes.elapsedMs}ms`);

      // 7. setControlledValue focuses element and dispatches InputEvent with inputType
      const ta = w.document.getElementById('title-ta');
      let seenInputType = null;
      ta.addEventListener('input', (ev) => {
        seenInputType = ev.inputType || null;
      });
      const setRes = w.__gps.setControlledValue(pubPage.locators.story_title_input, '短故事标题');
      assert.equal(setRes.ok, true);
      assert.equal(ta.value, '短故事标题');
      assert.equal(seenInputType, 'insertText');

      // 8. aim() returns JSON-serializable rect objects
      const aimed = w.__gps.aim({ story_title_input: pubPage.locators.story_title_input }, { selfHeal: false });
      assert.doesNotThrow(() => JSON.stringify(aimed));
      assert.ok(Array.isArray(aimed.results.story_title_input.rect.frames));

      // 9. story_body_editor explicitly binds fill_strategy: 'dom' (preserved by CLI --slots)
      // so long-form 300+ paragraph ProseMirror drafts bypass per-paragraph execCommand cleanly
      assert.equal(pubPage.locators.story_body_editor.fill_strategy, 'dom');
      const cliSlots = runCli([
        'match',
        'https://fanqienovel.com/main/writer/publish-short/12345',
        '--slots',
        'story_body_editor',
        '--sites-dir',
        SITES_DIR,
      ]);
      assert.equal(cliSlots.exitCode, 0, cliSlots.output);
      assert.equal(cliSlots.envelope.data.page.locators.story_body_editor.fill_strategy, 'dom');

      const pmEl = w.document.createElement('div');
      pmEl.className = 'ProseMirror';
      pmEl.setAttribute('contenteditable', 'true');
      w.document.body.appendChild(pmEl);
      let execCalled = 0;
      w.document.execCommand = () => {
        execCalled++;
        return false;
      };
      const fillRes = w.__gps.fillRichParagraphs(pubPage.locators.story_body_editor, ['\u3000\u3000第一段', '\u3000\u3000第二段']);
      assert.equal(fillRes.ok, true);
      assert.equal(fillRes.method, 'dom');
      assert.equal(execCalled, 0, 'Fanqie story_body_editor must bind fill_strategy="dom" directly without calling execCommand');
      assert.equal(pmEl.querySelectorAll('p').length, 2);
      assert.equal(pmEl.querySelectorAll('p')[0].textContent, '\u3000\u3000第一段');
    } finally {
      w.close();
    }
  });
});
