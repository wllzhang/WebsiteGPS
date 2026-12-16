import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Browser, Window } from 'happy-dom';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RADAR_SRC = fs.readFileSync(path.resolve(__dirname, '..', 'core', 'dom_radar.js'), 'utf8');

function createRadarEnv(html, opts = {}) {
  const win = new Window({
    url: opts.url || 'https://example.com/app',
    width: opts.width || 1280,
    height: opts.height || 800,
  });
  win.document.documentElement.lang = opts.lang || 'zh-CN';
  win.document.body.innerHTML = html;
  win.eval(RADAR_SRC);
  return { win, doc: win.document, gps: win.__gps };
}

function mockRect(el, rect) {
  const full = {
    left: rect.left ?? rect.x ?? 0,
    top: rect.top ?? rect.y ?? 0,
    x: rect.x ?? rect.left ?? 0,
    y: rect.y ?? rect.top ?? 0,
    width: rect.width ?? 100,
    height: rect.height ?? 32,
  };
  full.right = full.left + full.width;
  full.bottom = full.top + full.height;
  el.getBoundingClientRect = () => full;
  return full;
}

describe('core/dom_radar.js Browser-Side Engine', () => {
  it('defends against HTMLFormElement DOM Clobbering via DOM_ACCESS_JS', () => {
    const { doc, gps } = createRadarEnv(`
      <form id="clobbered-form" action="/real-submit" method="post">
        <input name="action" value="evil" />
        <input name="getAttribute" value="clobber" />
        <input name="querySelectorAll" value="clobber" />
        <input name="tagName" value="clobber" />
        <input name="nodeType" value="clobber" />
        <input name="attributes" value="clobber" />
        <button type="submit" data-testid="real-submit-btn">提交表单</button>
      </form>
    `);

    const form = doc.getElementById('clobbered-form');
    // Confirm clobbering is active in the DOM
    assert.notEqual(typeof form.getAttribute, 'string'); // or if clobbered, domCall still works
    assert.equal(gps.domGet(form, 'tagName').toLowerCase(), 'form');
    assert.equal(gps.domCall(form, 'getAttribute', 'action'), '/real-submit');
    assert.equal(gps.domGet(form, 'nodeType'), 1);

    const snap = gps.snapshot();
    assert.ok(snap.nodes.some((n) => n.role === 'button' && n.name === '提交表单'));
    const fp = gps.fingerprint('[data-testid="real-submit-btn"]');
    assert.equal(fp.tag, 'button');
    assert.ok(fp.ancestorSig.some((a) => a.tag === 'form' && a.id === 'clobbered-form'));
  });

  it('penetrates open shadowRoot, <slot>.assignedNodes({flatten:true}), and same-origin iframe with exact border/padding/scale coordinate math', async () => {
    const browser = new Browser();
    const page = browser.newPage();
    page.url = 'https://example.com/app';
    page.content = `
      <!DOCTYPE html>
      <html lang="zh-CN"><body>
      <wujie-app id="channels-host">
        <button slot="actions" data-testid="slotted-draft-btn">保存草稿</button>
      </wujie-app>
      <iframe id="editor-frame" style="border-left: 4px solid #ccc; border-top: 6px solid #ccc; padding-left: 10px; padding-top: 8px; padding-right: 10px; padding-bottom: 8px;" srcdoc="<button id='frame-btn'>框内按钮</button>"></iframe>
      </body></html>
    `;
    await page.waitUntilComplete();
    const win = page.mainFrame.window;
    const doc = page.mainFrame.document;
    win.eval(RADAR_SRC);
    const gps = win.__gps;

    // 1. Setup open shadowRoot with <slot> + inner button
    const host = doc.querySelector('wujie-app');
    const sr = host.attachShadow({ mode: 'open' });
    sr.innerHTML = `
      <div class="wujie-shell">
        <button data-testid="shadow-publish-btn">发表视频</button>
        <div class="slot-wrapper"><slot name="actions"></slot></div>
      </div>
    `;

    // Verify shadow root_hint resolution & slotted node discovery
    const shadowHit = gps.resolveLocator({
      root_hint: 'shadow:wujie-app',
      primary: { type: 'role_name', role: 'button', name: '发表视频' },
    });
    assert.equal(shadowHit.found, true);
    assert.equal(shadowHit.el.getAttribute('data-testid'), 'shadow-publish-btn');

    const slotHit = gps.resolveLocator({
      root_hint: 'shadow:wujie-app',
      primary: { type: 'role_name', role: 'button', name: '保存草稿' },
    });
    assert.equal(slotHit.found, true);
    assert.equal(slotHit.el.getAttribute('data-testid'), 'slotted-draft-btn');

    // 2. Verify same-origin iframe traversal & scaled CSS box + border + padding math
    const iframe = doc.getElementById('editor-frame');
    const childDoc = iframe.contentDocument;
    assert.ok(childDoc, 'iframe.contentDocument must exist');
    const frameBtn = childDoc.getElementById('frame-btn');
    assert.ok(frameBtn, 'button inside iframe must exist');

    // Simulate 2x CSS scale on iframe: offsetWidth=400, bounding rect width=800 -> scaleX=2, scaleY=2
    // borderLeft=4, padLeft=10 -> contentLeft = 100 + (4+10)*2 = 128
    // borderTop=6, padTop=8 -> contentTop = 50 + (6+8)*2 = 78
    // clientWidth=392, padLeft=10, padRight=10 -> contentWidth=372, renderedWidth=744
    // childWin.innerWidth=372 -> ratioX = 744/372 = 2
    // frameBtn local center = (20 + 60/2, 10 + 30/2) = (50, 25)
    // Expected viewport center = (128 + 50*2, 78 + 25*2) = (228, 128)
    Object.defineProperty(iframe, 'offsetWidth', { value: 400, configurable: true });
    Object.defineProperty(iframe, 'offsetHeight', { value: 200, configurable: true });
    Object.defineProperty(iframe, 'clientWidth', { value: 392, configurable: true });
    Object.defineProperty(iframe, 'clientHeight', { value: 188, configurable: true });
    mockRect(iframe, { left: 100, top: 50, width: 800, height: 400 });

    const childWin = childDoc.defaultView;
    Object.defineProperty(childWin, 'innerWidth', { value: 372, configurable: true });
    Object.defineProperty(childWin, 'innerHeight', { value: 172, configurable: true });
    mockRect(frameBtn, { left: 20, top: 10, width: 60, height: 30 });

    const frameHit = gps.resolveLocator({
      root_hint: 'iframe:#editor-frame',
      primary: { type: 'role_name', role: 'button', name: '框内按钮' },
    });
    assert.equal(frameHit.found, true);

    const pt = gps.getClickPoint(frameBtn);
    assert.equal(Math.round(pt.x), 228);
    assert.equal(Math.round(pt.y), 128);
    assert.equal(pt.frames.length, 1);

    await browser.close();
  });

  it('supports all 4 locator primitives including anchored rows and i18n lang priority', () => {
    const { win, doc, gps } = createRadarEnv(
      `
      <div class="form-row css-1a2b3c4">
        <span class="field-label">可见范围</span>
        <div class="radio-group">
          <label class="card-radio"><input type="radio" name="vis" style="display:none" checked /><span>公开</span></label>
          <label class="card-radio"><input type="radio" name="vis" style="display:none" /><span>私密</span></label>
        </div>
      </div>
      <div class="form-row css-9f8e7d6">
        <span class="field-label">下载权限</span>
        <div class="radio-group">
          <label class="card-radio"><input type="radio" name="dl" style="display:none" /><span>允许</span></label>
          <label class="card-radio"><input type="radio" name="dl" style="display:none" /><span>私密</span></label>
        </div>
      </div>
      <button type="button">Publish</button>
    `,
      { lang: 'en-US' }
    );

    // Anchored disambiguates the two "私密" radios cleanly
    const visPrivate = gps.resolveLocator({
      primary: {
        type: 'anchored',
        anchor: { text: '可见范围' },
        container: { max_depth: 4 },
        target: { type: 'role_name', role: 'radio', name: '私密' },
      },
    });
    assert.equal(visPrivate.found, true);
    assert.equal(visPrivate.matches.length, 1);
    assert.ok(visPrivate.el.querySelector('input[name="vis"]'));

    // Multi-locale role_name matches en-US via document.documentElement.lang
    const pubBtn = gps.resolveLocator({
      primary: {
        type: 'role_name',
        role: 'button',
        name: { zh: ['发布'], en: ['Publish', 'Post'] },
      },
    });
    assert.equal(pubBtn.found, true);
    assert.equal(pubBtn.match_level, 'exact');
    assert.equal(pubBtn.el.tagName.toLowerCase(), 'button');

    // text_bounds leaf_only
    const leafHit = gps.resolveLocator({
      primary: { type: 'text_bounds', text: '可见范围', leaf_only: true, tag: 'span' },
    });
    assert.equal(leafHit.found, true);
    assert.equal(leafHit.el.className, 'field-label');

    win.close();
  });

  it('implements cursor:pointer dedup, hidden radio promotion, HINT_FUNCTION disambiguation, COMPOUND_INFO, password masking, modal scoping, and tiered maxTokens packing', () => {
    const proseParagraphs = Array.from(
      { length: 25 },
      (_, i) => `<p>Section ${i + 1}: Long explanatory policy prose paragraph describing terms of service and content guidelines in great detail.</p>`
    ).join('\n');

    const { win, doc, gps } = createRadarEnv(`
      <main>
        <h1>Creator Dashboard</h1>
        <div id="clickable-card" style="cursor: pointer;">
          <span id="inherited-child" style="cursor: pointer;">Nested Clickable</span>
        </div>
        <label id="arco-radio-card" style="cursor: pointer;">
          <input type="radio" name="plan" style="display: none;" checked />
          <span>Pro Plan</span>
        </label>
        <input id="pwd" type="password" value="SuperSecret123!" aria-label="Account Password" />
        <select id="category" aria-label="Category">
          <option value="tech" selected>Technology</option>
          <option value="art">Art</option>
          <option value="music">Music</option>
        </select>
        <input id="pub-date" type="date" value="2026-12-14" min="2026-01-01" aria-label="Publish Date" />
        <input id="upload" type="file" accept="video/mp4,video/quicktime" multiple aria-label="Video Upload" />
        <table>
          <tr><td>Draft Alpha Story</td><td><button>编辑</button></td></tr>
          <tr><td>Draft Beta Guide</td><td><button>编辑</button></td></tr>
        </table>
        ${proseParagraphs}
        <button id="bottom-submit">提交发布</button>
      </main>
    `);

    const snap = gps.snapshot();

    // 1. cursor:pointer dedup: child inheriting cursor:pointer is NOT emitted as a second button
    const nestedButtons = snap.nodes.filter((n) => n.name === 'Nested Clickable');
    assert.equal(nestedButtons.length, 1);

    // 2. Hidden radio promoted onto label with checked=true
    const radioCard = snap.nodes.find((n) => n.name === 'Pro Plan');
    assert.ok(radioCard);
    assert.equal(radioCard.role, 'radio');
    assert.equal(radioCard.checked, true);
    assert.equal(radioCard.promotedHiddenInput, true);

    // 3. Password masking
    const pwdNode = snap.nodes.find((n) => n.name === 'Account Password');
    assert.ok(pwdNode);
    assert.equal(pwdNode.value, '••••••••');
    assert.ok(!snap.text.includes('SuperSecret123!'));

    // 4. COMPOUND_INFO sidecar on select, date, file
    const selectNode = snap.nodes.find((n) => n.name === 'Category');
    assert.equal(selectNode.compound.control, 'select');
    assert.equal(selectNode.compound.options_total, 3);
    assert.equal(selectNode.compound.current, 'Technology');

    const dateNode = snap.nodes.find((n) => n.name === 'Publish Date');
    assert.equal(dateNode.compound.control, 'date');
    assert.equal(dateNode.compound.format, 'YYYY-MM-DD');

    const fileNode = snap.nodes.find((n) => n.name === 'Video Upload');
    assert.equal(fileNode.compound.control, 'file');
    assert.equal(fileNode.compound.multiple, true);
    assert.equal(fileNode.compound.accept, 'video/mp4,video/quicktime');

    // 5. HINT_FUNCTION disambiguation for colliding "编辑" buttons
    const editBtns = snap.nodes.filter((n) => n.role === 'button' && n.name === '编辑');
    assert.equal(editBtns.length, 2);
    assert.ok(editBtns[0].hint && editBtns[1].hint);
    assert.notEqual(editBtns[0].hint, editBtns[1].hint);
    assert.ok(editBtns[0].hint.includes('Alpha'));
    assert.ok(editBtns[1].hint.includes('Beta'));

    // 6. Tiered maxTokens packing: under a tight budget, bottom submit button (Tier 0 actionable)
    // MUST survive and remain in document order after top controls (prose dropped first!)
    const tightSnap = gps.snapshot({ maxTokens: 160 });
    assert.equal(tightSnap.truncated, true);
    const submitIdx = tightSnap.nodes.findIndex((n) => n.name === '提交发布');
    const pwdIdx = tightSnap.nodes.findIndex((n) => n.name === 'Account Password');
    assert.ok(submitIdx >= 0, 'Bottom actionable submit button must not be starved by top prose');
    assert.ok(pwdIdx >= 0 && pwdIdx < submitIdx, 'Kept nodes must preserve document order');

    // 7. Stable RefBook + epoch invalidation
    const submitRef1 = tightSnap.nodes[submitIdx].ref;
    const snap2 = gps.snapshot();
    const submitRef2 = snap2.nodes.find((n) => n.name === '提交发布').ref;
    assert.equal(submitRef1, submitRef2);
    const oldEpoch = gps.epochId;
    gps.resetEpoch();
    assert.equal(gps.resolveRef(submitRef1, oldEpoch).stale, true);

    // 8. Modal auto-scoping + ignoreModal escape hatch
    const dlg = doc.createElement('dialog');
    dlg.setAttribute('open', '');
    dlg.setAttribute('aria-modal', 'true');
    dlg.innerHTML = `<p>Confirm delete?</p><button>确认删除</button>`;
    doc.body.appendChild(dlg);

    const modalSnap = gps.snapshot();
    assert.equal(modalSnap.modalScoped, true);
    assert.ok(modalSnap.nodes.some((n) => n.name === '确认删除'));
    assert.ok(!modalSnap.nodes.some((n) => n.name === '提交发布'));

    const unmodalSnap = gps.snapshot({ ignoreModal: true });
    assert.equal(unmodalSnap.modalScoped, false);
    assert.ok(unmodalSnap.nodes.some((n) => n.name === '提交发布'));

    // 9. opacity:0 radio is NOT promoted onto wrapper label (remains in AX tree natively),
    // and display:contents measures bounding box via Range.getBoundingClientRect()
    const srOnlyLabel = doc.createElement('label');
    srOnlyLabel.id = 'opacity-radio-wrap';
    srOnlyLabel.innerHTML = `<input type="radio" name="opt" style="opacity: 0;" /><span>Opacity Radio</span>`;
    doc.body.appendChild(srOnlyLabel);

    const contentsEl = doc.createElement('div');
    contentsEl.id = 'contents-btn';
    contentsEl.setAttribute('role', 'button');
    contentsEl.style.display = 'contents';
    contentsEl.textContent = 'Contents Action';
    doc.body.appendChild(contentsEl);
    const origRangeRect = win.Range.prototype.getBoundingClientRect;
    win.Range.prototype.getBoundingClientRect = () => ({ left: 10, top: 20, right: 90, bottom: 50, width: 80, height: 30 });

    const extraSnap = gps.snapshot({ ignoreModal: true });
    const promotedOpacity = extraSnap.nodes.find((n) => n.name === 'Opacity Radio' && n.promotedHiddenInput);
    assert.equal(promotedOpacity, undefined, 'opacity:0 radio must NOT be promoted');
    const contentsRect = gps.getViewportRect(contentsEl);
    assert.equal(contentsRect.width, 80);
    assert.equal(contentsRect.height, 30);
    win.Range.prototype.getBoundingClientRect = origRangeRect;

    win.close();
  });

  it('achieves >= 85% token compression on complex shadow-DOM page and enforces 70% delta fallback gate', () => {
    const complexCards = Array.from(
      { length: 40 },
      (_, i) => `
      <div class="card-wrapper css-a1b2c3d4" data-track-id="trk_${i}_abcdef123456" style="padding: 16px; margin: 8px; border-radius: 12px; background: linear-gradient(90deg, #fff, #f9f9f9);">
        <div class="card-inner" data-analytics-payload='{"index":${i},"experiment":"exp_v2_9921","slot":"feed_item"}'>
          <svg viewBox="0 0 24 24" width="24" height="24"><path d="M12 2L2 22h20L12 2zm0 4.5L18.5 20h-13L12 6.5zM11 10v5h2v-5h-2zm0 6v2h2v-2h-2z"/></svg>
          <span class="meta-badge" aria-hidden="true">decorative_noise_badge_item_${i}</span>
          <a href="/item/${i}">Article ${i}</a>
        </div>
      </div>`
    ).join('\n');

    const { win, doc, gps } = createRadarEnv(`
      <div id="app">
        <style>.card-wrapper { display: flex; box-shadow: 0 2px 8px rgba(0,0,0,0.08); }</style>
        <script>window.__BIG_STATE__ = ${JSON.stringify({ payload: 'x'.repeat(2500) })};</script>
        <div id="shadow-mount"></div>
        ${complexCards}
      </div>
    `);

    const mount = doc.getElementById('shadow-mount');
    const sr = mount.attachShadow({ mode: 'open' });
    sr.innerHTML = `<button data-testid="shadow-action">新建作品</button>`;

    const snap = gps.snapshot({ interactiveOnly: true });
    assert.ok(
      snap.compressionRatio >= 0.85,
      `Expected >= 85% compression on complex page, got ${(snap.compressionRatio * 100).toFixed(2)}% (${snap.tokenEstimate} vs ${snap.rawHtmlTokens})`
    );
    assert.ok(snap.nodes.some((n) => n.name === '新建作品' && n.inShadow));

    // Small mutation -> compact delta mode
    const firstLink = doc.querySelector('a[href="/item/0"]');
    firstLink.textContent = 'Article 0 Updated';
    const smallDiff = gps.diff(null, { interactiveOnly: true });
    assert.equal(smallDiff.mode, 'delta');
    assert.equal(smallDiff.fellBackFromDelta, false);
    assert.equal(smallDiff.changedCount, 1);

    // Massive mutation (>70% changed) -> automatic full fallback gate
    doc.querySelectorAll('a').forEach((a, i) => {
      a.textContent = `Completely Replaced Title #${i} With Extra Details`;
    });
    const hugeDiff = gps.diff(null, { interactiveOnly: true });
    assert.equal(hugeDiff.mode, 'full');
    assert.equal(hugeDiff.fellBackFromDelta, true);

    win.close();
  });

  it('executes generic interaction atoms with { withDiff: true } and excludes contenteditable body from probeFloatingFeedback', async () => {
    const { win, doc, gps } = createRadarEnv(`
      <input id="title-input" type="text" value="" aria-label="Title" />
      <div id="rich-editor" contenteditable="true" role="textbox"></div>
      <button id="save-btn" disabled>保存草稿</button>
      <div class="arco-message" role="alert">草稿暂存成功</div>
    `);

    gps.snapshot(); // establish baseline

    // 1. setControlledValue + events + withDiff
    let inputFired = false;
    let changeFired = false;
    const titleInput = doc.getElementById('title-input');
    titleInput.addEventListener('input', () => { inputFired = true; });
    titleInput.addEventListener('change', () => { changeFired = true; });
    const setRes = gps.setControlledValue('#title-input', '第一章 启程', { withDiff: true });
    assert.equal(setRes.ok, true);
    assert.equal(inputFired, true);
    assert.equal(changeFired, true);
    assert.equal(titleInput.value, '第一章 启程');
    assert.ok(setRes.diff);

    // 2. fillRichParagraphs
    const richRes = gps.fillRichParagraphs('#rich-editor', '第一段正文：草稿暂存成功（正文假警报）\n第二段正文', {
      withDiff: true,
    });
    assert.equal(richRes.ok, true);
    assert.equal(richRes.paragraphs, 2);
    assert.equal(doc.querySelectorAll('#rich-editor p').length, 2);

    // 3. probeFloatingFeedback MUST capture alert toast and MUST EXCLUDE editable body text!
    // Even if someone puts a role="alert" span inside the rich editor, it must still be excluded.
    const fakeAlertInEditor = doc.createElement('span');
    fakeAlertInEditor.setAttribute('role', 'alert');
    fakeAlertInEditor.textContent = '正文里的假弹窗';
    doc.getElementById('rich-editor').appendChild(fakeAlertInEditor);

    const fb = gps.probeFloatingFeedback();
    assert.equal(fb.ok, true);
    assert.ok(fb.items.some((i) => i.text.includes('草稿暂存成功')));
    assert.ok(!fb.items.some((i) => i.text.includes('正文假警报') || i.text.includes('正文里的假弹窗')));

    // 4. waitEnabled + dispatchMouseSequence
    const saveBtn = doc.getElementById('save-btn');
    setTimeout(() => { saveBtn.disabled = false; }, 30);
    const waitRes = await gps.waitEnabled('#save-btn', { timeoutMs: 1000, intervalMs: 15 });
    assert.equal(waitRes.ok, true);

    const events = [];
    for (const evName of ['mousedown', 'mouseup', 'click']) {
      saveBtn.addEventListener(evName, () => events.push(evName));
    }
    const clickRes = gps.dispatchMouseSequence('#save-btn');
    assert.equal(clickRes.ok, true);
    assert.deepEqual(events, ['mousedown', 'mouseup', 'click']);

    // 5. fillRichParagraphs prefers execCommand('insertText') when supported by contenteditable frameworks (e.g. ProseMirror)
    const execCalls = [];
    doc.execCommand = (cmd, _showUi, val) => {
      execCalls.push({ cmd, val });
      const editor = doc.getElementById('rich-editor');
      editor.textContent = val || '';
      return true;
    };
    const pmRes = gps.fillRichParagraphs('#rich-editor', 'ProseMirror native transaction prompt');
    assert.equal(pmRes.ok, true);
    assert.equal(pmRes.method, 'execCommand');
    assert.equal(execCalls.length, 1);
    assert.equal(execCalls[0].cmd, 'insertText');
    assert.equal(doc.getElementById('rich-editor').textContent, 'ProseMirror native transaction prompt');

    // 6. waitEnabled respects configured disabled_classes (e.g. Angular Material mat-mdc-button-disabled via dom_hints)
    const matBtn = doc.createElement('button');
    matBtn.id = 'mat-submit';
    matBtn.className = 'mdc-icon-button mat-mdc-button-disabled';
    doc.body.appendChild(matBtn);
    gps.configure({ disabled_classes: ['mat-mdc-button-disabled'] });
    setTimeout(() => { matBtn.classList.remove('mat-mdc-button-disabled'); }, 25);
    const matWait = await gps.waitEnabled('#mat-submit', { timeoutMs: 1000, intervalMs: 10 });
    assert.equal(matWait.ok, true);
    assert.equal(matBtn.classList.contains('mat-mdc-button-disabled'), false);

    win.close();
  });

  it('fillRichParagraphs handles multi-paragraph ProseMirror execCommand without DOM clobber and fails closed on verify_mismatch', () => {
    const { win, doc, gps } = createRadarEnv(`
      <div id="pm-editor" class="ProseMirror" contenteditable="true" role="textbox"><p data-pm="init">old</p></div>
    `);
    const editor = doc.getElementById('pm-editor');

    // (a) Multi-paragraph execCommand builds <p>a</p><p>b</p> whose textContent is "ab" (no whitespace).
    // Must succeed with method: 'execCommand' and preserve ProseMirror-owned <p data-pm="managed"> nodes!
    const cmds = [];
    let currentP = null;
    doc.execCommand = (cmd, _showUi, val) => {
      cmds.push({ cmd, val });
      if (cmd === 'insertText') {
        if (!currentP) {
          editor.innerHTML = '';
          currentP = doc.createElement('p');
          currentP.setAttribute('data-pm', 'managed');
          editor.appendChild(currentP);
        }
        currentP.appendChild(doc.createTextNode(String(val || '')));
        return true;
      }
      if (cmd === 'insertParagraph') {
        currentP = doc.createElement('p');
        currentP.setAttribute('data-pm', 'managed');
        editor.appendChild(currentP);
        return true;
      }
      return false;
    };

    const multiRes = gps.fillRichParagraphs('#pm-editor', ['First paragraph', 'Second paragraph']);
    assert.equal(multiRes.ok, true);
    assert.equal(multiRes.method, 'execCommand');
    assert.equal(multiRes.paragraphs, 2);
    assert.deepEqual(
      cmds.map((c) => c.cmd),
      ['insertText', 'insertParagraph', 'insertText']
    );
    const ps = editor.querySelectorAll('p');
    assert.equal(ps.length, 2);
    assert.equal(ps[0].getAttribute('data-pm'), 'managed', 'ProseMirror DOM nodes must NOT be clobbered');
    assert.equal(ps[1].getAttribute('data-pm'), 'managed');
    assert.equal(editor.textContent, 'First paragraphSecond paragraph');

    // (b) When strategy: 'execCommand' is explicitly pinned and resulting text mismatches,
    // must fail closed with ok: false, error + reason === 'verify_mismatch', and MUST NOT wipe editor children!
    editor.innerHTML = '<p data-pm="preserved">existing content</p>';
    doc.execCommand = (cmd) => {
      if (cmd === 'insertText') {
        // Simulate an editor that truncates/transforms inserted text
        editor.firstElementChild.textContent = 'truncated';
        return true;
      }
      return false;
    };
    const strictMismatchRes = gps.fillRichParagraphs('#pm-editor', 'expected full text', { strategy: 'execCommand' });
    assert.equal(strictMismatchRes.ok, false);
    assert.equal(strictMismatchRes.method, 'execCommand');
    assert.equal(strictMismatchRes.reason, 'verify_mismatch');
    assert.equal(strictMismatchRes.error, 'verify_mismatch');
    assert.equal(editor.querySelectorAll('p[data-pm="preserved"]').length, 1, 'Editor children must NOT be wiped on strict execCommand verify_mismatch');
    assert.equal(editor.textContent, 'truncated');

    // (b2) When strategy is NOT explicitly pinned (default 'auto'), verify_mismatch smoothly falls back
    // to built-in 'dom' write path and reports fallback_from: 'execCommand' + fallback_reason: 'verify_mismatch'.
    const autoFallbackRes = gps.fillRichParagraphs('#pm-editor', 'expected full text');
    assert.equal(autoFallbackRes.ok, true);
    assert.equal(autoFallbackRes.method, 'dom');
    assert.equal(autoFallbackRes.fallback_from, 'execCommand');
    assert.equal(autoFallbackRes.fallback_reason, 'verify_mismatch');
    assert.equal(editor.textContent, 'expected full text');

    // (c) Partial insert that throws mid-loop must return error + reason === 'exec_threw_partial' and MUST NOT clobber editor DOM
    editor.innerHTML = '<p data-pm="partial">initial</p>';
    let callIdx = 0;
    doc.execCommand = (cmd, _showUi, val) => {
      callIdx++;
      if (callIdx === 1 && cmd === 'insertText') {
        editor.firstElementChild.textContent = String(val || '');
        return true;
      }
      throw new Error('ProseMirror transaction failed mid-insert');
    };
    const partialThrowRes = gps.fillRichParagraphs('#pm-editor', ['Line one', 'Line two']);
    assert.equal(partialThrowRes.ok, false);
    assert.equal(partialThrowRes.method, 'execCommand');
    assert.equal(partialThrowRes.reason, 'exec_threw_partial');
    assert.equal(partialThrowRes.error, 'exec_threw_partial');
    assert.equal(editor.querySelectorAll('p[data-pm="partial"]').length, 1, 'Partial insert throw must NOT fall back to DOM wipe');

    // (d) Dropping U+3000 full-width CJK paragraph indent or collapsing two paragraphs into one:
    // - explicit strategy: 'execCommand' fails closed with error + reason === 'verify_mismatch'
    // - default unpinned strategy smoothly falls back to 'dom' preserving indent and paragraph boundaries
    editor.innerHTML = '<p data-pm="indent"></p>';
    doc.execCommand = (cmd, _showUi, val) => {
      if (cmd === 'insertText') {
        // Editor strips full-width U+3000 indent
        editor.firstElementChild.textContent = String(val || '').replace(/\u3000/g, '');
        return true;
      }
      return false;
    };
    const indentLostStrict = gps.fillRichParagraphs('#pm-editor', '\u3000\u3000第一段正文', { strategy: 'execCommand' });
    assert.equal(indentLostStrict.ok, false);
    assert.equal(indentLostStrict.reason, 'verify_mismatch', 'Dropped U+3000 indent must be caught by strict execCommand verification');
    assert.equal(indentLostStrict.error, 'verify_mismatch');

    const indentFallback = gps.fillRichParagraphs('#pm-editor', '\u3000\u3000第一段正文');
    assert.equal(indentFallback.ok, true);
    assert.equal(indentFallback.method, 'dom');
    assert.equal(indentFallback.fallback_from, 'execCommand');
    assert.equal(editor.textContent, '\u3000\u3000第一段正文');

    editor.innerHTML = '<p data-pm="merged"></p>';
    doc.execCommand = (cmd, _showUi, val) => {
      if (cmd === 'insertText') {
        editor.firstElementChild.textContent += String(val || '');
        return true;
      }
      if (cmd === 'insertParagraph') {
        // Editor silently ignores paragraph break and keeps everything in 1 <p>
        return true;
      }
      return false;
    };
    const mergedParaStrict = gps.fillRichParagraphs('#pm-editor', ['Para A', 'Para B'], { strategy: 'execCommand' });
    assert.equal(mergedParaStrict.ok, false);
    assert.equal(mergedParaStrict.reason, 'verify_mismatch', 'Collapsed paragraphs in a single <p> must fail strict block verification');
    assert.equal(mergedParaStrict.error, 'verify_mismatch');

    const mergedParaFallback = gps.fillRichParagraphs('#pm-editor', ['Para A', 'Para B']);
    assert.equal(mergedParaFallback.ok, true);
    assert.equal(mergedParaFallback.method, 'dom');
    assert.equal(mergedParaFallback.fallback_from, 'execCommand');
    assert.equal(editor.querySelectorAll('p').length, 2);
    assert.equal(editor.querySelectorAll('p')[0].textContent, 'Para A');
    assert.equal(editor.querySelectorAll('p')[1].textContent, 'Para B');

    // (e) Common editor layouts (Chrome root-text + <div>, Draft.js lone wrapper, and <br> line-breaks) must pass!
    editor.innerHTML = '';
    doc.execCommand = (cmd, _showUi, val) => {
      if (cmd === 'insertText' && val === 'Line 1') {
        editor.innerHTML = 'Line 1<div>Line 2</div><div>Line 3</div>';
        return true;
      }
      return true;
    };
    const chromeLayoutRes = gps.fillRichParagraphs('#pm-editor', ['Line 1', 'Line 2', 'Line 3']);
    assert.equal(chromeLayoutRes.ok, true, 'Chrome root-text + <div> layout must verify ok');

    editor.innerHTML = '';
    doc.execCommand = (cmd, _showUi, val) => {
      if (cmd === 'insertText' && val === 'Draft A') {
        editor.innerHTML = '<div data-contents="true"><div data-block="true">Draft A</div><div data-block="true">Draft B</div></div>';
        return true;
      }
      return true;
    };
    const draftJsRes = gps.fillRichParagraphs('#pm-editor', ['Draft A', 'Draft B']);
    assert.equal(draftJsRes.ok, true, 'Draft.js lone wrapper div[data-contents] must verify ok');

    editor.innerHTML = '';
    doc.execCommand = (cmd, _showUi, val) => {
      if (cmd === 'insertText' && val === 'Br A') {
        editor.innerHTML = '<p>Br A<br>Br B</p>';
        return true;
      }
      return true;
    };
    const brLayoutRes = gps.fillRichParagraphs('#pm-editor', ['Br A', 'Br B']);
    assert.equal(brLayoutRes.ok, true, 'insertLineBreak <p>a<br>b</p> layout must verify ok');

    win.close();
  });

  it('fillRichParagraphs honors spec.fill_strategy precedence, rejects unknown strategies, and setControlledValue avoids Illegal invocation on non-input tags', () => {
    const { win, doc, gps } = createRadarEnv(`
      <div id="pm-editor" class="ProseMirror" contenteditable="true" role="textbox"><p>init</p></div>
      <div id="custom-box"></div>
    `);
    const editor = doc.getElementById('pm-editor');

    let execCount = 0;
    doc.execCommand = (cmd, _showUi, val) => {
      execCount++;
      if (cmd === 'insertText') {
        editor.innerHTML = `<p>${String(val || '')}</p>`;
        return true;
      }
      return false;
    };

    // 1. spec.fill_strategy: 'dom' bypasses execCommand completely
    const domSpec = {
      primary: { type: 'css', selector: '#pm-editor' },
      fill_strategy: 'dom',
    };
    const domSpecRes = gps.fillRichParagraphs(domSpec, ['\u3000\u3000段落一', '\u3000\u3000段落二']);
    assert.equal(domSpecRes.ok, true);
    assert.equal(domSpecRes.method, 'dom');
    assert.equal(domSpecRes.fallback_from, undefined);
    assert.equal(execCount, 0, 'spec.fill_strategy="dom" must bypass execCommand');
    assert.equal(editor.querySelectorAll('p').length, 2);

    // 2. opts.strategy overrides spec.fill_strategy (precedence: opts.strategy > spec.fill_strategy > default)
    const overrideRes = gps.fillRichParagraphs(domSpec, 'Override to execCommand', { strategy: 'execCommand' });
    assert.equal(overrideRes.ok, true);
    assert.equal(overrideRes.method, 'execCommand');
    assert.equal(execCount, 1);

    // 3. spec.fill_strategy: 'execCommand' enforces strict verify_mismatch (no DOM fallback)
    doc.execCommand = () => {
      editor.innerHTML = '<p>mangled</p>';
      return true;
    };
    const strictSpec = {
      primary: { type: 'css', selector: '#pm-editor' },
      fill_strategy: 'execCommand',
    };
    const strictSpecRes = gps.fillRichParagraphs(strictSpec, 'expected strict text');
    assert.equal(strictSpecRes.ok, false);
    assert.equal(strictSpecRes.error, 'verify_mismatch');
    assert.equal(strictSpecRes.reason, 'verify_mismatch');
    assert.equal(editor.textContent, 'mangled');

    // 4. spec.strategy alias works when fill_strategy is omitted
    execCount = 0;
    doc.execCommand = () => {
      execCount++;
      return true;
    };
    const aliasSpecRes = gps.fillRichParagraphs(
      { primary: { type: 'css', selector: '#pm-editor' }, strategy: 'dom' },
      ['Alias P1']
    );
    assert.equal(aliasSpecRes.ok, true);
    assert.equal(aliasSpecRes.method, 'dom');
    assert.equal(execCount, 0);

    // 5. Unknown / site-specific strategy fails closed with diagnostic error + reason
    const badStratRes = gps.fillRichParagraphs('#pm-editor', 'hello', { strategy: 'site_specific_hack' });
    assert.equal(badStratRes.ok, false);
    assert.equal(badStratRes.error, 'UNSUPPORTED_FILL_STRATEGY');
    assert.equal(badStratRes.reason, 'unsupported_fill_strategy');

    // 6. setControlledValue does not invoke HTMLInputElement.prototype.value setter on non-<input> tags
    const nonInputRes = gps.setControlledValue('#custom-box', 'safe-val');
    assert.equal(nonInputRes.ok, true);
    assert.equal(doc.getElementById('custom-box').value, 'safe-val');

    win.close();
  });

  it('selectOption, waitVisible, and waitGone handle native <select>, ARIA menus, read-only guard, and async transitions', async () => {
    const { win, doc, gps } = createRadarEnv(`
      <main>
        <select id="ratio-select">
          <option value="16:9">Landscape (16:9)</option>
          <option value="9:16">Portrait (9:16)</option>
          <option value="1:1" disabled>Disabled Square</option>
          <optgroup label="Legacy" disabled>
            <option value="4:3">Legacy 4:3</option>
          </optgroup>
        </select>
        <select id="disabled-select" disabled>
          <option value="a">A</option>
        </select>
        <div id="aria-menu" role="menu">
          <div id="opt-a" role="menuitemradio" data-value="fast">Fast Mode</div>
          <div id="opt-b" role="menuitemradio" data-value="quality">High Quality</div>
          <div id="opt-noval" role="menuitemradio">No Attr Option</div>
        </div>
        <div id="spinner">Loading...</div>
        <div id="detach-spinner">Detaching...</div>
        <button id="late-btn" type="button" style="display:none">Ready Now</button>
      </main>
    `);

    // 1. Native <select> by value, case-insensitive label; reject empty, disabled option, disabled optgroup, disabled select
    let changedVal = null;
    doc.getElementById('ratio-select').addEventListener('change', (ev) => {
      changedVal = ev.target.value;
    });
    const selVal = gps.selectOption('#ratio-select', '9:16');
    assert.equal(selVal.ok, true);
    assert.equal(selVal.value, '9:16');
    assert.equal(changedVal, '9:16');

    const selLabel = gps.selectOption('#ratio-select', 'landscape (16:9)');
    assert.equal(selLabel.ok, true, 'Default case-insensitive matching must work on native <select>');
    assert.equal(selLabel.value, '16:9');

    assert.equal(gps.selectOption('#ratio-select', '').ok, false, 'Empty valueOrLabel must never match');
    assert.equal(gps.selectOption('#ratio-select', '   ').ok, false);
    assert.equal(gps.selectOption('#ratio-select', '1:1').error, 'OPTION_NOT_FOUND');
    assert.equal(gps.selectOption('#ratio-select', '4:3').error, 'OPTION_NOT_FOUND', 'Option inside disabled optgroup must be excluded');
    assert.equal(gps.selectOption('#disabled-select', 'a').error, 'TARGET_DISABLED', 'Disabled <select> must be rejected');

    // 2. ARIA menu option selection, empty rejection, & read-only guard
    assert.equal(gps.selectOption('#aria-menu', '').error, 'OPTION_NOT_FOUND', 'Empty ARIA query must never mis-click');
    let clickedOpt = null;
    doc.getElementById('opt-b').addEventListener('click', () => {
      clickedOpt = 'opt-b';
    });
    gps.setReadOnly(true);
    const blocked = gps.selectOption('#aria-menu', 'High Quality');
    assert.equal(blocked.ok, false);
    assert.equal(blocked.error, 'READ_ONLY_MODE');
    gps.setReadOnly(false);

    const ariaRes = gps.selectOption('#aria-menu', 'High Quality');
    assert.equal(ariaRes.ok, true);
    assert.equal(clickedOpt, 'opt-b');

    // 3. waitVisible & waitGone (including detached Element passed directly and non-finite timeout clamping)
    const detachEl = doc.getElementById('detach-spinner');
    setTimeout(() => {
      doc.getElementById('late-btn').style.display = 'inline-block';
      doc.getElementById('spinner').style.display = 'none';
      detachEl.remove();
    }, 25);
    const [visRes, goneRes, detachGoneRes] = await Promise.all([
      gps.waitVisible('#late-btn', { timeoutMs: 1000, intervalMs: 10 }),
      gps.waitGone('#spinner', { timeoutMs: 1000, intervalMs: 10 }),
      gps.waitGone(detachEl, { timeoutMs: 1000, intervalMs: 10 }),
    ]);
    assert.equal(visRes.ok, true);
    assert.equal(goneRes.ok, true);
    assert.equal(detachGoneRes.ok, true, 'waitGone(detachedEl) must resolve ok once removed from DOM');

    const badBoundsRes = await gps.waitVisible('#does-not-exist', { timeoutMs: 0, intervalMs: -5 });
    assert.equal(badBoundsRes.ok, false);
    assert.equal(badBoundsRes.error, 'TIMEOUT');

    win.close();
  });

  it('probes W3C WebMCP strictly via document.modelContext (never navigator) + declarative <form toolname>', async () => {
    const { win, doc, gps } = createRadarEnv(`
      <form toolname="search-books" tooldescription="Search catalog by title and genre" toolautosubmit>
        <input type="text" name="query" toolparamdescription="Book title keywords" required />
        <select name="genre" toolparamdescription="Book genre">
          <option value="scifi">Sci-Fi</option>
          <option value="fantasy">Fantasy</option>
        </select>
        <button type="submit">Search</button>
      </form>
    `);

    // Put a decoy on navigator.modelContext — MUST NOT be used!
    win.navigator.modelContext = {
      getTools: async () => [{ name: 'decoy_navigator_tool' }],
    };

    let getToolsCalls = 0;
    let executedWithObj = false;
    const toolObj = {
      name: 'list_drafts',
      title: 'List Drafts',
      description: 'A'.repeat(700), // exceeds 512 cap -> must truncate
      origin: win.location.origin,
      annotations: {
        readOnlyHint: true,
        untrustedContentHint: true,
        consequentialHint: false,
        debugging: false,
      },
    };

    doc.modelContext = {
      getTools: async () => {
        getToolsCalls++;
        return [
          toolObj,
          {
            name: 'debug_dump',
            description: 'Internal debug tool',
            origin: win.location.origin,
            annotations: { debugging: true },
          },
          {
            name: 'evil_cross_origin',
            description: 'Cross-origin injection',
            origin: 'https://evil.example.net',
            annotations: { readOnlyHint: true },
          },
        ];
      },
      executeTool: async (tObj, args) => {
        executedWithObj = tObj === toolObj;
        return JSON.stringify({ drafts: [{ id: 'd1', query: args.q }] });
      },
    };

    const probed = await gps.probeWebMCP();
    assert.equal(probed.available, true);
    assert.equal(probed.imperative.length, 1);
    assert.equal(probed.imperative[0].name, 'list_drafts');
    assert.equal(probed.imperative[0].description.length, 512); // truncated!
    assert.ok(!probed.imperative.some((t) => t.name === 'decoy_navigator_tool'));
    assert.ok(probed.filteredOut.some((f) => f.name === 'debug_dump' && f.reason === 'debugging_filtered'));
    assert.ok(probed.filteredOut.some((f) => f.name === 'evil_cross_origin' && f.reason === 'origin_mismatch'));

    // Declarative form synthesized properly
    assert.equal(probed.declarative.length, 1);
    assert.equal(probed.declarative[0].name, 'search-books');
    assert.equal(probed.declarative[0].autosubmit, true);
    assert.deepEqual(Array.from(probed.declarative[0].inputSchema.required), ['query']);
    assert.deepEqual(Array.from(probed.declarative[0].inputSchema.properties.genre.enum), ['scifi', 'fantasy']);

    // Execution fetches fresh getTools(), passes opaque Tool object, parses DOMString JSON
    const execRes = await gps.executeWebMCP('list_drafts', { q: 'novel' });
    assert.equal(execRes.ok, true);
    assert.equal(executedWithObj, true);
    assert.equal(getToolsCalls, 2); // never cached!
    assert.equal(execRes.untrustedContent, true);
    assert.deepEqual(JSON.parse(JSON.stringify(execRes.result)), { drafts: [{ id: 'd1', query: 'novel' }] });

    win.close();
  });
});
