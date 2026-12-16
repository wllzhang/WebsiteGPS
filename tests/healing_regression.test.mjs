import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RADAR_SRC = fs.readFileSync(path.resolve(__dirname, '..', 'core', 'dom_radar.js'), 'utf8');

function mountPage(html, lang = 'zh-CN') {
  const win = new Window({ url: 'https://creator.example.com/publish', width: 1280, height: 800 });
  win.document.documentElement.lang = lang;
  win.document.body.innerHTML = html;
  win.eval(RADAR_SRC);
  return { win, doc: win.document, gps: win.__gps };
}

/**
 * 20 realistic DOM mutation scenarios representing typical frontend redesigns:
 * hashed class churn, wrapper div insertions, text tweaks, icon updates, sibling shifts,
 * attribute renames, Shadow DOM migration, etc.
 */
const MUTATION_CASES = [
  {
    name: '01: CSS-module hash class churn on submit button',
    before: `<div class="editor-footer"><button class="btn-primary css-a1b2c3" data-testid="save-draft">保存草稿</button><button class="btn-secondary">取消</button></div>`,
    beforeSel: '.css-a1b2c3',
    after: `<div class="editor-footer"><button class="btn-primary css-9z8y7x" data-testid="save-draft">保存草稿</button><button class="btn-secondary">取消</button></div>`,
    targetCheck: (el) => el.getAttribute('data-testid') === 'save-draft',
  },
  {
    name: '02: Minor copy tweak ("保存草稿" -> "暂存草稿") with stable structure',
    before: `<section class="action-bar"><button class="action-draft" data-icon="save">保存草稿</button><button class="action-pub" data-icon="send">立即发布</button></section>`,
    beforeSel: '.action-draft-old-removed', // force heal via broken primary
    captureSel: '.action-draft',
    after: `<section class="action-bar"><button class="action-draft" data-icon="save">暂存草稿</button><button class="action-pub" data-icon="send">立即发布</button></section>`,
    targetCheck: (el) => el.textContent.includes('暂存草稿'),
  },
  {
    name: '03: Extra wrapper div inserted around input',
    before: `<form id="post-form"><div class="field-group"><label>作品标题</label><input name="title" class="title-input" placeholder="请输入标题" /></div></form>`,
    captureSel: '.title-input',
    beforeSel: 'form#post-form > div.field-group > input.title-input',
    after: `<form id="post-form"><div class="field-group"><label>作品标题</label><div class="input-decorator"><input name="title" class="title-input" placeholder="请输入标题" /></div></div></form>`,
    targetCheck: (el) => el.getAttribute('name') === 'title',
  },
  {
    name: '04: ID changed to random React useId while data-e2e and classes persist',
    before: `<div class="toolbar"><button id="upload-cover-btn" data-e2e="cover-upload" class="cover-trigger">上传封面</button></div>`,
    beforeSel: '#upload-cover-btn',
    after: `<div class="toolbar"><button id=":r19:" data-e2e="cover-upload" class="cover-trigger">上传封面</button></div>`,
    targetCheck: (el) => el.getAttribute('data-e2e') === 'cover-upload',
  },
  {
    name: '05: Sibling button inserted before target button + old ID removed',
    before: `<footer class="publish-bar"><button class="btn-preview">预览</button><button id="old-pub-v1" class="btn-submit" data-testid="pub-btn">发表</button></footer>`,
    captureSel: '#old-pub-v1',
    beforeSel: '#old-pub-v1',
    after: `<footer class="publish-bar"><button class="btn-help">帮助</button><button class="btn-preview">预览</button><button class="btn-submit" data-testid="pub-btn">发表</button></footer>`,
    targetCheck: (el) => el.getAttribute('data-testid') === 'pub-btn',
  },
  {
    name: '06: Tag refactor <a> -> <button role="button"> with same aria-label and icon',
    before: `<nav class="top-nav"><a id="new-chap" role="button" aria-label="新建章节" data-icon="plus" class="nav-create">新建章节</a></nav>`,
    beforeSel: 'a#new-chap',
    after: `<nav class="top-nav"><button role="button" aria-label="新建章节" data-icon="plus" class="nav-create">新建章节</button></nav>`,
    targetCheck: (el) => el.getAttribute('aria-label') === '新建章节',
  },
  {
    name: '07: Placeholder text revised slightly while name and type remain',
    before: `<div class="search-box"><input id="kw-old" type="search" name="keyword" placeholder="搜索笔记内容" class="search-field" /></div>`,
    beforeSel: '#kw-old',
    after: `<div class="search-box"><input id="kw-new" type="search" name="keyword" placeholder="搜索笔记、作者或话题" class="search-field" /></div>`,
    targetCheck: (el) => el.getAttribute('name') === 'keyword',
  },
  {
    name: '08: Semantic class renamed (1 of 2 classes changed), anchor label stable',
    before: `<div class="setting-row"><label>定时发布</label><input id="sched-old" type="datetime-local" name="schedule_at" class="picker-base picker-v1" /></div>`,
    beforeSel: '#sched-old',
    after: `<div class="setting-row"><label>定时发布</label><input type="datetime-local" name="schedule_at" class="picker-base picker-v2" /></div>`,
    targetCheck: (el) => el.getAttribute('name') === 'schedule_at',
  },
  {
    name: '09: File upload input moved into nested wrapper with same accept attribute',
    before: `<div class="uploader"><input id="vid-up-1" type="file" accept="video/mp4" class="upload-hidden" /></div>`,
    beforeSel: '#vid-up-1',
    after: `<div class="uploader"><div class="dropzone"><input type="file" accept="video/mp4" class="upload-hidden" /></div></div>`,
    targetCheck: (el) => el.getAttribute('accept') === 'video/mp4',
  },
  {
    name: '10: Transient UI class added + styled-components hash swapped',
    before: `<div class="tabs"><button class="tab-item tab-video sc-abcde" role="tab" aria-controls="panel-video">视频</button><button class="tab-item tab-img sc-fghij" role="tab" aria-controls="panel-img">图文</button></div>`,
    captureSel: '.tab-video',
    beforeSel: '.sc-abcde',
    after: `<div class="tabs"><button class="tab-item tab-video sc-zzzzz active" role="tab" aria-controls="panel-video">视频</button><button class="tab-item tab-img sc-yyyyy" role="tab" aria-controls="panel-img">图文</button></div>`,
    targetCheck: (el) => el.getAttribute('aria-controls') === 'panel-video',
  },
  {
    name: '11: Select dropdown ID dropped, name and label intact',
    before: `<div class="meta-panel"><label>作品分类</label><select id="cat-select-v1" name="category" class="meta-select"><option value="1">科技</option></select></div>`,
    beforeSel: '#cat-select-v1',
    after: `<div class="meta-panel"><label>作品分类</label><select name="category" class="meta-select"><option value="1">科技</option></select></div>`,
    targetCheck: (el) => el.getAttribute('name') === 'category',
  },
  {
    name: '12: Link href query string changed while pathname and text stay',
    before: `<aside class="sidebar"><a id="nav-drafts" href="/creator/drafts?from=v1" class="menu-link">草稿箱</a><a href="/creator/home" class="menu-link">首页</a></aside>`,
    beforeSel: '#nav-drafts',
    after: `<aside class="sidebar"><a href="/creator/drafts?from=v2&tab=all" class="menu-link">草稿箱</a><a href="/creator/home" class="menu-link">首页</a></aside>`,
    targetCheck: (el) => el.getAttribute('href').startsWith('/creator/drafts'),
  },
  {
    name: '13: Checkbox wrapped in new span, label and name kept',
    before: `<div class="agreement"><label><input id="agree-v1" type="checkbox" name="agree_terms" /> 我已阅读协议</label></div>`,
    beforeSel: '#agree-v1',
    after: `<div class="agreement"><label><span class="chk-box"><input type="checkbox" name="agree_terms" /></span> 我已阅读协议</label></div>`,
    targetCheck: (el) => el.getAttribute('name') === 'agree_terms',
  },
  {
    name: '14: Rich text editor class version bump',
    before: `<div class="editor-shell"><div id="ce-v1" contenteditable="true" role="textbox" aria-label="正文编辑区" class="ProseMirror editor-body"></div></div>`,
    beforeSel: '#ce-v1',
    after: `<div class="editor-shell"><div contenteditable="true" role="textbox" aria-label="正文编辑区" class="ProseMirror editor-body-v2"></div></div>`,
    targetCheck: (el) => el.getAttribute('aria-label') === '正文编辑区',
  },
  {
    name: '15: Modal confirm button class hash churn',
    before: `<div class="confirm-modal" role="dialog"><button class="modal-cancel css-111aaa">取消</button><button class="modal-confirm css-222bbb" data-testid="confirm-ok">确认</button></div>`,
    beforeSel: '.css-222bbb',
    after: `<div class="confirm-modal" role="dialog"><button class="modal-cancel css-888xxx">取消</button><button class="modal-confirm css-999yyy" data-testid="confirm-ok">确认</button></div>`,
    targetCheck: (el) => el.getAttribute('data-testid') === 'confirm-ok',
  },
  {
    name: '16: Textarea caption moved down 1 nesting level',
    before: `<section class="compose"><label>视频描述</label><textarea id="desc-old" name="caption" class="caption-box" placeholder="添加作品简介"></textarea></section>`,
    beforeSel: '#desc-old',
    after: `<section class="compose"><label>视频描述</label><div class="textarea-wrap"><textarea name="caption" class="caption-box" placeholder="添加作品简介"></textarea></div></section>`,
    targetCheck: (el) => el.getAttribute('name') === 'caption',
  },
  {
    name: '17: Icon button with data-icon preserved after aria-label wording change',
    before: `<div class="header-tools"><button id="btn-sync" data-icon="cloud-sync" class="tool-btn" aria-label="同步云端">同步</button><button data-icon="trash" class="tool-btn" aria-label="删除">删除</button></div>`,
    beforeSel: '#btn-sync',
    after: `<div class="header-tools"><button data-icon="cloud-sync" class="tool-btn" aria-label="立即同步云端">同步</button><button data-icon="trash" class="tool-btn" aria-label="删除">删除</button></div>`,
    targetCheck: (el) => el.getAttribute('data-icon') === 'cloud-sync',
  },
  {
    name: '18: Shadow DOM internal class hash rotation',
    before: `<wujie-app id="host"></wujie-app>`,
    shadowBefore: `<div class="panel"><button class="weui-btn btn-draft css-aa11bb" data-testid="wx-draft">存草稿</button></div>`,
    beforeSel: '.css-aa11bb',
    rootHint: 'shadow:wujie-app',
    after: `<wujie-app id="host"></wujie-app>`,
    shadowAfter: `<div class="panel"><button class="weui-btn btn-draft css-ff99ee" data-testid="wx-draft">存草稿</button></div>`,
    targetCheck: (el) => el.getAttribute('data-testid') === 'wx-draft',
  },
  {
    name: '19: Tag input inside anchored section after ID removal',
    before: `<div class="tag-section"><label>话题标签</label><input id="tag-input-1" name="topic_tag" class="tag-input" placeholder="输入话题" /></div>`,
    beforeSel: '#tag-input-1',
    after: `<div class="tag-section"><label>话题标签</label><input name="topic_tag" class="tag-input" placeholder="输入话题" /></div>`,
    targetCheck: (el) => el.getAttribute('name') === 'topic_tag',
  },
  {
    name: '20: Pagination next button text refined ("下一页" -> "下页") with aria-label/class preserved',
    before: `<nav class="pager"><button class="pager-prev" aria-label="上一页">上一页</button><button id="next-pg" class="pager-next" aria-label="下一页">下一页</button></nav>`,
    beforeSel: '#next-pg',
    after: `<nav class="pager"><button class="pager-prev" aria-label="上一页">上一页</button><button class="pager-next" aria-label="下一页">下页</button></nav>`,
    targetCheck: (el) => el.classList.contains('pager-next'),
  },
];

