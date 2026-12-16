import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { waitForDomSettle } from '../core/bridge_utils.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const RADAR_SRC = fs.readFileSync(path.join(REPO_ROOT, 'core', 'dom_radar.js'), 'utf8');

function createRadarWindow(html, url = 'https://portal.example.com/workbench') {
  const win = new Window({ url, width: 1280, height: 800 });
  win.document.body.innerHTML = html;
  win.eval(RADAR_SRC);
  return win;
}

test('Issue #6 · window.__gps.settle() MutationObserver DOM waiter', async (t) => {
  await t.test('resolves early once DOM mutations quiet down for quietMs', async () => {
    const win = createRadarWindow('<div id="feed"></div>');
    try {
      const feed = win.document.getElementById('feed');
      const p = win.__gps.settle({ quietMs: 60, timeoutMs: 2000, root: '#feed' });

      // Emit two real childList mutations 20ms apart, then stop
      setTimeout(() => {
        const d1 = win.document.createElement('p');
        d1.textContent = 'Comment 1';
        feed.appendChild(d1);
      }, 15);
      setTimeout(() => {
        const d2 = win.document.createElement('p');
        d2.textContent = 'Comment 2';
        feed.appendChild(d2);
      }, 35);

      const res = await p;
      assert.equal(res.settled, true);
      assert.ok(res.mutations >= 2, `Expected >=2 mutations, got ${res.mutations}`);
      assert.ok(res.elapsedMs >= 70 && res.elapsedMs < 1500, `Expected early settle, got ${res.elapsedMs}ms`);
      assert.equal(res.observedRoots, 1);
    } finally {
      win.__gps.dispose();
      win.close();
    }
  });

  await t.test('fails closed with reason="timeout" when continuous substantial mutations never stop', async () => {
    const win = createRadarWindow('<ul id="stream"></ul>');
    let timer = null;
    try {
      const stream = win.document.getElementById('stream');
      let count = 0;
      timer = setInterval(() => {
        const li = win.document.createElement('li');
        li.textContent = `item-${++count}`;
        stream.appendChild(li);
      }, 20);

      const res = await win.__gps.settle({ quietMs: 80, timeoutMs: 220, root: '#stream' });
      assert.equal(res.settled, false);
      assert.equal(res.reason, 'timeout');
      assert.ok(res.mutations > 0);
      assert.ok(res.elapsedMs >= 180);
    } finally {
      if (timer) clearInterval(timer);
      win.__gps.dispose();
      win.close();
    }
  });

  await t.test('isolates style/class jitter by default, supports ignoreAttributes:true and ignoreSelectors', async () => {
    const win = createRadarWindow(`
      <div id="stage">
        <div id="spinner" class="spin-0" style="opacity:0.5"></div>
        <span class="countdown">00:59</span>
      </div>
    `);
    let jitterTimer = null;
    try {
      const spinner = win.document.getElementById('spinner');
      const countdown = win.document.querySelector('.countdown');
      let tick = 0;
      jitterTimer = setInterval(() => {
        tick++;
        spinner.setAttribute('style', `opacity:${(tick % 10) / 10}`);
        spinner.setAttribute('class', `spin-${tick % 4}`);
        countdown.textContent = `00:${String(59 - (tick % 59)).padStart(2, '0')}`;
      }, 15);

      const res = await win.__gps.settle({
        quietMs: 80,
        timeoutMs: 1000,
        root: '#stage',
        ignoreSelectors: ['.countdown'],
      });
      assert.equal(res.settled, true);
      assert.equal(res.mutations, 0);
      assert.ok(res.ignoredMutations > 0, `Expected ignored jitter mutations, got ${res.ignoredMutations}`);

      // Also verify ignoreAttributes: true ignores custom data-* mutations
      clearInterval(jitterTimer);
      jitterTimer = setInterval(() => {
        spinner.setAttribute('data-tick', String(++tick));
      }, 15);
      const resAllIgnored = await win.__gps.settle({
        quietMs: 70,
        timeoutMs: 800,
        root: '#stage',
        ignoreAttributes: true,
      });
      assert.equal(resAllIgnored.settled, true);
      assert.equal(resAllIgnored.mutations, 0);
    } finally {
      if (jitterTimer) clearInterval(jitterTimer);
      win.__gps.dispose();
      win.close();
    }
  });

  await t.test('observes ShadowRoot via shadow:<host> root hint and fails closed when root is missing', async () => {
    const win = createRadarWindow('<wujie-app></wujie-app>');
    try {
      const host = win.document.querySelector('wujie-app');
      const sr = host.attachShadow({ mode: 'open' });
      sr.innerHTML = '<div class="comment-view"></div>';

      const p = win.__gps.settle({ quietMs: 60, timeoutMs: 1500, root: 'shadow:wujie-app' });
      setTimeout(() => {
        const row = win.document.createElement('div');
        row.className = 'comment-row';
        row.textContent = 'Shadow comment loaded';
        sr.querySelector('.comment-view').appendChild(row);
      }, 20);

      const res = await p;
      assert.equal(res.settled, true);
      assert.ok(res.mutations >= 1);
      assert.equal(res.observedRoots, 1);

      const missing = await win.__gps.settle({ quietMs: 40, timeoutMs: 300, root: 'shadow:nonexistent-host' });
      assert.equal(missing.settled, false);
      assert.equal(missing.reason, 'root_not_found');
    } finally {
      win.__gps.dispose();
      win.close();
    }
  });

  await t.test('works in read-only mode and cancels cleanly on dispose()', async () => {
    const win = createRadarWindow('<div id="box"></div>');
    try {
      win.__gps.setReadOnly(true);
      const settledReadOnly = await win.__gps.settle({ quietMs: 30, timeoutMs: 500, root: '#box' });
      assert.equal(settledReadOnly.settled, true);

      const pending = win.__gps.settle({ quietMs: 500, timeoutMs: 2000, root: '#box' });
      setTimeout(() => win.__gps.dispose(), 25);
      const cancelled = await pending;
      assert.equal(cancelled.settled, false);
      assert.equal(cancelled.reason, 'disposed');
    } finally {
      win.close();
    }
  });
});

