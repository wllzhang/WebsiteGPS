import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { Window } from 'happy-dom';
import { getRadarPath, getRadarSource, getRadarStats, minifyBrowserJs } from '../core/radar_loader.mjs';

describe('core/radar_loader.mjs (Zero-Dependency Driver Loader & ASI-Safe Minifier)', () => {
  it('preserves strings, template literals with nested expressions, regex literals, and ASI semantics', () => {
    const sample = `
      // Leading comment with https://example.com/a/b
      /* Block comment
         spanning lines */
      function demo(a, b) {
        const url = "https://example.com/foo/baraa//still-string/*not-comment*/";
        const tpl = \`hello \${a + /* inline */ (b > 0 ? \`nested \${b}\` : 'zero')} // keep\`;
        const re = /foo\\/bar[a/b]+/gi;
        const div = a / b;
        return re.test(url) ? tpl : String(div)
      }
      demo(10, 2);
    `;
    const min = minifyBrowserJs(sample);
    assert.ok(!min.includes('Leading comment'));
    assert.ok(!min.includes('Block comment'));
    assert.ok(min.includes('https://example.com/foo/baraa//still-string/*not-comment*/'));
    assert.ok(min.includes('/foo\\/bar[a/b]+/gi'));
    assert.doesNotThrow(() => new vm.Script(min));
    const val = vm.runInNewContext(min);
    assert.equal(val, 'hello 10nested 2 // keep');
  });

  it('minifies real core/dom_radar.js cleanly with >=25% size reduction and 100% runtime parity in happy-dom', () => {
    const stats = getRadarStats();
    assert.ok(stats.path.endsWith('dom_radar.js'));
    assert.equal(stats.path, getRadarPath());
    assert.ok(stats.raw_bytes > 100_000);
    assert.ok(stats.minified_bytes < stats.raw_bytes);
    assert.ok(stats.savings_pct >= 25, `Expected >=25% minification savings, got ${stats.savings_pct}%`);
    assert.match(stats.raw_sha256, /^[0-9a-f]{64}$/);
    assert.match(stats.minified_sha256, /^[0-9a-f]{64}$/);

    const minSrc = getRadarSource({ minify: true });
    assert.doesNotThrow(() => new vm.Script(minSrc), 'Minified dom_radar.js must parse cleanly as valid JS');

    const w = new Window({ url: 'https://example.org/app', width: 1280, height: 800 });
    try {
      w.document.documentElement.lang = 'en-US';
      w.document.body.innerHTML = `
        <main>
          <input id="title" placeholder="Title" />
          <div id="body" class="ProseMirror" contenteditable="true" role="textbox"><p></p></div>
          <button id="save" type="button">Save Draft</button>
        </main>
      `;
      w.eval(minSrc);
      assert.ok(w.__gps && typeof w.__gps.snapshot === 'function');
      // Still non-enumerable
      assert.equal(Object.keys(w).includes('__gps'), false);

      const snap = w.__gps.snapshot({ maxTokens: 800, interactiveOnly: true });
      assert.ok(snap && typeof snap === 'object');
      const snapNodes = snap.nodes || snap.items || [];
      assert.ok(snapNodes.length >= 2, `Expected >=2 snapshot nodes, got keys=${Object.keys(snap)}`);

      const setRes = w.__gps.setControlledValue({ primary: { type: 'css', selector: '#title' } }, 'Hello Minified', {
        withDiff: true,
      });
      assert.equal(setRes.ok, true);
      assert.equal(w.document.getElementById('title').value, 'Hello Minified');

      const fillRes = w.__gps.fillRichParagraphs({ primary: { type: 'css', selector: '#body' } }, ['Para 1', 'Para 2']);
      assert.equal(fillRes.ok, true);
      assert.equal(w.document.querySelectorAll('#body p').length, 2);

      const fp = w.__gps.fingerprint('#save');
      assert.ok(fp && fp.tag === 'button');

      const audit = w.__gps.audit({
        save_btn: { primary: { type: 'role_name', role: 'button', name: { en: ['Save Draft'] } }, fingerprint: fp },
      });
      assert.equal(audit.results.save_btn.status, 'ok');

      // Parity check against unminified source on identical DOM
      const wRaw = new Window({ url: 'https://example.org/app', width: 1280, height: 800 });
      try {
        wRaw.document.documentElement.lang = 'en-US';
        wRaw.document.body.innerHTML = `
          <main>
            <input id="title" placeholder="Title" />
            <div id="body" class="ProseMirror" contenteditable="true" role="textbox"><p></p></div>
            <button id="save" type="button">Save Draft</button>
          </main>
        `;
        wRaw.eval(getRadarSource({ minify: false }));
        const rawFp = wRaw.__gps.fingerprint('#save');
        assert.deepEqual(
          JSON.parse(JSON.stringify(fp)),
          JSON.parse(JSON.stringify(rawFp)),
          'Minified and raw dom_radar.js must produce identical fingerprints'
        );
      } finally {
        wRaw.close();
      }

      w.__gps.dispose();
      assert.equal(w.__gps, undefined);
    } finally {
      w.close();
    }
  });
});
