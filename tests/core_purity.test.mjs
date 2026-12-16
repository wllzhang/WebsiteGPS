import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { evaluateEnvSignals } from '../core/env_guard.mjs';
import { getRadarSource } from '../core/radar_loader.mjs';
import { injectDomRadar, loadSiteBundle, runPageEnvCheck } from '../core/bridge_utils.mjs';
import { runCli } from '../core/cli.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const CORE_DIR = path.join(REPO_ROOT, 'core');
const SITES_DIR = path.join(REPO_ROOT, 'sites');
const RADAR_SRC = fs.readFileSync(path.join(CORE_DIR, 'dom_radar.js'), 'utf8');

const FORBIDDEN_SITE_DOMAINS = [
  'douyin.com',
  'fanqienovel.com',
  'xiaohongshu.com',
  'bilibili.com',
  'weixin.qq.com',
  'zhihu.com',
  'ximalaya.com',
  'xueqiu.com',
  'letsign.com',
  'amazon.com',
  'github.com',
  'google.com',
  'labs.google',
  'reddit.com',
  'x.com',
  'youtube.com',
  'qq.com',
  'linux.do',
  'v2ex.com',
  'weibo.com',
  'taobao.com',
  'jd.com',
  'baidu.com',
  'feishu.cn',
];

const FORBIDDEN_UI_CLASSES = [
  'byte-',
  'arco-',
  'ant-',
  'el-dialog',
  'el-overlay',
  'el-button',
  'el-message',
  'el-drawer',
  'el-popover',
  'mui-',
  'cdk-overlay',
  'mat-mdc-',
  'weui-',
  'js_tips',
  'semi-',
  't-dialog',
  'radix-',
  'headlessui',
];

const REGEX_PRECEDING_KEYWORDS = new Set([
  'return', 'case', 'throw', 'in', 'instanceof', 'typeof', 'void',
  'delete', 'new', 'yield', 'await', 'else', 'do', 'default',
]);

/**
 * Strip single-line (//) and block (/* ... * /) comments from JS/MJS source
 * while preserving strings, template literals, regex literals, and exact line numbers.
 */
function stripJsCommentsPreserveLines(source) {
  const src = String(source || '');
  const len = src.length;
  const out = [];
  let i = 0;
  let lastTokenKind = 'punct';
  let lastSig = '';
  let lastWord = '';
  const braceStack = [];

  const emit = (ch) => out.push(ch);

  const readTemplateChunk = () => {
    while (i < len) {
      const ch = src[i];
      if (ch === '\\') {
        emit(ch);
        if (i + 1 < len) emit(src[i + 1]);
        i += 2;
        continue;
      }
      if (ch === '`') {
        emit('`');
        i++;
        lastTokenKind = 'close';
        lastSig = '`';
        lastWord = '';
        return;
      }
      if (ch === '$' && src[i + 1] === '{') {
        emit('$');
        emit('{');
        i += 2;
        braceStack.push('template');
        lastTokenKind = 'punct';
        lastSig = '{';
        lastWord = '';
        return;
      }
      emit(ch);
      i++;
    }
  };

  while (i < len) {
    const ch = src[i];
    const next = src[i + 1];

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && src[i] !== '\n' && src[i] !== '\r') {
        emit(' ');
        i++;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(src[i] === '*' && src[i + 1] === '/')) {
        emit(src[i] === '\n' ? '\n' : ' ');
        i++;
      }
      if (i < len) {
        emit(' ');
        emit(' ');
        i += 2;
      }
      continue;
    }

    if (ch === "'" || ch === '"') {
      const quote = ch;
      emit(ch);
      i++;
      while (i < len) {
        const c = src[i];
        emit(c);
        i++;
        if (c === '\\' && i < len) {
          emit(src[i]);
          i++;
        } else if (c === quote) {
          break;
        }
      }
      lastTokenKind = 'close';
      lastSig = quote;
      lastWord = '';
      continue;
    }

    if (ch === '`') {
      emit('`');
      i++;
      readTemplateChunk();
      continue;
    }

    if (ch === '/' && (lastTokenKind === 'punct' || lastTokenKind === 'keyword_regex')) {
      emit('/');
      i++;
      let inCharClass = false;
      while (i < len) {
        const c = src[i];
        emit(c);
        i++;
        if (c === '\\' && i < len) {
          emit(src[i]);
          i++;
        } else if (c === '[') {
          inCharClass = true;
        } else if (c === ']') {
          inCharClass = false;
        } else if (c === '/' && !inCharClass) {
          break;
        }
      }
      while (i < len && /[a-z]/i.test(src[i])) {
        emit(src[i]);
        i++;
      }
      lastTokenKind = 'close';
      lastSig = '/';
      lastWord = '';
      continue;
    }

    if (ch === '{') {
      braceStack.push('code');
      emit(ch);
      i++;
      lastTokenKind = 'punct';
      lastSig = '{';
      lastWord = '';
      continue;
    }

    if (ch === '}') {
      const kind = braceStack.length ? braceStack.pop() : 'code';
      emit(ch);
      i++;
      if (kind === 'template') {
        readTemplateChunk();
        continue;
      }
      lastTokenKind = 'punct';
      lastSig = '}';
      lastWord = '';
      continue;
    }

    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      while (i < len && /[A-Za-z0-9_$]/.test(src[i])) i++;
      const word = src.slice(start, i);
      out.push(word);
      const isProp = lastSig === '.';
      lastTokenKind = !isProp && REGEX_PRECEDING_KEYWORDS.has(word) ? 'keyword_regex' : 'ident';
      lastSig = word[word.length - 1];
      lastWord = isProp ? '' : word;
      continue;
    }

    if (/[0-9]/.test(ch)) {
      const start = i;
      while (i < len && /[0-9A-Za-z_.]/.test(src[i])) i++;
      const num = src.slice(start, i);
      out.push(num);
      lastTokenKind = 'number';
      lastSig = num[num.length - 1];
      lastWord = '';
      continue;
    }

    emit(ch);
    i++;
    if (!/\s/.test(ch)) {
      lastTokenKind = ch === ')' || ch === ']' ? 'close' : 'punct';
      lastSig = ch;
      lastWord = '';
    }
  }

  return out.join('');
}