test('Issue #6 · core/bridge_utils.mjs#waitForDomSettle thin driver wrapper', async (t) => {
  await t.test('auto-injects dom_radar.js and returns settled status from page driver', async () => {
    const win = createRadarWindow('<div id="panel"></div>');
    // Reset __gps so waitForDomSettle exercises autoInject
    win.__gps.dispose();
    assert.equal(win.__gps, undefined);

    const mockPage = {
      async evaluate(fn, arg) {
        const prevWindow = globalThis.window;
        const prevDoc = globalThis.document;
        globalThis.window = win;
        globalThis.document = win.document;
        try {
          if (typeof fn === 'function') return await fn(arg);
          return win.eval(fn);
        } finally {
          globalThis.window = prevWindow;
          globalThis.document = prevDoc;
        }
      },
      async cdp(method, params) {
        if (method === 'Runtime.evaluate') {
          const val = win.eval(params.expression);
          return { result: { value: params.awaitPromise ? await val : val } };
        }
        return {};
      },
    };

    try {
      setTimeout(() => {
        const el = win.document.createElement('span');
        el.textContent = 'Ready';
        win.document.getElementById('panel').appendChild(el);
      }, 20);

      const res = await waitForDomSettle(mockPage, {
        home: REPO_ROOT,
        rootHint: '#panel',
        quietMs: 50,
        timeoutMs: 1500,
      });
      assert.equal(res.ok, true);
      assert.equal(res.settled, true);
      assert.ok(res.elapsedMs >= 50);
      assert.equal(typeof win.__gps.settle, 'function');
    } finally {
      if (win.__gps) win.__gps.dispose();
      win.close();
    }
  });

  await t.test('fails closed cleanly on driver eval errors without throwing', async () => {
    const failingPage = {
      async evaluate() {
        throw new Error('Execution context was destroyed');
      },
    };
    const res = await waitForDomSettle(failingPage, { autoInject: false, quietMs: 50, timeoutMs: 300 });
    assert.equal(res.ok, false);
    assert.equal(res.settled, false);
    assert.equal(res.reason, 'eval_error');
    assert.match(res.error, /Execution context was destroyed/);

    // Also verify non-throwing settled:false (e.g. root_not_found / timeout) always populates error alongside reason
    const notSettledPage = {
      async evaluate() {
        return { settled: false, elapsedMs: 12, mutations: 0, ignoredMutations: 0, reason: 'root_not_found' };
      },
    };
    const nsRes = await waitForDomSettle(notSettledPage, { autoInject: false, quietMs: 50, timeoutMs: 300 });
    assert.equal(nsRes.ok, false);
    assert.equal(nsRes.settled, false);
    assert.equal(nsRes.reason, 'root_not_found');
    assert.equal(nsRes.error, 'root_not_found');
  });
});

