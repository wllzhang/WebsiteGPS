import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Window } from 'happy-dom';
import {
  ENV_PROBE_PATH,
  evaluateEnvSignals,
  formatEnvReport,
  getEnvProbeScript,
} from '../core/env_guard.mjs';
import {
  HUMAN_PRESETS,
  createMotionDriver,
  gapFactor,
  notchPxFor,
  pickClickPointInRect,
  planClickAction,
  planMouseMove,
  planMouseStroke,
  planTypingSequence,
  planWheelScroll,
  resolveHumanConfig,
  splitHumanPhrases,
} from '../core/human_motion.mjs';
import { runCli } from '../core/cli.mjs';
import { validateSites } from '../core/validator.mjs';

const RADAR_SRC = fs.readFileSync(path.resolve('core/dom_radar.js'), 'utf8');
const PROBE_SRC = getEnvProbeScript();

describe('Optional Non-Intrusive Slices · Env Guard, Stealth Radar & Human Motion', () => {
  it('env_probe.js is strictly read-only: zero DOM mutation and zero window footprint', () => {
    const w = new Window({ url: 'https://creator.douyin.com/creator-micro/content/upload', width: 1440, height: 900 });
    try {
      w.document.body.innerHTML = '<main><button id="pub">保存草稿</button></main>';
      const htmlBefore = w.document.body.innerHTML;
      const winKeysBefore = Object.keys(w).sort();

      const signals = w.eval(PROBE_SRC);

      assert.equal(w.document.body.innerHTML, htmlBefore, 'env_probe must not mutate DOM');
      assert.deepStrictEqual(Object.keys(w).sort(), winKeysBefore, 'env_probe must leave zero window keys');
      assert.equal(signals.v, 1);
      assert.equal(signals.gpsPresent, false);
      assert.equal(signals.gpsEnumerableLeak, false);
      assert.equal(typeof signals.webdriver, 'boolean');
      // Happy-DOM sets navigator.webdriver === true by default; verify clean false when overridden
      Object.defineProperty(w.navigator, 'webdriver', { value: false, configurable: true });
      const cleanSignals = w.eval(PROBE_SRC);
      assert.equal(cleanSignals.webdriver, false);
      assert.ok(Array.isArray(signals.automationGlobals));
      assert.equal(signals.automationGlobals.length, 0);
      assert.equal(fs.existsSync(ENV_PROBE_PATH), true);
    } finally {
      w.close();
    }
  });

  it('env_probe.js detects webdriver, automation globals, CDP console leak, and enumerable __gps leak', () => {
    const w = new Window({ url: 'https://www.xiaohongshu.com/', width: 800, height: 600 });
    try {
      Object.defineProperty(w.navigator, 'webdriver', { value: true, configurable: true });
      w.__playwright__binding__ = () => {};
      w.cdc_adoQpoasnfa76pfcZLmcfl_Array = [];
      w.__gps = { leaked: true }; // Deliberate enumerable leak

      // Simulate CDP Runtime.enable console getter serialization
      const origDebug = w.console.debug;
      w.console.debug = (arg) => {
        if (arg && typeof arg === 'object') void arg.stack;
      };

      const signals = w.eval(PROBE_SRC);
      w.console.debug = origDebug;

      assert.equal(signals.webdriver, true);
      assert.equal(signals.cdpConsoleLeak, true);
      assert.equal(signals.gpsPresent, true);
      assert.equal(signals.gpsEnumerableLeak, true);
      assert.ok(signals.automationGlobals.includes('window.__playwright__binding__'));
      assert.ok(signals.automationGlobals.includes('window.cdc_adoQpoasnfa76pfcZLmcfl_Array'));

      const report = evaluateEnvSignals(signals, { site: 'xiaohongshu.com/creator', env: {} });
      assert.equal(report.status, 'critical');
      assert.equal(report.blocked, true);
      const codes = new Set(report.findings.map((f) => f.code));
      assert.ok(codes.has('WEBDRIVER_TRUE'));
      assert.ok(codes.has('CDP_CONSOLE_LEAK'));
      assert.ok(codes.has('AUTOMATION_GLOBALS'));
      assert.ok(codes.has('GPS_ENUMERABLE_LEAK'));
      assert.ok(codes.has('ABNORMAL_WINDOW_SIZE'));

      const formatted = formatEnvReport(report);
      assert.match(formatted, /CRITICAL \[BLOCKED\]/);
      assert.match(formatted, /WEBDRIVER_TRUE/);
    } finally {
      w.close();
    }
  });

  it('env_guard.mjs is cross-browser/cross-OS aware: clean on Firefox/WebKit and flags CN locale/proxy mismatch', () => {
    // Clean Firefox on macOS — must NOT false-positive on missing window.chrome
    const firefoxClean = evaluateEnvSignals(
      {
        url: 'https://github.com/octocat/hello-world',
        engine: 'firefox',
        webdriver: false,
        cdpConsoleLeak: false,
        automationGlobals: [],
        gpsEnumerableLeak: false,
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:132.0) Gecko/20100101 Firefox/132.0',
        headlessUa: false,
        uaBrandMismatch: false,
        hasChromeObject: false,
        pluginsLength: 0,
        visibilityState: 'visible',
        hasFocus: true,
        outerWidth: 1440,
        outerHeight: 900,
        innerWidth: 1440,
        innerHeight: 820,
        noTaskbar: false,
        platform: 'MacIntel',
        languages: ['en-US', 'en'],
        timezone: 'America/Los_Angeles',
        hardwareConcurrency: 10,
        webglRenderer: 'Apple M3 Pro',
      },
      { env: {} }
    );
    assert.equal(firefoxClean.status, 'clean');
    assert.equal(firefoxClean.blocked, false);
    assert.equal(firefoxClean.findings.length, 0);

    // CN site resolved from registry.json (or expectedRegion/locale_region) with non-CN locale + active proxy + software WebGL -> warn (and blocked in strict mode)
    const registry = JSON.parse(fs.readFileSync(path.resolve('sites/registry.json'), 'utf8'));
    const cnRisk = evaluateEnvSignals(
      {
        url: 'https://creator.douyin.com/creator-micro/content/upload',
        engine: 'chromium',
        webdriver: false,
        cdpConsoleLeak: false,
        automationGlobals: [],
        hasChromeObject: true,
        pluginsLength: 5,
        visibilityState: 'visible',
        hasFocus: true,
        outerWidth: 1440,
        outerHeight: 900,
        innerWidth: 1400,
        innerHeight: 820,
        noTaskbar: false,
        languages: ['en-US'],
        timezone: 'UTC',
        hardwareConcurrency: 8,
        webglRenderer: 'Google SwiftShader',
      },
      { registry, env: { HTTPS_PROXY: 'http://127.0.0.1:7890' }, strict: true }
    );
    assert.equal(cnRisk.region, 'cn');
    assert.equal(cnRisk.status, 'warn');
    assert.equal(cnRisk.blocked, true);
    const codes = new Set(cnRisk.findings.map((f) => f.code));
    assert.ok(codes.has('SOFTWARE_WEBGL_RENDERER'));
    assert.ok(codes.has('LOCALE_REGION_MISMATCH'));
    assert.ok(codes.has('CN_REGION_PROXY_ENV'));

    // Explicit expectedRegion / locale_region also drives CN checks without registry
    const explicitCn = evaluateEnvSignals(
      {
        url: 'https://unknown.example/app',
        engine: 'firefox',
        webdriver: false,
        cdpConsoleLeak: false,
        automationGlobals: [],
        visibilityState: 'visible',
        hasFocus: true,
        outerWidth: 1440,
        outerHeight: 900,
        innerWidth: 1400,
        innerHeight: 820,
        languages: ['en-US'],
        timezone: 'UTC',
        hardwareConcurrency: 8,
      },
      { expectedRegion: 'cn', env: {} }
    );
    assert.equal(explicitCn.region, 'cn');
    assert.ok(explicitCn.findings.some((f) => f.code === 'LOCALE_REGION_MISMATCH'));
  });

  it('dom_radar.js mounts non-enumerably, supports aim() rects, read-only guard, and clean dispose()', () => {
    const w = new Window({ url: 'https://creator.example.com/editor', width: 1280, height: 800 });
    try {
      w.document.body.innerHTML = `
        <form>
          <input id="title-input" aria-label="作品标题" placeholder="输入标题" />
          <div id="rich-body" contenteditable="true"></div>
          <button id="save-draft" type="button">存草稿</button>
        </form>
      `;
      const btn = w.document.getElementById('save-draft');
      btn.getBoundingClientRect = () => ({ left: 400, top: 300, width: 120, height: 40, right: 520, bottom: 340 });
      const inp = w.document.getElementById('title-input');
      inp.getBoundingClientRect = () => ({ left: 100, top: 120, width: 320, height: 36, right: 420, bottom: 156 });

      w.eval(RADAR_SRC);

      // Stealth mount: window.__gps works, yet hidden from Object.keys(window)
      assert.ok(w.__gps && typeof w.__gps.aim === 'function');
      assert.equal(Object.keys(w).includes('__gps'), false, '__gps must not leak in Object.keys(window)');

      const probeWithRadar = w.eval(PROBE_SRC);
      assert.equal(probeWithRadar.gpsPresent, true);
      assert.equal(probeWithRadar.gpsEnumerableLeak, false);

      // aim() returns exact viewport rect alongside ref
      const aimed = w.__gps.aim({
        save_btn: { primary: { type: 'css', selector: '#save-draft' } },
        title: { primary: { type: 'css', selector: '#title-input' } },
      });
      assert.equal(aimed.results.save_btn.status, 'ok');
      assert.equal(aimed.results.save_btn.rect.x, 460);
      assert.equal(aimed.results.save_btn.rect.y, 320);
      assert.equal(aimed.results.save_btn.rect.width, 120);
      assert.equal(aimed.results.title.rect.left, 100);

      // Read-only mode blocks synthetic DOM clicks & value setters while returning rect for native driver
      assert.equal(w.__gps.setReadOnly(true), true);
      assert.equal(w.__gps.isReadOnly(), true);

      let clicked = false;
      btn.addEventListener('click', () => { clicked = true; });
      const clickBlocked = w.__gps.dispatchMouseSequence('#save-draft');
      assert.equal(clickBlocked.ok, false);
      assert.equal(clickBlocked.error, 'READ_ONLY_MODE');
      assert.equal(clickBlocked.rect.x, 460);
      assert.equal(clicked, false);

      const inputBlocked = w.__gps.setControlledValue('#title-input', 'hello');
      assert.equal(inputBlocked.ok, false);
      assert.equal(inputBlocked.error, 'READ_ONLY_MODE');
      assert.equal(inp.value, '');

      const richBlocked = w.__gps.fillRichParagraphs('#rich-body', 'line1\nline2');
      assert.equal(richBlocked.ok, false);
      assert.equal(richBlocked.error, 'READ_ONLY_MODE');

      // Dispose removes window.__gps completely
      assert.equal(w.__gps.dispose(), true);
      assert.equal('__gps' in w, false);
      const probeAfterDispose = w.eval(PROBE_SRC);
      assert.equal(probeAfterDispose.gpsPresent, false);
      assert.equal(probeAfterDispose.gpsEnumerableLeak, false);
    } finally {
      w.close();
    }
  });

  it('human_motion.mjs plans Bezier mouse trajectories, cross-OS wheel notches, and CHI/IME typing', () => {
    const cfg = resolveHumanConfig('careful');
    assert.equal(cfg.typing_delay, HUMAN_PRESETS.careful.typing_delay);

    // Deterministic Bezier stroke lands on exact endpoint
    const stroke = planMouseStroke(100, 120, 540, 380, cfg, { seed: 42 });
    assert.ok(stroke.length >= cfg.mouse_min_steps);
    assert.deepStrictEqual(
      { x: stroke[stroke.length - 1].x, y: stroke[stroke.length - 1].y },
      { x: 540, y: 380 }
    );

    // Forced overshoot produces multi-leg trajectory still landing on exact target
    const moveOver = planMouseMove(80, 90, 620, 410, cfg, { seed: 7, overshoot: true });
    assert.equal(moveOver.overshoot, true);
    assert.ok(moveOver.waypoints.length >= 6);
    assert.deepStrictEqual(
      { x: moveOver.waypoints[moveOver.waypoints.length - 1].x, y: moveOver.waypoints[moveOver.waypoints.length - 1].y },
      { x: 620, y: 410 }
    );

    // Target click sampling stays strictly within rect bounds and is not hardcoded dead-center
    const rect = { left: 300, top: 200, width: 160, height: 48 };
    const samples = new Set();
    for (let s = 1; s <= 15; s++) {
      const pt = pickClickPointInRect(rect, { kind: 'button', cfg, seed: s });
      assert.ok(pt.x >= rect.left + 2 && pt.x <= rect.left + rect.width - 2);
      assert.ok(pt.y >= rect.top + 2 && pt.y <= rect.top + rect.height - 2);
      samples.add(`${pt.x},${pt.y}`);
    }
    assert.ok(samples.size > 3, 'click sampling should vary naturally across runs');

    const inputPt = pickClickPointInRect(rect, { kind: 'input', cfg, seed: 99 });
    assert.ok(inputPt.x <= rect.left + rect.width * 0.4, 'input clicks bias naturally toward left text entry area');

    // Cross-OS wheel notch physics
    assert.equal(notchPxFor('MacIntel'), 40);
    assert.equal(notchPxFor('darwin'), 40);
    assert.equal(notchPxFor('Win32'), 100);
    assert.equal(notchPxFor('Linux x86_64'), 120);

    const scrollWin = planWheelScroll(500, { platform: 'Win32', cfg, seed: 12 });
    assert.equal(scrollWin.notchPx, 100);
    assert.ok(scrollWin.steps.length >= 5);
    assert.ok(scrollWin.steps.every((st) => Math.abs(st.deltaY) === 100 && st.delayMs > 0));

    // CHI 2018 hand alternation faster than same-hand; word-start slower
    assert.ok(gapFactor('a', 'k') < gapFactor('a', 's'));
    assert.ok(gapFactor(' ', 'a') > gapFactor('a', 'k'));

    // CJK/ASCII phrase splitting preserves exact text round-trip
    const cnText = '今天天气真不错，我们用WebsiteGPS完成本地跨平台测试！效果很稳。';
    const chunks = splitHumanPhrases(cnText, { seed: 3 });
    assert.ok(chunks.length >= 3);
    assert.equal(chunks.join(''), cnText);

    const cnPlan = planTypingSequence(cnText, { cfg, seed: 3 });
    assert.equal(cnPlan.mode, 'ime_chunks');
    assert.equal(cnPlan.steps.map((s) => s.text).join(''), cnText);

    const enPlan = planTypingSequence('hello world', { cfg, seed: 3 });
    assert.equal(enPlan.mode, 'keystrokes');
    assert.equal(enPlan.steps.map((s) => s.char).join(''), 'hello world');
  });

  it('createMotionDriver integrates dom_radar aim() -> native adapter replay with zero (0,0) teleport', async () => {
    const events = [];
    const adapter = {
      move(x, y) { events.push({ op: 'move', x, y }); },
      down(o) { events.push({ op: 'down', ...o }); },
      up(o) { events.push({ op: 'up', ...o }); },
      wheel(dx, dy) { events.push({ op: 'wheel', dx, dy }); },
      insertText(text) { events.push({ op: 'insertText', text }); },
      typeChar(char) { events.push({ op: 'typeChar', char }); },
      sleep() {}, // instant in unit test
    };

    const driver = createMotionDriver(adapter, { preset: 'fast', platform: 'Win32', seed: 101 });
    const startCursor = driver.getCursor();
    assert.ok(startCursor.x >= 380 && startCursor.y >= 45, 'initial cursor must not start at (0,0)');

    const clickPlan = await driver.clickRect({ left: 400, top: 300, width: 120, height: 40 }, { kind: 'button' });
    assert.equal(driver.getCursor().x, clickPlan.target.x);
    assert.equal(driver.getCursor().y, clickPlan.target.y);
    assert.ok(events.some((e) => e.op === 'move'));
    assert.ok(events.some((e) => e.op === 'down' && e.button === 'left'));
    assert.ok(events.some((e) => e.op === 'up' && e.button === 'left'));

    await driver.scrollBy(300);
    assert.ok(events.some((e) => e.op === 'wheel' && e.dy === 100));

    await driver.typeText('跨平台测试。');
    const inserted = events.filter((e) => e.op === 'insertText').map((e) => e.text).join('');
    assert.equal(inserted, '跨平台测试。');

    // Verify planClickAction standalone contract
    const standalone = planClickAction({ x: 120, y: 80 }, { x: 500, y: 400, width: 80, height: 32 }, { seed: 5 });
    assert.ok(standalone.totalMs > 0);
    assert.ok(standalone.aimDelayMs > 0 && standalone.holdMs > 0);
  });

  it('CLI env-check evaluates signal JSON, formats report, prints probe, and blocks on critical risks', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wgps-env-'));
    try {
      const sigPath = path.join(tmpDir, 'signals.json');
      fs.writeFileSync(
        sigPath,
        JSON.stringify({
          url: 'https://creator.douyin.com/creator-micro/content/upload',
          engine: 'chromium',
          webdriver: true,
          cdpConsoleLeak: false,
          automationGlobals: [],
          hasChromeObject: true,
          pluginsLength: 4,
          visibilityState: 'visible',
          hasFocus: true,
          outerWidth: 1440,
          outerHeight: 900,
          innerWidth: 1440,
          innerHeight: 820,
          languages: ['zh-CN'],
          timezone: 'Asia/Shanghai',
          hardwareConcurrency: 12,
        })
      );

      const probeRes = runCli(['env-check', '--print-probe']);
      assert.equal(probeRes.exitCode, 0);
      assert.ok(probeRes.envelope.data.bytes > 500);

      const reportRes = runCli(['env-check', '--signals', sigPath, '--report']);
      assert.equal(reportRes.exitCode, 0);
      assert.equal(reportRes.envelope.data.status, 'critical');
      assert.equal(reportRes.envelope.data.blocked, true);
      assert.match(reportRes.output, /WebsiteGPS Environment Risk Report/);

      const blockedRes = runCli(['env-check', '--signals', sigPath, '--fail-on-block']);
      assert.equal(blockedRes.exitCode, 78); // SECURITY_BLOCK
      assert.equal(blockedRes.envelope.error.code, 'SECURITY_BLOCK');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('dom_radar.js supports i18n on anchored locators and triggers cross_locale mode when anchored locale is missing', () => {
    const w = new Window({ url: 'https://kdp.amazon.com/title-setup/kindle/123/content', width: 1280, height: 800 });
    try {
      // Simulate page with language set only via meta content-language (no <html lang>)
      w.document.head.innerHTML = '<meta http-equiv="content-language" content="de-DE" />';
      w.document.body.innerHTML = `
        <main>
          <div class="ai-row" style="width:320px">
            <span>KI-generierte Inhalte</span>
            <input type="radio" name="ai" id="ai-yes" />
          </div>
          <div class="other-row" style="width:320px">
            <span>Andere Option</span>
            <input type="radio" name="other" id="other-yes" />
          </div>
        </main>`;
      w.eval(RADAR_SRC);

      // 1. Anchored role-only target receives spec.i18n on its anchor
      const locWithI18n = {
        primary: {
          type: 'anchored',
          anchor: { text: { en: ['AI-generated content'], zh: ['AI生成'] } },
          container: { max_depth: 3 },
          target: { type: 'role_name', role: 'radio' },
        },
        i18n: { de: ['KI-generierte Inhalte'] },
      };
      const resolved = w.__gps.resolveLocator(locWithI18n);
      assert.equal(resolved.found, true);
      assert.equal(resolved.el.id, 'ai-yes');

      // 2. When 'de' is absent from anchored anchor.text & spec.i18n, audit triggers cross_locale mode!
      const anchoredWithoutDe = {
        primary: {
          type: 'anchored',
          anchor: { text: { en: ['AI-generated content'], zh: ['AI生成'] } },
          container: { max_depth: 3 },
          target: { type: 'role_name', role: 'radio' },
        },
        fingerprint: {
          tag: 'input',
          role: 'radio',
          id: 'ai-yes',
          stableAttrs: { name: 'ai', type: 'radio' },
          ancestorSig: [{ tag: 'div', semanticClasses: ['ai-row'] }, { tag: 'main' }],
          lang: 'en',
        },
      };
      const auditRes = w.__gps.audit({ ai_radio: anchoredWithoutDe }).results.ai_radio;
      assert.equal(auditRes.heal_mode, 'cross_locale');
      assert.equal(auditRes.status, 'healed');
      assert.equal(auditRes.verified_unique, true);
    } finally {
      w.close();
    }
  });

  it('env_guard.mjs scopes NO_TASKBAR_SIGNAL to medium on Windows and info on macOS/Linux', () => {
    const base = {
      url: 'https://github.com/octocat/repo',
      engine: 'firefox',
      webdriver: false,
      cdpConsoleLeak: false,
      automationGlobals: [],
      visibilityState: 'visible',
      hasFocus: true,
      outerWidth: 1440,
      outerHeight: 900,
      innerWidth: 1440,
      innerHeight: 820,
      noTaskbar: true,
      languages: ['en-US'],
      timezone: 'America/Los_Angeles',
      hardwareConcurrency: 10,
    };

    const macRep = evaluateEnvSignals({ ...base, platform: 'MacIntel' }, { env: {} });
    assert.equal(macRep.status, 'clean');
    assert.equal(macRep.findings[0].code, 'NO_TASKBAR_SIGNAL');
    assert.equal(macRep.findings[0].severity, 'info');

    const winRep = evaluateEnvSignals({ ...base, platform: 'Win32' }, { env: {} });
    assert.equal(winRep.status, 'warn');
    assert.equal(winRep.findings[0].code, 'NO_TASKBAR_SIGNAL');
    assert.equal(winRep.findings[0].severity, 'medium');
  });

  it('validator.mjs enforces dangling slots, wait_ready.locator, missing runner/entry, and SINGLE_LANG_CSS_WARNING', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wgps-val-spec-'));
    try {
      const siteDir = path.join(tmpDir, 'google.com', 'demo');
      fs.mkdirSync(path.join(siteDir, 'pages', 'canonical'), { recursive: true });
      fs.mkdirSync(path.join(siteDir, 'capabilities', 'run_demo'), { recursive: true });

      fs.writeFileSync(
        path.join(siteDir, 'site.json'),
        JSON.stringify({
          v: 1,
          id: 'google.com/demo',
          root_domain: 'google.com',
          subapp: 'demo',
          title: 'Demo',
          description: 'Demo multi-locale site.',
          domains: ['demo.google.com'],
          supported_locales: ['en', 'zh', 'ja'],
          multi_locale: true,
          pages: [{ id: 'home', kind: 'canonical', path: 'pages/canonical/home.json' }],
          capabilities: [{ id: 'run_demo', path: 'capabilities/run_demo/capability.json' }],
          updated_at: '2026-12-14T00:00:00Z',
        })
      );
      fs.writeFileSync(
        path.join(siteDir, 'pages', 'canonical', 'home.json'),
        JSON.stringify({
          v: 1,
          id: 'home',
          kind: 'canonical',
          title: 'Home',
          description: 'Home page.',
          status: 'draft',
          url_patterns: ['https://demo.google.com/'],
          wait_ready: { locator: 'nonexistent_anchor', timeout_ms: 5000 },
          locators: {
            add_btn: {
              description: 'Single-language CSS anti-pattern.',
              primary: { type: 'css', selector: "button[aria-label='Add media menu']" },
            },
          },
          updated_at: '2026-12-14T00:00:00Z',
        })
      );
      fs.writeFileSync(
        path.join(siteDir, 'capabilities', 'run_demo', 'capability.json'),
        JSON.stringify({
          v: 1,
          id: 'run_demo',
          title: 'Run Demo',
          description: 'Demo capability with dangling slot and missing runner.',
          status: 'draft',
          guide: 'GUIDE.md',
          pages: ['home'],
          annotations: { readOnlyHint: false, untrustedContentHint: false, consequentialHint: true, debugging: false },
          inputSchema: { type: 'object', properties: {}, additionalProperties: false },
          strategies: [
            { type: 'dom_extract', description: 'Bad runner.', runner: 'missing.js', entry: 'runNow' },
            { type: 'slot_workflow', description: 'Dangling slot.', slots: { required: ['ghost_slot'] } },
          ],
          modes: ['draft'],
          retry_policy: 'check_first',
          verify: { description: 'Done.', strategy: 'dom_state' },
          updated_at: '2026-12-14T00:00:00Z',
        })
      );

      const res = validateSites({ sitesDir: tmpDir });
      assert.equal(res.ok, false);
      assert.ok(res.errors.some((e) => e.path === '$.wait_ready.locator'), 'must block dangling wait_ready.locator');
      assert.ok(res.errors.some((e) => /Dangling slot "ghost_slot"/.test(e.message)), 'must block dangling slot');
      assert.ok(res.errors.some((e) => /Declared runner file "missing.js"/.test(e.message)), 'must block missing runner');
      assert.ok(res.warnings.some((w) => w.code === 'SINGLE_LANG_CSS_WARNING'), 'must warn on single-lang CSS on global site');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('production sites/ satisfies SPEC v1.1 invariants: 100% wait_ready, honest draft/no fake fingerprints, GPS neutrality, 0 warnings, all 4 primitives', () => {
    const val = validateSites({ sitesDir: path.resolve('sites') });
    assert.equal(val.ok, true);
    assert.equal(val.warnings.length, 0, `Expected 0 warnings, got: ${JSON.stringify(val.warnings)}`);

    const primTypes = new Set();
    let pageCount = 0;
    let capCount = 0;
    const terminalSlots = new Set([
      'save_draft_btn', 'save_draft_role_btn', 'submit_publish_btn', 'next_step_btn', 'publish_btn',
      'publish_ebook_btn', 'post_btn', 'send_btn', 'close_composer_btn',
      'confirm_save_draft_btn', 'close_dialog_btn', 'generate_btn', 'confirm_sign_btn', 'submit_topic_btn',
      'inline_reply_submit_btn', 'modal_reply_submit_btn', 'comment_reply_submit_btn', 'reply_submit_btn',
      'message_reply_submit_btn', 'repost_confirm_item', 'like_btn', 'bookmark_btn',
    ]);
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (p.includes(`${path.sep}pages${path.sep}`) && p.endsWith('.json')) {
          pageCount++;
          const pg = JSON.parse(fs.readFileSync(p, 'utf8'));
          assert.ok(pg.wait_ready && pg.wait_ready.locator, `${p} must define wait_ready`);
          const allLocs = [
            ...Object.values(pg.locators || {}),
            ...Object.values(pg.modes || {}).flatMap((m) => Object.values(m.locators || {})),
            ...Object.values(pg.overlays || {}).flatMap((o) => Object.values(o.locators || {})),
          ];
          for (const l of allLocs) {
            if (l?.primary?.type) primTypes.add(l.primary.type);
            if (l?.status === 'draft') {
              assert.equal(l.fingerprint, undefined, `${p} draft locator must not contain reverse-engineered fingerprint`);
            }
          }
        } else if (p.endsWith('capability.json')) {
          capCount++;
          const cap = JSON.parse(fs.readFileSync(p, 'utf8'));
          assert.equal(cap.default_mode, undefined, `${p} must not prescribe default_mode`);
          for (const st of cap.strategies || []) {
            for (const req of st.slots?.required || []) {
              assert.equal(terminalSlots.has(req), false, `${p} must place terminal button "${req}" in slots.optional`);
            }
          }
        }
      }
    };
    walk(path.resolve('sites'));
    assert.equal(pageCount, 67);
    assert.equal(capCount, 45);
    for (const expected of ['css', 'role_name', 'anchored', 'text_bounds']) {
      assert.ok(primTypes.has(expected), `Expected primitive "${expected}" to be used in production sites/`);
    }
  });

  it('zero-prior dom_radar.snapshot() blocks <script>/<style> text leaks and giant clickable container promotion', () => {
    const w = new Window({ url: 'https://spa.example.com/workbench', width: 1280, height: 800 });
    w.document.body.innerHTML = `
      <div id="app" style="cursor:pointer" tabindex="0">
        <script>var ob = new MutationObserver(function(){ window.__secret = 1; });</script>
        <style>.hidden-rule { color: red; }</style>
        <nav><a href="/home">Home</a><a href="/drafts">Drafts</a></nav>
        <div class="sidebar" onclick="noop()">
          <button>New Post</button>
          <button>Settings</button>
          <p>Lots of sidebar navigation guide text that must never be swallowed into one giant fake button.</p>
        </div>
        <button id="real-btn"><script>var leak = "DO_NOT_LEAK";</script><style>.x{}</style>Save Draft</button>
      </div>
    `;
    w.eval(RADAR_SRC);
    const snap = w.__gps.snapshot({ maxTokens: 1200, interactiveOnly: true });
    w.close();

    assert.equal(/MutationObserver|DO_NOT_LEAK|hidden-rule/.test(snap.text), false, 'must never leak script/style source');
    assert.equal(
      snap.nodes.some((n) => n.role === 'button' && /Lots of sidebar navigation/.test(n.name)),
      false,
      'must not promote multi-control wrapper div into a giant fake button'
    );
    assert.ok(
      snap.nodes.some((n) => n.role === 'button' && n.name === 'Save Draft'),
      'must preserve real button clean accessible name'
    );
  });

  it('CLI match defaults to compact, supports --full & --include-fingerprints, and stats accounts for prior_tokens', async () => {
    const { recordRun, readLedger, summarizeStats, formatReceipt } = await import('../core/stats.mjs');

    const fullNoFpMatch = runCli(['match', 'https://github.com/nodejs/node', '--full']);
    assert.equal(fullNoFpMatch.exitCode, 0);
    assert.equal(fullNoFpMatch.envelope.data.page.locators.star_counter.fingerprint, undefined, 'CLI match --full must omit raw fingerprint');
    assert.equal(fullNoFpMatch.envelope.data.page.locators.star_counter.has_fingerprint, true);

    const defMatch = runCli(['match', 'https://github.com/nodejs/node']);
    assert.equal(defMatch.exitCode, 0);
    assert.equal(defMatch.envelope.data.page.locators, undefined, 'default CLI match must return compact payload without full locators');
    assert.deepEqual(defMatch.envelope.data.page.locator_names, ['star_counter', 'fork_counter', 'readme_article']);
    assert.ok(defMatch.output.length < fullNoFpMatch.output.length, 'default compact match must be smaller than --full match');

    const compactMatch = runCli(['match', 'https://github.com/nodejs/node', '--compact']);
    assert.equal(compactMatch.exitCode, 0);
    assert.ok(compactMatch.output.length < fullNoFpMatch.output.length, '--compact must be smaller than --full match');
    assert.deepEqual(compactMatch.envelope.data.page.locator_names, ['star_counter', 'fork_counter', 'readme_article']);

    const fpMatch = runCli(['match', 'https://github.com/nodejs/node', '--include-fingerprints']);
    assert.equal(fpMatch.exitCode, 0);
    assert.ok(fpMatch.envelope.data.page.locators.star_counter.fingerprint, '--include-fingerprints must restore raw fingerprint');

    const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'wgps-prior-stats-'));
    try {
      recordRun(
        {
          site: 'github.com',
          capability: 'read_repo_meta',
          baseline_tokens: 10000,
          prior_tokens: 250,
          actual_tokens: 50,
        },
        { workspaceDir: tmpWs }
      );
      const summary = summarizeStats(readLedger({ workspaceDir: tmpWs }));
      assert.equal(summary.prior_tokens, 250);
      assert.equal(summary.saved_tokens, 9700, 'net saved_tokens must deduct both prior_tokens and actual_tokens');
      const receipt = formatReceipt(summary);
      assert.match(receipt, /Prior Overhead\s*:\s*250/);
    } finally {
      fs.rmSync(tmpWs, { recursive: true, force: true });
    }
  });
});