describe('0-Token Self-Healing Mutation Regression & Cross-Locale Margin Guard', () => {
  it('achieves >= 85% 0-token self-healing hit rate across 20 DOM mutations with 100% live identity accuracy', () => {
    let healedCount = 0;
    let wrongHealCount = 0;
    const failures = [];

    for (const tc of MUTATION_CASES) {
      // Capture original fingerprint
      const env1 = mountPage(tc.before, 'zh-CN');
      if (tc.shadowBefore) {
        const sr = env1.doc.querySelector('wujie-app').attachShadow({ mode: 'open' });
        sr.innerHTML = tc.shadowBefore;
      }
      const captureSelector = tc.captureSel || tc.beforeSel;
      const origMatches = env1.gps.resolvePrimitive({ type: 'css', selector: captureSelector, root_hint: tc.rootHint });
      assert.equal(origMatches.length, 1, `Capture failed for ${tc.name}`);
      const fp = env1.gps.fingerprint(origMatches[0]);
      env1.win.close();

      // Mutate DOM & run 0-token audit with broken primary selector
      const env2 = mountPage(tc.after, 'zh-CN');
      if (tc.shadowAfter) {
        const sr = env2.doc.querySelector('wujie-app').attachShadow({ mode: 'open' });
        sr.innerHTML = tc.shadowAfter;
      }

      const auditRes = env2.gps.audit({
        target: {
          description: tc.name,
          root_hint: tc.rootHint,
          primary: { type: 'css', selector: tc.beforeSel },
          fingerprint: fp,
        },
      });

      const r = auditRes.results.target;
      if (r.status === 'healed') {
        assert.equal(r.verified_unique, true, `Identity check must pass for ${tc.name}`);
        const resolved = env2.gps.resolvePrimitive(r.candidate_locator, { root_hint: tc.rootHint });
        assert.equal(resolved.length, 1, `Synthesized locator must resolve uniquely for ${tc.name}`);
        if (tc.targetCheck(resolved[0])) {
          healedCount++;
        } else {
          wrongHealCount++;
          failures.push(`${tc.name}: WRONG ELEMENT HEALED`);
        }
      } else {
        failures.push(`${tc.name}: ${r.reason} (top=${r.top_score}, margin=${r.margin})`);
      }
      env2.win.close();
    }

    const hitRate = healedCount / MUTATION_CASES.length;
    assert.equal(wrongHealCount, 0, `Mis-heals occurred: ${failures.join('; ')}`);
    assert.ok(
      hitRate >= 0.85,
      `Expected 0-token healing hit rate >= 85%, got ${(hitRate * 100).toFixed(1)}% (${healedCount}/${MUTATION_CASES.length}). Failures: ${failures.join('; ')}`
    );
  });

  it('prevents Healenium empty-field score inflation via Dynamic Denominator Normalization', () => {
    const { win, gps } = mountPage(`<div id="a"></div><div id="b"></div>`);
    // Two empty divs with only tag matching (no classes/attrs/text/ancestors)
    const emptyA = { tag: 'div', role: 'generic', stableAttrs: {}, semanticClasses: [], text: '', ariaName: '', anchorLabel: '', iconSig: '', ancestorSig: [] };
    const emptyB = { tag: 'span', role: 'generic', stableAttrs: {}, semanticClasses: [], text: '', ariaName: '', anchorLabel: '', iconSig: '', ancestorSig: [] };
    const diffScore = gps.scoreCandidate(emptyA, emptyB);
    // In Healenium, empty classes+otherAttrs gave free points even on mismatched tags!
    // With dynamic denominator, only tagRole is active and tag mismatches -> score MUST be 0!
    assert.equal(diffScore.score, 0);
    assert.equal(diffScore.activeWeight, 0.22);
    win.close();
  });

  it('achieves 0% cross-locale mis-click rate: heals distinguishable controls (score >=0.78, margin >=0.10) and rejects ambiguous sibling buttons', () => {
    // Part A: Distinguishable controls across zh-CN -> ja (must heal accurately + emit locale_hint)
    const goodCases = [
      {
        zh: `<footer class="bar"><button class="btn btn-cancel" data-testid="cancel">取消</button><button class="btn btn-publish" data-testid="publish" data-icon="send">发布作品</button></footer>`,
        ja: `<footer class="bar"><button class="btn btn-cancel" data-testid="cancel">キャンセル</button><button class="btn btn-publish" data-testid="publish" data-icon="send">公開する</button></footer>`,
        sel: '[data-testid="publish"]',
        expectedText: '公開する',
      },
      {
        zh: `<form id="auth-form"><div class="row"><input name="username" class="auth-user" placeholder="用户名" /><input name="email" class="auth-email" placeholder="邮箱" /></div></form>`,
        ja: `<form id="auth-form"><div class="row"><input name="username" class="auth-user" placeholder="ユーザー名" /><input name="email" class="auth-email" placeholder="メール" /></div></form>`,
        sel: 'input[name="username"]',
        expectedAttr: ['name', 'username'],
      },
      {
        zh: `<nav class="side"><a class="nav-draft" href="/studio/drafts" data-icon="draft">草稿箱</a><a class="nav-stats" href="/studio/stats" data-icon="chart">数据</a></nav>`,
        ja: `<nav class="side"><a class="nav-draft" href="/studio/drafts" data-icon="draft">下書き</a><a class="nav-stats" href="/studio/stats" data-icon="chart">分析</a></nav>`,
        sel: 'a.nav-draft',
        expectedText: '下書き',
      },
    ];

    for (const gc of goodCases) {
      const e1 = mountPage(gc.zh, 'zh-CN');
      const fp = e1.gps.fingerprint(gc.sel);
      e1.win.close();

      const e2 = mountPage(gc.ja, 'ja-JP');
      const res = e2.gps.audit({
        target: {
          description: 'Cross-locale distinguishable target',
          primary: { type: 'role_name', role: 'button', name: { zh: ['不存在的旧文案'] } },
          fingerprint: fp,
        },
      }).results.target;

      assert.equal(res.status, 'healed', JSON.stringify(res));
      assert.equal(res.heal_mode, 'cross_locale');
      assert.ok(res.score >= 0.78);
      assert.ok(res.margin >= 0.10);
      assert.equal(res.verified_unique, true);

      const el = e2.gps.resolvePrimitive(res.candidate_locator)[0];
      if (gc.expectedText) assert.equal(el.textContent.trim(), gc.expectedText);
      if (gc.expectedAttr) assert.equal(el.getAttribute(gc.expectedAttr[0]), gc.expectedAttr[1]);
      if (gc.expectedText) {
        assert.equal(res.locale_hint.lang, 'ja');
        assert.equal(res.locale_hint.label, gc.expectedText);
      }
      e2.win.close();
    }

    // Part B: Ambiguous sibling buttons (identical classes, no data-testid/icon) translated zh-CN -> en-US / ja-JP
    // MUST NEVER guess between "Cancel" and "Publish" (mis-click rate MUST BE 0%!)
    const ambiguousPairs = [
      {
        zh: `<div class="modal-actions"><button class="btn">取消</button><button class="btn">发布</button></div>`,
        other: `<div class="modal-actions"><button class="btn">Cancel</button><button class="btn">Publish</button></div>`,
        lang: 'en-US',
      },
      {
        zh: `<div class="modal-actions"><button class="btn">删除</button><button class="btn">保留</button></div>`,
        other: `<div class="modal-actions"><button class="btn">削除</button><button class="btn">保持</button></div>`,
        lang: 'ja-JP',
      },
      {
        zh: `<div class="dialog-foot"><button class="action">不同意</button><button class="action">同意并签署</button></div>`,
        other: `<div class="dialog-foot"><button class="action">Decline</button><button class="action">Agree & Sign</button></div>`,
        lang: 'en-US',
      },
      {
        zh: `<div class="row-ops"><button class="op">撤回</button><button class="op">通过</button></div>`,
        other: `<div class="row-ops"><button class="op">Reject</button><button class="op">Approve</button></div>`,
        lang: 'en-US',
      },
    ];

    let misClicks = 0;
    for (const ap of ambiguousPairs) {
      const e1 = mountPage(ap.zh, 'zh-CN');
      const btns1 = e1.doc.querySelectorAll('button');
      const fp = e1.gps.fingerprint(btns1[1]); // second button ("发布" / "同意并签署")
      e1.win.close();

      const e2 = mountPage(ap.other, ap.lang);
      const res = e2.gps.audit({
        target: {
          description: 'Ambiguous sibling button test',
          primary: { type: 'role_name', role: 'button', name: { zh: ['发布'] } },
          fingerprint: fp,
        },
      }).results.target;

      if (res.status === 'healed') {
        misClicks++;
      } else {
        assert.equal(res.status, 'broken');
        assert.equal(res.heal_mode, 'cross_locale');
        assert.ok(res.reason === 'ambiguous_margin' || res.reason === 'below_threshold' || res.reason === 'identity_check_failed');
      }
      e2.win.close();
    }
    assert.equal(misClicks, 0, 'Cross-locale mis-click rate MUST be strictly 0%');
  });

  it('respects selfHeal: false replay isolation and rejected[] negative blacklist', () => {
    const e1 = mountPage(`<div class="bar"><button id="orig" data-testid="save-btn" class="btn-save">保存</button></div>`);
    const fp = e1.gps.fingerprint('#orig');
    e1.win.close();

    const e2 = mountPage(`<div class="bar"><button data-testid="save-btn" class="btn-save">保存</button></div>`);
    // Replay isolation: selfHeal: false must surface broken primary without silent healing
    const replayRes = e2.gps.audit(
      {
        save: {
          description: 'Save',
          primary: { type: 'css', selector: '#orig' },
          fingerprint: fp,
        },
      },
      { selfHeal: false }
    );
    assert.equal(replayRes.results.save.status, 'broken');
    assert.equal(replayRes.results.save.reason, 'self_heal_disabled');

    // Blacklist: rejecting [data-testid="save-btn"] prevents re-selecting it
    const blacklistedRes = e2.gps.audit({
      save: {
        description: 'Save',
        primary: { type: 'css', selector: '#orig' },
        fingerprint: fp,
        rejected: [{ selector: '[data-testid="save-btn"]', reason: 'previous_verify_failed' }],
      },
    });
    assert.equal(blacklistedRes.results.save.status, 'broken');
    e2.win.close();
  });

  it('blocks false-positive cross-locale healing of unopened overlay/popover locators onto page-chrome controls', () => {
    // Reproduces live Google Flow zh-CN bug: asset_picker_search_input (inside cdk-overlay-pane > flow-add-menu-popover-content)
    // must NEVER cross-heal onto the top header flow-search-bar input.search-input when the popover is closed!
    const eOpen = mountPage(
      `
      <div class="cdk-overlay-container">
        <div class="cdk-overlay-popover">
          <div class="cdk-overlay-pane">
            <flow-add-menu-popover-content>
              <div class="search-wrapper">
                <input type="text" class="asset-search-input" aria-label="Search assets" />
              </div>
            </flow-add-menu-popover-content>
          </div>
        </div>
      </div>
      `,
      'en'
    );
    const savedFp = eOpen.gps.fingerprint('flow-add-menu-popover-content input.asset-search-input');
    eOpen.win.close();

    // Closed canvas in zh-CN: popover unmounted, only header search bar exists
    const eClosed = mountPage(
      `
      <main id="main-content" class="aisandbox-content">
        <flow-project-shell>
          <flow-project-page>
            <div class="page-layout">
              <flow-tile-view-header>
                <header class="header-base header-desktop">
                  <div class="header-desktop-main-row">
                    <div class="header-center-container">
                      <flow-search-bar class="search-bar-container">
                        <div class="search-input-container">
                          <input type="text" class="search-input" aria-label="搜索" />
                        </div>
                      </flow-search-bar>
                    </div>
                  </div>
                </header>
              </flow-tile-view-header>
            </div>
          </flow-project-page>
        </flow-project-shell>
      </main>
      `,
      'zh-CN'
    );

    const auditRes = eClosed.gps.audit({
      asset_picker_search_input: {
        description: 'Search input inside Asset Picker popover',
        primary: { type: 'css', selector: 'flow-add-menu-popover-content input.asset-search-input' },
        depends_on: ['add_media_btn'],
        fingerprint: savedFp,
      },
    });
    assert.equal(
      auditRes.results.asset_picker_search_input.status,
      'broken',
      `Unopened overlay input MUST NOT cross-heal onto header search bar: ${JSON.stringify(auditRes.results.asset_picker_search_input)}`
    );
    eClosed.win.close();
  });

  it('blocks Byte/Arco drawer overlay locators (including deeply nested wrappers) from cross-healing onto page chrome when configured via dom_hints', () => {
    const fanqieSite = JSON.parse(fs.readFileSync(path.resolve('sites/fanqienovel.com/writer/site.json'), 'utf8'));
    for (const wrapperClass of ['byte-drawer-wrapper', 'arco-drawer-wrapper']) {
      // Nest target 16 levels deep inside the drawer wrapper (exceeds old depth=12 cap!)
      const openNested = '<div class="drawer-layer">'.repeat(15);
      const closeNested = '</div>'.repeat(15);
      const eOpen = mountPage(
        `
        <div class="${wrapperClass}">
          ${openNested}
            <button type="button" class="arco-btn arco-btn-primary cover-confirm-btn">确定</button>
          ${closeNested}
        </div>
        `,
        'zh-CN'
      );
      eOpen.gps.configure(fanqieSite.dom_hints);
      const savedFp = eOpen.gps.fingerprint('button.cover-confirm-btn');
      assert.ok(savedFp.ancestorSig.length <= 20, 'ancestorSig must obey schema maxItems: 20');
      assert.ok(
        savedFp.ancestorSig.some((a) => Array.isArray(a.semanticClasses) && a.semanticClasses.includes(wrapperClass)),
        `Expected ${wrapperClass} to be preserved in deeply nested ancestorSig`
      );
      eOpen.win.close();

      // Drawer is now closed; page chrome outside any overlay has a very similar primary confirm button
      const eClosed = mountPage(
        `
        <main class="publish-page">
          <div class="publish-footer">
            <button type="button" class="arco-btn arco-btn-primary">确定</button>
          </div>
        </main>
        `,
        'zh-CN'
      );
      eClosed.gps.configure(fanqieSite.dom_hints);
      const auditRes = eClosed.gps.audit({
        drawer_confirm_btn: {
          description: `Confirm button inside ${wrapperClass}`,
          primary: { type: 'css', selector: 'button.cover-confirm-btn' },
          fingerprint: savedFp,
        },
      });
      assert.equal(
        auditRes.results.drawer_confirm_btn.status,
        'broken',
        `Closed ${wrapperClass} locator MUST NOT cross-heal onto page chrome button: ${JSON.stringify(auditRes.results.drawer_confirm_btn)}`
      );
      eClosed.win.close();
    }
  });

  it('does not apply disjoint-class 0.25 penalty in ancestorNodeSim when only one side has semantic classes', () => {
    const { win, gps } = mountPage(`<div></div>`);

    const makeFp = (ancestorSig) => ({
      tag: 'button',
      role: 'button',
      stableAttrs: {},
      semanticClasses: [],
      text: 'Save',
      ariaName: 'Save',
      anchorLabel: '',
      iconSig: '',
      ancestorSig,
    });

    // 1. Bare vs bare generic div ancestor -> ancestorLCS = 0.5
    const bareScore = gps.scoreCandidate(makeFp([{ tag: 'div' }]), makeFp([{ tag: 'div' }]));
    assert.equal(bareScore.breakdown.ancestorLCS, 0.5);

    // 2. Single-sided class removal (e.g. semantic class removed or converted to hashed class):
    // must NOT be penalized below bare-vs-bare 0.5 (should score ~0.35/0.55 = 0.6364)
    const oneSidedRemoved = gps.scoreCandidate(
      makeFp([{ tag: 'div', semanticClasses: ['card-wrapper'] }]),
      makeFp([{ tag: 'div' }])
    );
    assert.ok(
      oneSidedRemoved.breakdown.ancestorLCS >= bareScore.breakdown.ancestorLCS,
      `Single-sided class removal should not be penalized below bare-vs-bare (0.5), got ${oneSidedRemoved.breakdown.ancestorLCS}`
    );

    const oneSidedAdded = gps.scoreCandidate(
      makeFp([{ tag: 'div', semanticClasses: [] }]),
      makeFp([{ tag: 'div', semanticClasses: ['new-card-wrapper'] }])
    );
    assert.ok(
      oneSidedAdded.breakdown.ancestorLCS >= bareScore.breakdown.ancestorLCS,
      `Single-sided class addition should not be penalized below bare-vs-bare (0.5), got ${oneSidedAdded.breakdown.ancestorLCS}`
    );

    // 3. Both sides have disjoint non-empty semantic classes -> 0.25 penalty still drops below 0.45 LCS floor (0)
    const disjointBoth = gps.scoreCandidate(
      makeFp([{ tag: 'div', semanticClasses: ['cdk-overlay-pane'] }]),
      makeFp([{ tag: 'div', semanticClasses: ['header-row'] }])
    );
    assert.equal(disjointBoth.breakdown.ancestorLCS, 0);

    win.close();
  });

  it('keeps 12-entry ancestorSig parity with legacy fingerprints while preserving deep overlays and excluding trigger classes', () => {
    // 1. 25-level deep DOM: fresh capture stays capped at 12 entries so legacy 12-entry fingerprints score 1.0
    const openDeep = Array.from({ length: 24 }, (_, i) => `<div class="lvl-${i}">`).join('');
    const closeDeep = '</div>'.repeat(24);
    const eDeep = mountPage(
      `<main>${openDeep}<button id="deep-btn" type="button">Deep Action</button>${closeDeep}</main>`
    );
    const freshDeepFp = eDeep.gps.fingerprint('#deep-btn');
    assert.equal(freshDeepFp.ancestorSig.length, 12, 'ancestorSig must stay capped at 12 entries per SPEC.md');
    const legacy12Fp = structuredClone(freshDeepFp);
    const parityScore = eDeep.gps.scoreCandidate(legacy12Fp, freshDeepFp);
    assert.equal(parityScore.breakdown.ancestorLCS, 1);
    assert.equal(parityScore.score, 1);
    eDeep.win.close();

    // 2. Deep overlay (>12 levels above button): overlay entry is preserved in sig[0] while keeping length === 12
    const fanqieSite = JSON.parse(fs.readFileSync(path.resolve('sites/fanqienovel.com/writer/site.json'), 'utf8'));
    const openInner = Array.from({ length: 15 }, (_, i) => `<div class="inner-${i}">`).join('');
    const closeInner = '</div>'.repeat(15);
    const eDeepOv = mountPage(
      `<div class="byte-drawer-wrapper">${openInner}<button class="deep-confirm" type="button">Confirm</button>${closeInner}</div>`
    );
    eDeepOv.gps.configure(fanqieSite.dom_hints);
    const deepOvFp = eDeepOv.gps.fingerprint('.deep-confirm');
    assert.equal(deepOvFp.ancestorSig.length, 12, 'Deep overlay capture must keep ancestorSig length at 12');
    assert.ok(
      deepOvFp.ancestorSig[0].semanticClasses &&
        deepOvFp.ancestorSig[0].semanticClasses.includes('byte-drawer-wrapper'),
      'Deep overlay ancestor must be preserved at sig[0]'
    );
    eDeepOv.win.close();

    // 2b. Standard W3C deep [role="dialog"] works zero-config without dom_hints
    const eDeepW3c = mountPage(
      `<div role="dialog">${openInner}<button class="deep-w3c-confirm" type="button">Confirm</button>${closeInner}</div>`
    );
    const deepW3cFp = eDeepW3c.gps.fingerprint('.deep-w3c-confirm');
    assert.equal(deepW3cFp.ancestorSig.length, 12);
    assert.equal(deepW3cFp.ancestorSig[0].role, 'dialog', 'Pure W3C role="dialog" must be preserved at sig[0] without configure()');
    eDeepW3c.win.close();

    // 3. In-page trigger classes (el-popover__reference, ant-dropdown-trigger, ant-modal-close) must NOT be treated as overlays even when configured
    const eTrigger = mountPage(`
      <main>
        <div class="el-popover__reference ant-dropdown-trigger">
          <button class="open-menu-v1" type="button" aria-label="More Actions">More</button>
        </div>
      </main>
    `);
    eTrigger.gps.configure({ overlay_containers: ['el-popover', 'ant-dropdown', 'ant-modal'] });
    const triggerFp = eTrigger.gps.fingerprint('.open-menu-v1');
    eTrigger.win.close();

    // If mutated to a plain wrapper outside any overlay, it MUST still be allowed to heal (not blocked by overlay guard)
    const eTriggerMut = mountPage(`
      <main>
        <div class="toolbar-actions">
          <button class="open-menu-v2" type="button" aria-label="More Actions">More</button>
        </div>
      </main>
    `);
    const triggerAudit = eTriggerMut.gps.audit({
      more_actions_btn: {
        description: 'In-page dropdown trigger button',
        primary: { type: 'css', selector: '.open-menu-v1' },
        fingerprint: triggerFp,
      },
    });
    assert.equal(
      triggerAudit.results.more_actions_btn.status,
      'healed',
      `In-page el-popover__reference/ant-dropdown-trigger must NOT trigger overlay cross-heal block: ${JSON.stringify(triggerAudit.results.more_actions_btn)}`
    );
    eTriggerMut.win.close();
  });
});
