import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RADAR_SRC = fs.readFileSync(path.resolve(__dirname, '..', 'core', 'dom_radar.js'), 'utf8');

function createRadarEnv(html, opts = {}) {
  const win = new Window({
    url: opts.url || 'https://app.example.com/studio',
    width: opts.width || 1280,
    height: opts.height || 800,
  });
  win.document.documentElement.lang = opts.lang || 'en-US';
  win.document.body.innerHTML = html;
  win.eval(RADAR_SRC);
  return { win, doc: win.document, gps: win.__gps };
}

function mockRect(el, rect) {
  const full = {
    left: rect.left ?? 0,
    top: rect.top ?? 0,
    x: rect.left ?? 0,
    y: rect.top ?? 0,
    width: rect.width ?? 100,
    height: rect.height ?? 32,
  };
  full.right = full.left + full.width;
  full.bottom = full.top + full.height;
  el.getBoundingClientRect = () => full;
  return full;
}

describe('core/dom_radar.js · Visual Ref Overlay (Set-of-Marks)', () => {
  it('annotates top-level and Shadow DOM refs cleanly without polluting snapshot or feedback', () => {
    const { doc, gps } = createRadarEnv(`
      <main>
        <button id="save-btn">Save Draft</button>
        <div id="shadow-host"></div>
      </main>
    `);

    const host = doc.getElementById('shadow-host');
    const sr = host.attachShadow({ mode: 'open' });
    sr.innerHTML = '<button id="shadow-pub">Publish</button>';

    const saveBtn = doc.getElementById('save-btn');
    const shadowPub = sr.getElementById('shadow-pub');
    mockRect(saveBtn, { left: 20, top: 40, width: 120, height: 36 });
    mockRect(host, { left: 20, top: 100, width: 200, height: 60 });
    mockRect(shadowPub, { left: 30, top: 110, width: 100, height: 36 });

    const snapBefore = gps.snapshot({ interactiveOnly: true });
    assert.equal(snapBefore.nodes.length, 2);

    const shown = gps.showOverlay();
    assert.equal(shown.ok, true);
    assert.equal(shown.annotated, 2);
    assert.equal(shown.truncated, false);
    assert.ok(doc.getElementById('__gps_visual_ref_overlay'));
    assert.equal(doc.querySelectorAll('[data-gps-badge]').length, 2);

    // Overlay nodes must NEVER leak into subsequent snapshots or floating feedback probes
    const snapDuring = gps.snapshot({ interactiveOnly: true });
    assert.equal(snapDuring.nodes.length, 2);
    const fb = gps.probeFloatingFeedback();
    assert.equal(fb.count, 0);

    // Hide removes overlay cleanly
    assert.equal(gps.hideOverlay(), true);
    assert.equal(doc.getElementById('__gps_visual_ref_overlay'), null);
    assert.equal(gps.hideOverlay(), false);
  });

  it('auto-snapshots when RefBook is empty and cleans up on dispose()', () => {
    const { doc, gps } = createRadarEnv(`<button id="go">Go</button>`);
    mockRect(doc.getElementById('go'), { left: 10, top: 10, width: 80, height: 30 });

    const res = gps.showOverlay();
    assert.equal(res.ok, true);
    assert.equal(res.annotated, 1);
    assert.ok(doc.getElementById('__gps_visual_ref_overlay'));

    gps.dispose();
    assert.equal(doc.getElementById('__gps_visual_ref_overlay'), null);
  });
});