function escapeRe(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

describe('Core Purity Permanent Gate (Pure W3C core/ + Data-Driven dom_hints / locale_region / multi_locale)', () => {
  it('enforces zero hardcoded website domains in core/ (strict zero exceptions)', () => {
    const coreFiles = fs
      .readdirSync(CORE_DIR, { withFileTypes: true })
      .filter((e) => e.isFile() && /\.(?:m?js)$/.test(e.name))
      .map((e) => e.name)
      .sort();

    assert.ok(coreFiles.length > 0, 'core/ must contain source files');

    const domainPatterns = FORBIDDEN_SITE_DOMAINS.map((domain) => ({
      domain,
      re: new RegExp(`(?<![a-z0-9.-])${escapeRe(domain)}(?![a-z0-9-])`, 'i'),
    }));

    const violations = [];
    for (const file of coreFiles) {
      const fullPath = path.join(CORE_DIR, file);
      const stripped = stripJsCommentsPreserveLines(fs.readFileSync(fullPath, 'utf8'));
      const lines = stripped.split(/\r?\n/);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.trim()) continue;
        for (const { domain, re } of domainPatterns) {
          if (!re.test(line)) continue;
          violations.push(`core/${file}:${i + 1} matched site domain "${domain}" -> ${line.trim()}`);
        }
      }
    }

    assert.deepEqual(
      violations,
      [],
      `Core purity violation: hardcoded site domain(s) found in core/.\n` +
        `Move site-specific metadata into sites/<domain>/site.json (dom_hints / locale_region / multi_locale) — NEVER hardcode site domains in core/.\n` +
        violations.join('\n')
    );
  });

  it('enforces zero heuristic self-healing weights or WebMCP bloat in core/', () => {
    const coreFiles = fs
      .readdirSync(CORE_DIR, { withFileTypes: true })
      .filter((e) => e.isFile() && /\.(?:m?js)$/.test(e.name))
      .map((e) => e.name)
      .sort();

    const forbiddenSymbols = [
      'scoreCandidate',
      'ancestorLCSSimilarity',
      'synthesizeVerifiedLocator',
      'selfHeal',
      'probeWebMCP',
      'executeWebMCP',
    ];

    const violations = [];
    for (const file of coreFiles) {
      const fullPath = path.join(CORE_DIR, file);
      const stripped = stripJsCommentsPreserveLines(fs.readFileSync(fullPath, 'utf8'));
      const lines = stripped.split(/\r?\n/);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.trim()) continue;
        for (const sym of forbiddenSymbols) {
          if (new RegExp(`\\b${sym}\\b`).test(line)) {
            violations.push(`core/${file}:${i + 1} contains forbidden heuristic/WebMCP symbol "${sym}" -> ${line.trim()}`);
          }
        }
      }
    }

    assert.deepEqual(
      violations,
      [],
      `Core purity violation: forbidden heuristic self-healing or WebMCP symbol found in core/.\n` +
        violations.join('\n')
    );
  });

  it('enforces zero vendor UI component library class names in core/', () => {
    const coreFiles = fs
      .readdirSync(CORE_DIR, { withFileTypes: true })
      .filter((e) => e.isFile() && /\.(?:m?js)$/.test(e.name))
      .map((e) => e.name)
      .sort();

    const uiPatterns = FORBIDDEN_UI_CLASSES.map((token) => ({
      token,
      re: new RegExp(`(?<![a-z0-9_])${escapeRe(token)}`, 'i'),
    }));

    const violations = [];
    for (const file of coreFiles) {
      const fullPath = path.join(CORE_DIR, file);
      const stripped = stripJsCommentsPreserveLines(fs.readFileSync(fullPath, 'utf8'));
      const lines = stripped.split(/\r?\n/);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.trim()) continue;
        for (const { token, re } of uiPatterns) {
          if (!re.test(line)) continue;
          violations.push(`core/${file}:${i + 1} matched vendor UI token "${token}" -> ${line.trim()}`);
        }
      }
    }

    assert.deepEqual(
      violations,
      [],
      `Core purity violation: vendor UI library class name(s) found in core/.\n` +
        `Configure UI framework quirks in sites/<domain>/site.json under dom_hints — NEVER hardcode vendor UI classes in core/.\n` +
        violations.join('\n')
    );
  });

  it('dom_radar.js works zero-config on standard W3C sites and dynamically applies/resets configure(domHints) on dispose()', async () => {
    const w = new Window({ url: 'https://standard-w3c.example/app', width: 1280, height: 800 });
    try {
      w.document.documentElement.lang = 'en';
      w.document.body.innerHTML = `
        <main>
          <dialog id="native-dlg" open><button id="dlg-ok" type="button">OK</button></dialog>
          <div role="alert" id="w3c-alert">Saved successfully</div>
          <div class="snackbar" id="semantic-toast">Draft synced</div>
          <div class="weui-desktop-tips" id="vendor-tip">Vendor tip message</div>
          <button id="w3c-disabled" aria-disabled="true">ARIA Disabled</button>
          <button id="sem-disabled" class="is-disabled">Semantic Disabled</button>
          <button id="vendor-disabled" class="byte-btn-disabled">Vendor Disabled</button>
          <div class="byte-modal-wrapper" aria-hidden="true">
            <button id="vendor-aria-btn" type="button">Continue Vendor</button>
          </div>
        </main>
      `;
      w.eval(RADAR_SRC);

      // 1. Zero-config pure W3C mode: standard ARIA/HTML & pure semantic classes work out of the box
      const fbW3c = w.__gps.probeFloatingFeedback();
      assert.ok(fbW3c.items.some((i) => i.text.includes('Saved successfully')));
      assert.ok(fbW3c.items.some((i) => i.text.includes('Draft synced')));
      assert.equal(fbW3c.items.some((i) => i.text.includes('Vendor tip message')), false, 'unconfigured vendor tip must not match in pure W3C mode');

      // Pure W3C respects aria-hidden="true" strictly without exemption
      const ariaHiddenBefore = w.__gps.resolveLocator({
        primary: { type: 'role_name', role: 'button', name: { en: ['Continue Vendor'] } },
      });
      assert.equal(ariaHiddenBefore.found, false, 'pure W3C mode must hide aria-hidden="true" ancestor');

      // Pure W3C waitEnabled recognizes aria-disabled="true" & is-disabled, ignores unconfigured vendor disabled class
      const ariaDisWait = await w.__gps.waitEnabled('#w3c-disabled', { timeoutMs: 30, intervalMs: 10 });
      assert.equal(ariaDisWait.ok, false);
      const semDisWait = await w.__gps.waitEnabled('#sem-disabled', { timeoutMs: 30, intervalMs: 10 });
      assert.equal(semDisWait.ok, false);
      const vendorDisBefore = await w.__gps.waitEnabled('#vendor-disabled', { timeoutMs: 30, intervalMs: 10 });
      assert.equal(vendorDisBefore.ok, true, 'unconfigured vendor disabled class is not treated as disabled in pure W3C mode');

      // Pure W3C isHashClass does not hardcode vendor mui- prefix
      assert.equal(w.__gps.isHashClass('mui-abcde'), false);

      // 2. Configure site dom_hints (idempotent) -> vendor behaviors activate cleanly
      const hints = {
        overlay_containers: ['byte-modal', 'cdk-overlay'],
        aria_hidden_visible_wrappers: ['byte-modal-wrapper'],
        disabled_classes: ['byte-btn-disabled'],
        feedback_classes: ['weui-desktop-tips'],
        hash_class_prefixes: ['mui-'],
      };
      const cfg1 = w.__gps.configure(hints);
      const cfg2 = w.__gps.configure(hints);
      assert.equal(cfg1.ok, true);
      assert.deepEqual(cfg1.dom_hints, cfg2.dom_hints, 'configure() must be idempotent');

      const fbConfigured = w.__gps.probeFloatingFeedback();
      assert.ok(fbConfigured.items.some((i) => i.text.includes('Vendor tip message')));

      const ariaHiddenAfter = w.__gps.resolveLocator({
        primary: { type: 'role_name', role: 'button', name: { en: ['Continue Vendor'] } },
      });
      assert.equal(ariaHiddenAfter.found, true, 'configured aria_hidden_visible_wrappers must allow visible wrapper');

      const vendorDisAfter = await w.__gps.waitEnabled('#vendor-disabled', { timeoutMs: 30, intervalMs: 10 });
      assert.equal(vendorDisAfter.ok, false, 'configured disabled_classes must block waitEnabled');

      assert.equal(w.__gps.isHashClass('mui-abcde'), true, 'configured hash_class_prefixes must classify prefix hashes');
      assert.equal(w.__gps.isHashId('mui-dialog-12'), true, 'configured hash_class_prefixes must classify generated IDs');

      // 3. dispose() clears domHints back to pure W3C defaults
      const apiRef = w.__gps;
      assert.equal(apiRef.dispose(), true);
      assert.equal(w.__gps, undefined);
      assert.equal(apiRef.isHashClass('mui-abcde'), false, 'dispose() must reset dom_hints to pure W3C defaults');
      assert.equal(
        apiRef.probeFloatingFeedback().items.some((i) => i.text.includes('Vendor tip message')),
        false,
        'dispose() must clear configured feedback_classes'
      );
    } finally {
      w.close();
    }
  });

  it('radar_loader, bridge_utils, CLI, and env_guard propagate site dom_hints and locale_region data-driven end-to-end', async () => {
    // 1. loadSiteBundle exposes domHints & localeRegion from site.json
    const fanqieBundle = await loadSiteBundle('fanqienovel.com/writer', 'publish_short_story', { home: REPO_ROOT });
    assert.equal(fanqieBundle.localeRegion, 'cn');
    assert.ok(fanqieBundle.domHints && fanqieBundle.domHints.aria_hidden_visible_wrappers.includes('byte-modal-wrapper'));

    const zhihuBundle = await loadSiteBundle('zhihu.com', 'read_question_or_article', { home: REPO_ROOT });
    assert.equal(zhihuBundle.localeRegion, 'cn');
    assert.equal(zhihuBundle.domHints, null, 'standard W3C site must not carry unnecessary dom_hints');

    const flowBundle = await loadSiteBundle('google.com/flow', 'inspect_project', { home: REPO_ROOT });
    assert.equal(flowBundle.localeRegion, 'global');
    assert.equal(flowBundle.multiLocale, true);

    // 2. getRadarSource({ minify: true, domHints }) auto-configures window.__gps on eval
    const srcWithHints = getRadarSource({ minify: true, domHints: fanqieBundle.domHints });
    const w = new Window({ url: 'https://fanqienovel.com/main/writer/publish-short/1', width: 1280, height: 800 });
    try {
      w.document.body.innerHTML = '<div class="byte-modal-wrapper" aria-hidden="true"><button type="button">继续发布</button></div>';
      w.eval(srcWithHints);
      const hit = w.__gps.resolveLocator({
        primary: { type: 'role_name', role: 'button', name: { zh: ['继续发布'] } },
      });
      assert.equal(hit.found, true);
    } finally {
      w.close();
    }

    // 3. injectDomRadar auto-configures dom_hints via page.url() scanning sites/**/site.json (no registry.json)
    const configuredPayloads = [];
    const mockPage = {
      _hasGps: false,
      async url() {
        return 'https://fanqienovel.com/main/writer/publish-short/1';
      },
      async evaluate(fn, arg) {
        const s = fn.toString();
        if (s.includes('window.__gps.audit')) return this._hasGps;
        if (s.includes('window.__gps.configure')) {
          configuredPayloads.push(arg);
          return { ok: true };
        }
        if (s.includes('new Function')) {
          this._hasGps = true;
          return true;
        }
        return null;
      },
    };
    const autoRes = await injectDomRadar(mockPage, REPO_ROOT);
    assert.deepEqual(autoRes, { injected: true, reused: false, configured: true });
    assert.equal(configuredPayloads.length, 1);
    assert.ok(configuredPayloads[0].aria_hidden_visible_wrappers.includes('byte-modal-wrapper'));

    // Site without dom_hints does NOT call configure()
    configuredPayloads.length = 0;
    mockPage.url = async () => 'https://www.zhihu.com/question/123';
    const stdRes = await injectDomRadar(mockPage, REPO_ROOT);
    assert.deepEqual(stdRes, { injected: false, reused: true });
    assert.equal(configuredPayloads.length, 0);

    // 4. CLI radar --site propagates dom_hints cleanly
    const cliRadarSite = runCli(['radar', '--print', '--minify', '--site', 'google.com/flow', '--sites-dir', SITES_DIR]);
    assert.equal(cliRadarSite.exitCode, 0);
    assert.ok(cliRadarSite.envelope.data.dom_hints.overlay_containers.includes('cdk-overlay'));
    assert.ok(cliRadarSite.envelope.data.script.includes('cdk-overlay'));

    // 5. env_guard resolves region strictly from metadata/site list (zero hardcoded domain guessing)
    const baseSignals = {
      url: 'https://creator.douyin.com/creator-micro/content/upload',
      engine: 'chromium',
      webdriver: false,
      cdpConsoleLeak: false,
      automationGlobals: [],
      hasChromeObject: true,
      pluginsLength: 4,
      visibilityState: 'visible',
      hasFocus: true,
      outerWidth: 1440,
      outerHeight: 900,
      innerWidth: 1400,
      innerHeight: 820,
      languages: ['en-US'],
      timezone: 'UTC',
      hardwareConcurrency: 8,
    };
    const noMetaRes = evaluateEnvSignals(baseSignals, { env: { HTTPS_PROXY: 'http://127.0.0.1:7890' } });
    assert.equal(noMetaRes.region, 'global', 'without metadata, env_guard must NOT guess region from hardcoded domain tables');
    assert.equal(noMetaRes.findings.some((f) => f.code === 'LOCALE_REGION_MISMATCH'), false);

    const douyinSite = JSON.parse(fs.readFileSync(path.join(SITES_DIR, 'douyin.com', 'creator', 'site.json'), 'utf8'));
    const withMetaRes = evaluateEnvSignals(baseSignals, { siteMeta: douyinSite, env: { HTTPS_PROXY: 'http://127.0.0.1:7890' } });
    assert.equal(withMetaRes.region, 'cn');
    assert.ok(withMetaRes.findings.some((f) => f.code === 'LOCALE_REGION_MISMATCH'));
    assert.ok(withMetaRes.findings.some((f) => f.code === 'CN_REGION_PROXY_ENV'));

    // runPageEnvCheck automatically loads site metadata from sites/**/site.json for site region resolution
    const envMockPage = {
      async cdp(method, params) {
        if (method === 'Runtime.evaluate' && params.returnByValue) {
          return { result: { value: baseSignals } };
        }
        return {};
      },
    };
    const pageEnvRes = await runPageEnvCheck(envMockPage, REPO_ROOT, {
      site: 'fanqienovel.com/writer',
      env: { HTTPS_PROXY: 'http://127.0.0.1:7890' },
    });
    assert.equal(pageEnvRes.report.region, 'cn');
  });
});
