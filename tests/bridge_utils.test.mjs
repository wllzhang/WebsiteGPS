import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMotionDriver } from '../core/human_motion.mjs';
import {
  EXIT_AUTH_REQUIRED,
  EXIT_OK,
  SELF_GPS_HOME,
  collectPageLocators,
  createCdpMotionAdapter,
  createEgoMotionAdapter,
  evalTopLevelScript,
  extractRejectedSelectors,
  injectDomRadar,
  injectScriptSource,
  isAuthRedirectUrl,
  isValidWebsiteGpsDir,
  listSites,
  loadSite,
  loadSiteGuide,
  loadWebsiteGpsCore,
  redactDeep,
  redactSensitiveText,
  resolveSiteAssetPath,
  resolveWebsiteGpsHome,
  runPageEnvCheck,
  sanitizeUrlForLog,
} from '../core/bridge_utils.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

test('core/bridge_utils.mjs shared read-only bridge helpers', async (t) => {
  await t.test('resolves home, validates directories, and blocks traversal/absolute paths', () => {
    assert.equal(SELF_GPS_HOME, REPO_ROOT);
    assert.equal(isValidWebsiteGpsDir(REPO_ROOT), true);
    assert.equal(isValidWebsiteGpsDir(os.tmpdir()), false);
    assert.equal(resolveWebsiteGpsHome({ home: REPO_ROOT }), REPO_ROOT);
    assert.equal(resolveWebsiteGpsHome({ env: { WEBSITEGPS_HOME: REPO_ROOT }, allowSelfFallback: false }), REPO_ROOT);
    assert.throws(
      () => resolveWebsiteGpsHome({ homeDir: path.join(os.tmpdir(), 'wgps-missing-xyz'), env: {}, allowSelfFallback: false }),
      /Unable to locate WebsiteGPS skill directory/,
    );
    assert.equal(resolveSiteAssetPath(REPO_ROOT, 'core/dom_radar.js'), path.join(REPO_ROOT, 'core', 'dom_radar.js'));
    assert.throws(() => resolveSiteAssetPath(REPO_ROOT, '../package.json'), /traversal blocked/);
    assert.throws(() => resolveSiteAssetPath(REPO_ROOT, '/etc/passwd'), /absolute path blocked/);
    assert.throws(() => resolveSiteAssetPath(REPO_ROOT, 'core/dom_radar.js\0.txt'), /Illegal WebsiteGPS/);
  });

  await t.test('lists 9 flat sites and loads selectors.json, GUIDE.md, core modules, and rejected guardrails', async () => {
    const core = await loadWebsiteGpsCore(REPO_ROOT);
    assert.equal(core.home, REPO_ROOT);
    assert.equal(typeof core.envGuard.evaluateEnvSignals, 'function');
    assert.equal(typeof core.humanMotion.createMotionDriver, 'function');
    assert.ok(core.domRadarSource.includes('__gps'));
    assert.ok(core.envProbeSource.length > 100);

    const sites = listSites(REPO_ROOT);
    assert.equal(sites.length, 9);
    assert.ok(sites.includes('douyin.com/creator'));
    assert.ok(sites.includes('xiaohongshu.com/creator'));

    const xhsGuide = await loadSiteGuide(REPO_ROOT, 'xiaohongshu.com/creator');
    assert.ok(xhsGuide.includes('HTTP 406'));

    const chSite = await loadSite(REPO_ROOT, 'weixin.qq.com/channels');
    assert.equal(chSite.id, 'weixin.qq.com/channels');
    assert.equal(chSite.pages.post_create.root_hint, 'shadow:wujie-app');
    assert.equal(chSite.pages.post_create.locators.short_title_input.root_hint, 'shadow:wujie-app');
    assert.deepEqual(chSite.pages.post_create.urls, chSite.pages.post_create.url_patterns);
    assert.ok(chSite.locators.publish_btn);
    assert.ok(chSite.domHints && chSite.domHints.overlay_containers.includes('weui-desktop-dialog'));

    const flattened = collectPageLocators({
      root_hint: 'shadow:wujie-app',
      locators: { btn: { primary: { type: 'css', selector: 'button' }, rejected: ['.bad'] } },
    });
    assert.equal(flattened.btn.root_hint, 'shadow:wujie-app');
    assert.deepEqual(extractRejectedSelectors(flattened.btn), ['.bad']);

    const fanqieSite = await loadSite(REPO_ROOT, 'fanqienovel.com/writer');
    const rejMap = extractRejectedSelectors(fanqieSite);
    assert.ok(Array.isArray(rejMap.apply_contract_btn) && rejMap.apply_contract_btn.length > 0);
  });

  await t.test('isAuthRedirectUrl handles flat auth { hosts, paths } and legacy auth_redirect_* rules + redaction', async () => {
    const flatRules = {
      domains: ['app.example.com'],
      auth: { hosts: ['sso.example.com', '*.auth.example.com'], paths: ['/login.html', '/login', '/auth'] },
    };
    assert.equal(isAuthRedirectUrl('https://SSO.EXAMPLE.COM/oauth2?token=abc', flatRules).authRequired, true);
    assert.equal(isAuthRedirectUrl('https://cn.auth.example.com/qr', flatRules).exitCode, EXIT_AUTH_REQUIRED);
    assert.equal(isAuthRedirectUrl('https://evilauth.example.com/login', flatRules).authRequired, false);
    assert.equal(isAuthRedirectUrl('https://app.example.com/zh-CN/login/qr/', flatRules).matchedPath, '/login');
    assert.equal(isAuthRedirectUrl('https://app.example.com/author/profile', flatRules).authRequired, false);

    // Legacy auth_redirect_hosts / auth_redirect_paths format still supported
    const legacyRules = { auth_redirect_hosts: ['passport.example.org'], auth_redirect_paths: ['/signin'] };
    assert.equal(isAuthRedirectUrl('https://portal.example.org/signin/sms', legacyRules).matchedPath, '/signin');

    // Same-host overlap
    const overlap = { domains: ['social.example.com'], auth: { hosts: ['social.example.com'], paths: ['/login'] } };
    assert.equal(isAuthRedirectUrl('https://social.example.com/home', overlap).authRequired, false);
    assert.equal(isAuthRedirectUrl('https://social.example.com/oauth/authorize', overlap).authRequired, true);

    // Works directly on loadSite() output
    const xhs = await loadSite(REPO_ROOT, 'xiaohongshu.com/creator');
    const hit = isAuthRedirectUrl('https://creator.xiaohongshu.com/creator/login?token=secret123', xhs);
    assert.equal(hit.authRequired, true);
    assert.equal(hit.exitCode, EXIT_AUTH_REQUIRED);
    assert.equal(hit.matchedPath, '/creator/login');
    assert.equal(isAuthRedirectUrl('https://creator.xiaohongshu.com/statistics/data-analysis', xhs).exitCode, EXIT_OK);

    // Redaction
    assert.equal(sanitizeUrlForLog('https://mp.weixin.qq.com/cgi-bin/home?token=998877').includes('998877'), false);
    assert.equal(redactSensitiveText('Authorization: Bearer top_secret_jwt_abc').includes('top_secret_jwt_abc'), false);
    const deep = redactDeep({ nested: { token: 'abc', note: 'hello?otp=123456' }, ok: true });
    assert.equal(deep.nested.token, '[REDACTED]');
    assert.equal(deep.nested.note.includes('123456'), false);
    assert.equal(deep.ok, true);
  });

  await t.test('supports idempotent top-level CDP injection, injectScriptSource, env check, and motion adapter', async () => {
    const cdpCalls = [];
    const pageState = { hasGps: false, customRunner: false };
    const mockPage = {
      async cdp(method, params) {
        cdpCalls.push({ method, params });
        if (method === 'Runtime.evaluate') {
          if (params.expression.includes('__gps')) pageState.hasGps = true;
          if (params.expression.includes('__myLocalRunner')) pageState.customRunner = true;
          if (params.returnByValue) {
            return { result: { value: { webdriver: false, cdpConsoleLeak: false, visibilityState: 'visible', hasFocus: true } } };
          }
          return { result: { type: 'undefined' } };
        }
        return {};
      },
      async evaluate(fn) {
        if (fn.toString().includes('window.__gps.audit')) return pageState.hasGps;
        return null;
      },
    };

    const topEval = await evalTopLevelScript(mockPage, '1+1', { returnByValue: true });
    assert.equal(topEval.webdriver, false);

    assert.deepEqual(await injectDomRadar(mockPage, REPO_ROOT), { injected: true, reused: false });
    assert.deepEqual(await injectDomRadar(mockPage, REPO_ROOT), { injected: false, reused: true });

    await injectScriptSource(mockPage, 'window.__myLocalRunner = true;');
    assert.equal(pageState.customRunner, true);

    const envRes = await runPageEnvCheck(mockPage, REPO_ROOT, { region: 'cn', site: 'xiaohongshu.com/creator' });
    assert.ok(envRes.report);
    assert.ok(['pass', 'warn', 'critical'].includes(envRes.fingerprintAudit.status));

    assert.equal(createEgoMotionAdapter, createCdpMotionAdapter);
    const sleeps = [];
    const sleepFn = async (ms) => sleeps.push(ms);
    const adapter = createCdpMotionAdapter(mockPage, { sleepFn });
    const driver = createMotionDriver(adapter, { preset: 'fast', seed: 42 });

    await driver.typeText('Hi!\n');
    assert.ok(cdpCalls.some((c) => c.method === 'Input.dispatchKeyEvent' && c.params.key === 'H' && c.params.modifiers === 8));
    assert.ok(cdpCalls.some((c) => c.method === 'Input.dispatchKeyEvent' && c.params.key === 'Enter' && c.params.windowsVirtualKeyCode === 13));

    cdpCalls.length = 0;
    const cnPlan = await driver.typeText('今天天气真不错，测试发稿！');
    assert.equal(cnPlan.mode, 'ime_chunks');
    assert.equal(cdpCalls.filter((c) => c.method === 'Input.insertText').map((c) => c.params.text).join(''), '今天天气真不错，测试发稿！');

    cdpCalls.length = 0;
    const nlAdapter = createCdpMotionAdapter(mockPage, { sleepFn, newlineAsEnter: true });
    await nlAdapter.insertText('第一段\n第二段');
    assert.deepEqual(
      cdpCalls.map((c) => (c.method === 'Input.insertText' ? `insert:${c.params.text}` : `${c.params.type}:${c.params.key}`)),
      ['insert:第一段', 'keyDown:Enter', 'keyUp:Enter', 'insert:第二段'],
    );
  });
});
