import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { Window } from 'happy-dom';
import { getRadarPath, getRadarSource, getRadarStats, minifyBrowserJs } from '../core/radar_loader.mjs';
import { runCli } from '../core/cli.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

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

    // Edge cases caught by lexical review: condition parens + regex, postfix ++/--, flagless regex + instanceof,
    // Unicode idents, property access .in / 2, inline block comment operator separation, integer .toString()
    const edgeSrc = `
      function edge(x) {
        let out = 0;
        if (x > 0) /a 'b'/.test("a 'b'") && (out += 1);
        let c = 10;
        const d = c++ / 2;
        const e = /foo/ instanceof RegExp;
        const π = 6;
        const f = π / 2;
        const obj = { in: 8, return: 4 };
        const g = obj.in / 2 + obj.return / 2;
        const h = 1 + /*sep*/ +2;
        const s = 10 .toString();
        return [out, d, e, f, g, h, s];
      }
      edge(1);
    `;
    const edgeMin = minifyBrowserJs(edgeSrc);
    assert.doesNotThrow(() => new vm.Script(edgeMin), `Minified edge cases must parse:\n${edgeMin}`);
    assert.deepEqual(Array.from(vm.runInNewContext(edgeMin)), [1, 5, true, 3, 6, 3, '10']);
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

      w.__gps.resetEpoch();
      const audit = w.__gps.audit({
        save_btn: { primary: { type: 'role_name', role: 'button', name: { en: ['Save Draft'] } } },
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
        const rawAudit = wRaw.__gps.audit({
          save_btn: { primary: { type: 'role_name', role: 'button', name: { en: ['Save Draft'] } } },
        });
        assert.deepEqual(
          JSON.parse(JSON.stringify(audit.results.save_btn)),
          JSON.parse(JSON.stringify(rawAudit.results.save_btn)),
          'Minified and raw dom_radar.js must produce identical audit results'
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

  it('exposes CLI `radar` metadata, --path --raw, --print --minify --raw, and doctor minified stats', () => {
    const meta = runCli(['radar']);
    assert.equal(meta.exitCode, 0);
    assert.equal(meta.envelope.data.script, undefined, 'Default `radar` must NOT dump JS source into LLM context');
    assert.ok(meta.envelope.data.minified_bytes < meta.envelope.data.raw_bytes);

    const pathRaw = runCli(['radar', '--path', '--raw']);
    assert.equal(pathRaw.exitCode, 0);
    assert.equal(pathRaw.output, getRadarPath());

    const minRaw = runCli(['radar', '--print', '--minify', '--raw']);
    assert.equal(minRaw.exitCode, 0);
    assert.equal(minRaw.output, getRadarSource({ minify: true }));

    // Flag validation & --raw=false truthiness
    assert.equal(runCli(['radar', '--path', '--print']).exitCode, 2);
    assert.equal(runCli(['radar', '--minify']).exitCode, 2);
    assert.equal(runCli(['radar', '--raw']).exitCode, 2);
    const notRaw = runCli(['radar', '--print', '--raw=false']);
    assert.equal(notRaw.exitCode, 0);
    assert.doesNotThrow(() => JSON.parse(notRaw.output), '--raw=false must return JSON envelope, not raw JS');

    const doc = runCli(['doctor']);
    assert.equal(doc.exitCode, 0);
    assert.ok(doc.envelope.data.checks.dom_radar_minified_bytes > 0);
    assert.ok(doc.envelope.data.checks.dom_radar_minify_savings_pct >= 25);
  });

  it('package.json maintains zero runtime dependencies, valid exports map, and clean npm files whitelist', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.dependencies, undefined, 'Zero runtime dependencies hard constraint');
    assert.ok(Array.isArray(pkg.files) && pkg.files.includes('core/') && pkg.files.includes('sites/'));
    assert.equal(pkg.files.includes('tests/'), false, 'tests/ must not be published in npm files whitelist');
    assert.ok(pkg.exports && typeof pkg.exports === 'object');
    for (const [subpath, target] of Object.entries(pkg.exports)) {
      const absTarget = path.resolve(REPO_ROOT, target);
      assert.ok(fs.existsSync(absTarget), `Export "${subpath}" -> "${target}" must exist on disk`);
    }
  });
});