test('Issue #6 · window.__gps.snapshot({ format: "indexed_text" }) compact indexed element table', async (t) => {
  await t.test('renders @ref role "label" [state], stays within ~2KB default cap, and closes loop with resolveRef()', () => {
    const rows = [];
    for (let i = 0; i < 120; i++) {
      rows.push(`<button id="btn-${i}">Action Item Number ${i} With Extra Label Padding</button>`);
    }
    const win = createRadarWindow(`
      <main>
        <input type="text" aria-label="Search Comments" value="hello" required />
        <input type="checkbox" aria-label="Unread Only" checked />
        <button id="submit-btn" disabled>Submit Reply</button>
        ${rows.join('\n')}
      </main>
    `);
    try {
      const snap = win.__gps.snapshot({ format: 'indexed_text' });
      assert.equal(snap.format, 'indexed_text');
      assert.equal(snap.truncated, true);
      assert.ok(snap.bytes <= 2048, `Expected <=2048 bytes, got ${snap.bytes}`);
      assert.equal(snap.bytes, snap.text.length);

      const lines = snap.text.split('\n').filter(Boolean);
      assert.ok(lines.length > 5);
      for (const line of lines) {
        assert.match(line, /^@e\d+\s+\S+\s+"[^"]*"(?:\s+\[[^\]]+\])?$/, `Unexpected line format: ${line}`);
      }
      assert.ok(lines.some((l) => l.includes('textbox "Search Comments"') && l.includes('required') && l.includes('val="hello"')));
      assert.ok(lines.some((l) => l.includes('checkbox "Unread Only"') && l.includes('checked=true')));
      assert.ok(lines.some((l) => l.includes('button "Submit Reply"') && l.includes('disabled')));

      // Verify exact RefBook closure with both eN and @eN
      const firstNode = snap.nodes[0];
      assert.ok(firstNode && /^e\d+$/.test(firstNode.ref));
      const resolvedPlain = win.__gps.resolveRef(firstNode.ref);
      const resolvedAt = win.__gps.resolveRef('@' + firstNode.ref);
      assert.equal(resolvedPlain.stale, false);
      assert.equal(resolvedAt.stale, false);
      assert.equal(resolvedPlain.el, resolvedAt.el);
      assert.equal(resolvedPlain.el.getAttribute('aria-label'), 'Search Comments');

      // compactTable: true alias works identically and respects custom maxBytes
      const tight = win.__gps.snapshot({ compactTable: true, maxBytes: 400 });
      assert.equal(tight.format, 'indexed_text');
      assert.ok(tight.bytes <= 400, `Expected <=400 bytes, got ${tight.bytes}`);
    } finally {
      win.__gps.dispose();
      win.close();
    }
  });

  await t.test('captures non-ARIA clickable containers (cursor:pointer, href-less <a>, tab-like <li>/<div>, framework handler) without promoting giant wrappers', () => {
    const win = createRadarWindow(`
      <div id="giant-wrapper" style="cursor:pointer" tabindex="0">
        <button>Header Action 1</button>
        <button>Header Action 2</button>
      </div>
      <ul class="weui-desktop-tab__navs">
        <li id="tab-video" class="weui-desktop-tab__nav weui-desktop-tab__nav_current">视频</li>
        <li id="tab-image" class="weui-desktop-tab__nav">图文</li>
      </ul>
      <div class="tabs-container">
        <div id="xhs-tab" class="reds-tab-item active">评论和@</div>
      </div>
      <div class="comment-card">
        <span class="reply action"><a id="bili-reply" style="cursor:pointer">回复</a></span>
        <div id="vue-like" class="action-like">点赞</div>
        <div id="cursor-reply" style="cursor:pointer">快捷回复</div>
      </div>
    `);
    try {
      // Simulate Vue _vei click listener on a non-ARIA div without cursor:pointer
      const vueLike = win.document.getElementById('vue-like');
      vueLike._vei = { onClick: () => {} };

      const snap = win.__gps.snapshot({ format: 'indexed_text' });
      const byName = new Map(snap.nodes.map((n) => [n.name, n]));

      assert.equal(byName.get('视频')?.role, 'tab');
      assert.equal(byName.get('视频')?.selected, true);
      assert.equal(byName.get('图文')?.role, 'tab');
      assert.equal(byName.get('评论和@')?.role, 'tab');
      assert.equal(byName.get('评论和@')?.selected, true);
      assert.equal(byName.get('回复')?.role, 'button');
      assert.equal(byName.get('点赞')?.role, 'button');
      assert.equal(byName.get('快捷回复')?.role, 'button');

      // Giant wrapper containing multiple interactive descendants MUST NOT be promoted
      assert.equal(
        snap.nodes.some((n) => win.__gps.resolveRef(n.ref).el?.id === 'giant-wrapper'),
        false,
        'giant wrapper must not be promoted'
      );

      // Confirm resolveRef('@eN') points back to the exact DOM node for every promoted control
      const replyNode = byName.get('回复');
      assert.equal(win.__gps.resolveRef('@' + replyNode.ref).el.id, 'bili-reply');
      const tabNode = byName.get('视频');
      assert.equal(win.__gps.resolveRef('@' + tabNode.ref).el.id, 'tab-video');
      assert.ok(snap.text.includes(`@${tabNode.ref} tab "视频" [selected]`));
    } finally {
      win.__gps.dispose();
      win.close();
    }
  });
});