describe('core/dom_radar.js · inferShape & Passive Page-Side Network Tap', () => {
  it('summarizes nested JSON shapes within depth and byte budgets and handles cycles', () => {
    const { gps } = createRadarEnv('<div></div>');
    const payload = {
      code: 0,
      message: 'ok',
      longText: 'x'.repeat(120),
      data: {
        items: [{ id: 101, title: 'Hello', tags: ['a', 'b'] }],
        emptyArr: [],
        emptyObj: {},
        'weird-key': true,
      },
    };
    const shape = gps.inferShape(payload);
    assert.equal(shape['$.code'], 'number');
    assert.equal(shape['$.message'], 'string');
    assert.equal(shape['$.longText'], 'string(len=120)');
    assert.equal(shape['$.data.items'], 'array(1)');
    assert.equal(shape['$.data.items[0].id'], 'number');
    assert.equal(shape['$.data.emptyArr'], 'array(0)');
    assert.equal(shape['$.data.emptyObj'], 'object(empty)');
    assert.equal(shape['$.data["weird-key"]'], 'boolean');

    // Circular safety & tight byte budget
    const cyc = { name: 'root' };
    cyc.self = cyc;
    const cycShape = gps.inferShape(cyc);
    assert.equal(cycShape['$.self'], '(circular)');

    const big = {};
    for (let i = 0; i < 60; i++) big['field_' + i] = 'value';
    const truncShape = gps.inferShape(big, { maxBytes: 180 });
    assert.ok(truncShape['(truncated)']);
  });

  it('taps fetch & XHR passively, redacts sensitive query params, defaults to shapeOnly, and restores globals on stop/dispose', async () => {
    const { win, gps } = createRadarEnv('<div></div>');

    const origFetch = async (url) => ({
      url,
      status: 200,
      headers: { get: (k) => (k.toLowerCase() === 'content-type' ? 'application/json; charset=utf-8' : null) },
      clone() {
        return {
          text: async () => JSON.stringify({ ok: true, items: [{ id: 1, secretNote: 'private-text' }] }),
        };
      },
    });
    win.fetch = origFetch;

    const origOpen = win.XMLHttpRequest.prototype.open;
    const origSend = win.XMLHttpRequest.prototype.send;

    const startRes = gps.netTapStart({ includeBody: true });
    assert.equal(startRes.ok, true);
    assert.equal(startRes.alreadyActive, false);
    assert.notEqual(win.fetch, origFetch);

    await win.fetch('https://app.example.com/api/v1/items?page=1&token=SECRET123&sid=XYZ999');
    // Allow microtask queue for cloned.text()
    await new Promise((r) => setTimeout(r, 10));

    // Default dump strips bodies (shapeOnly: true) and redacts sensitive params
    const dumpShapeOnly = gps.netTapDump();
    assert.equal(dumpShapeOnly.active, true);
    assert.equal(dumpShapeOnly.count, 1);
    const first = dumpShapeOnly.entries[0];
    assert.equal(first.method, 'GET');
    assert.equal(first.status, 200);
    assert.equal(first.isJson, true);
    assert.ok(!first.url.includes('SECRET123'));
    assert.ok(!first.url.includes('XYZ999'));
    assert.ok(first.url.includes('token=%3Credacted%3E') || first.url.includes('token=<redacted>'));
    assert.equal(first.body, undefined);
    assert.equal(first.shape['$.items[0].id'], 'number');
    assert.equal(first.shape['$.items[0].secretNote'], 'string');

    // Opt-in body dump works when explicitly requested
    const dumpWithBody = gps.netTapDump({ shapeOnly: false, onlyJson: true, urlIncludes: '/api/v1/items' });
    assert.equal(dumpWithBody.count, 1);
    assert.equal(dumpWithBody.entries[0].body.ok, true);

    // Stop restores exact original fetch & XHR prototypes
    const stopRes = gps.netTapStop();
    assert.equal(stopRes.ok, true);
    assert.equal(stopRes.wasActive, true);
    assert.equal(win.fetch, origFetch);
    assert.equal(win.XMLHttpRequest.prototype.open, origOpen);
    assert.equal(win.XMLHttpRequest.prototype.send, origSend);

    // Also test dispose() auto-restores when still active
    gps.netTapStart();
    assert.notEqual(win.fetch, origFetch);
    gps.dispose();
    assert.equal(win.fetch, origFetch);
  });
});
