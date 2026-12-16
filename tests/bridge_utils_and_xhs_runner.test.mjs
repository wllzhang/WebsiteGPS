import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { createMotionDriver } from '../core/human_motion.mjs';
import {
  EXIT_AUTH_REQUIRED,
  EXIT_EMPTY_RESULT,
  EXIT_OK,
  SELF_GPS_HOME,
  collectPageLocators,
  createCdpMotionAdapter,
  createEgoMotionAdapter,
  evalTopLevelScript,
  extractRejectedSelectors,
  injectCapabilityRunner,
  injectDomRadar,
  isAuthRedirectUrl,
  isValidWebsiteGpsDir,
  loadCapabilityGuide,
  loadSiteBundle,
  loadWebsiteGpsCore,
  matchUrlWithGps,
  recordGpsTelemetry,
  redactDeep,
  redactSensitiveText,
  resolveNodeBinary,
  resolveSiteAssetPath,
  resolveWebsiteGpsHome,
  runGpsCli,
  runPageEnvCheck,
  sanitizeUrlForLog,
} from '../core/bridge_utils.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const XHS_ANALYTICS_RUNNER_PATH = path.join(
  REPO_ROOT,
  'sites',
  'xiaohongshu.com',
  'creator',
  'capabilities',
  'read_creator_analytics',
  'runner.js',
);

function mountXhsRunnerInWindow(url, html, fetchImpl) {
  const win = new Window({ url });
  win.document.body.innerHTML = html;
  const runnerSrc = fs.readFileSync(XHS_ANALYTICS_RUNNER_PATH, 'utf8');
  const ctx = vm.createContext({
    window: win,
    globalThis: win,
    document: win.document,
    location: win.location,
    fetch: fetchImpl,
    Date,
    Set,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Promise,
    Math,
    JSON,
    RegExp,
  });
  vm.runInContext(runnerSrc, ctx, { filename: XHS_ANALYTICS_RUNNER_PATH });
  return {
    win,
    runner: win.__gpsRunners['xiaohongshu.com/creator/read_creator_analytics'],
  };
}

test('P0 · Xiaohongshu read_creator_analytics runner.js avoids HTTP 406 endpoints and extracts DOM cleanly', async (t) => {
  await t.test('returns AUTH_REQUIRED on /creator/login without issuing any fetch', async () => {
    const calledUrls = [];
    const { win, runner } = mountXhsRunnerInWindow(
      'https://creator.xiaohongshu.com/creator/login',
      '<div>登录</div>',
      async (u) => {
        calledUrls.push(u);
        throw new Error('Should not fetch on login page');
      },
    );
    try {
      const res = await runner.readCreatorAnalytics();
      assert.equal(res.ok, false);
      assert.equal(res.error.code, 'AUTH_REQUIRED');
      assert.equal(calledUrls.length, 0);
    } finally {
      await win.happyDOM.close();
    }
  });

  await t.test('fetches only verified HTTP-200 identity endpoints, skips 406 datacenter endpoints, and extracts KPI + note table + topics + events', async () => {
    const calledUrls = [];
    const mockFetch = async (url) => {
      calledUrls.push(String(url));
      if (url === '/api/galaxy/user/info') {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ success: true, data: { userName: '测试作者', redId: 'XHS001' } }),
        };
      }
      if (url === '/api/galaxy/creator/home/personal_info') {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ success: true, data: { fans_count: 128 } }),
        };
      }
      return {
        ok: false,
        status: 406,
        text: async () => JSON.stringify({ code: -1, success: false }),
      };
    };

    const html = `
      <div class="user-info">测试作者</div>
      <div class="home-card-wrapper">
        <div class="kpi-item"><div>曝光量</div><div>12,345</div><div>较前7日 +12%</div></div>
        <div class="kpi-item">观看数\n2,100\n较前7日 +5%</div>
      </div>
      <table class="d-new-table d-table-fixed">
        <thead>
          <tr><th>笔记标题</th><th>曝光</th><th>观看</th><th>封面点击率</th><th>点赞</th></tr>
        </thead>
        <tbody>
          <tr><td>实测文章 A</td><td>10,000</td><td>820</td><td>8.2%</td><td>64</td></tr>
          <tr><td>实测文章 B</td><td>2,345</td><td>190</td><td>6.5%</td><td>18</td></tr>
        </tbody>
      </table>
      <div class="classic-topics-container">
        <div class="topic-item">科学科普 · 10万人参与</div>
      </div>
      <div class="card-box">
        <span>创作者激励计划</span>
        <a href="/new/events/101">查看详情</a>
      </div>
    `;

    const { win, runner } = mountXhsRunnerInWindow(
      'https://creator.xiaohongshu.com/statistics/data-analysis',
      html,
      mockFetch,
    );
    try {
      const res = await runner.readCreatorAnalytics({ page_size: 10 });
      assert.equal(res.ok, true);
      assert.equal(res.strategy_used, 'dom_extract');
      assert.deepEqual(calledUrls.sort(), [
        '/api/galaxy/creator/home/personal_info',
        '/api/galaxy/user/info',
      ]);
      assert.deepEqual(Array.from(res.data.skipped_signed_endpoints), [
        '/api/galaxy/v2/creator/datacenter/account/base',
        '/api/galaxy/creator/datacenter/note/analyze/list',
      ]);
      assert.equal(res.data.identity.user_info.data.userName, '测试作者');
      assert.equal(res.data.identity.personal_info.data.fans_count, 128);
      assert.equal(res.data.overview.mounted, true);
      assert.ok(res.data.overview.metrics.some((m) => m.label === '曝光量' && m.value === '12,345'));
      assert.equal(res.data.notes.length, 2);
      assert.equal(res.data.notes[0].title, '实测文章 A');
      assert.equal(res.data.notes[0].metrics['封面点击率'], '8.2%');
      assert.equal(res.data.inspiration_topics.length, 1);
      assert.equal(res.data.events.length, 1);
      assert.equal(res.data.events[0].href, '/new/events/101');

      // Explicitly verify fetchUnsignedJson flags HTTP 406 signing trap cleanly
      const probe406 = await runner.fetchUnsignedJson('/api/galaxy/v2/creator/datacenter/account/base');
      assert.equal(probe406.ok, false);
      assert.equal(probe406.status, 406);
      assert.equal(probe406.signing_required, true);
      assert.equal(probe406.fallback, 'dom_extract');
    } finally {
      await win.happyDOM.close();
    }
  });

  await t.test('returns EMPTY_RESULT when neither identity nor DOM analytics surface is mounted', async () => {
    const { win, runner } = mountXhsRunnerInWindow(
      'https://creator.xiaohongshu.com/new/home',
      '<div id="loading">loading...</div>',
      async () => ({ ok: false, status: 500, text: async () => 'err' }),
    );
    try {
      const res = await runner.readCreatorAnalytics();
      assert.equal(res.ok, false);
      assert.equal(res.error.code, 'EMPTY_RESULT');
    } finally {
      await win.happyDOM.close();
    }
  });
});

test('P1 · core/bridge_utils.mjs shared read-only bridge helpers', async (t) => {
  await t.test('resolves home cleanly, validates directories, and blocks traversal/absolute paths', () => {
    assert.equal(SELF_GPS_HOME, REPO_ROOT);
    assert.equal(isValidWebsiteGpsDir(REPO_ROOT), true);
    assert.equal(isValidWebsiteGpsDir(os.tmpdir()), false);

    assert.equal(resolveWebsiteGpsHome({ home: REPO_ROOT }), REPO_ROOT);
    assert.equal(
      resolveWebsiteGpsHome({ env: { WEBSITEGPS_HOME: REPO_ROOT }, allowSelfFallback: false }),
      REPO_ROOT,
    );
    assert.throws(
      () =>
        resolveWebsiteGpsHome({
          homeDir: path.join(os.tmpdir(), 'websitegps-missing-home-xyz'),
          env: {},
          allowSelfFallback: false,
        }),
      /Unable to locate WebsiteGPS skill directory/,
    );

    const radarAbs = resolveSiteAssetPath(REPO_ROOT, 'core/dom_radar.js');
    assert.equal(radarAbs, path.join(REPO_ROOT, 'core', 'dom_radar.js'));
    assert.throws(() => resolveSiteAssetPath(REPO_ROOT, '../package.json'), /traversal blocked/);
    assert.throws(() => resolveSiteAssetPath(REPO_ROOT, '/etc/passwd'), /absolute path blocked/);
    assert.throws(() => resolveSiteAssetPath(REPO_ROOT, 'core/dom_radar.js\0.txt'), /Illegal WebsiteGPS/);
  });

  await t.test('loads core modules, GUIDE.md, and verified production site bundles cleanly', async () => {
    const core = await loadWebsiteGpsCore(REPO_ROOT);
    assert.equal(core.home, REPO_ROOT);
    assert.equal(typeof core.matcher.matchUrl, 'function');
    assert.equal(typeof core.envGuard.evaluateEnvSignals, 'function');
    assert.equal(typeof core.humanMotion.createMotionDriver, 'function');
    assert.equal(typeof core.stats.recordRun, 'function');
    assert.ok(core.domRadarSource.includes('__gps'));
    assert.ok(core.envProbeSource.length > 100);

    const guide = await loadCapabilityGuide(REPO_ROOT, 'xiaohongshu.com/creator', 'read_creator_analytics');
    assert.ok(guide.includes('HTTP 406'));

    const xhsBundle = await loadSiteBundle('xiaohongshu.com/creator', 'read_creator_analytics', {
      home: REPO_ROOT,
      pages: ['creator_home', 'data_analysis', 'inspiration', 'events'],
      requireReadOnly: true,
      requireAuthRedirectPaths: true,
    });
    assert.equal(xhsBundle.verified, true);
    assert.equal(xhsBundle.readOnlyHint, true);
    assert.equal(xhsBundle.missingRequiredSlots.length, 0);
    assert.equal(xhsBundle.pageFetchEndpoints.length, 4);
    assert.ok(xhsBundle.runnerSource && xhsBundle.runnerSource.includes('readCreatorAnalytics'));
    assert.equal(xhsBundle.pageUrls.data_analysis, 'https://creator.xiaohongshu.com/statistics/data-analysis');

    // Also verify Shadow DOM root_hint inheritance & rejected[] extraction on WeChat Channels
    const chBundle = await loadSiteBundle('weixin.qq.com/channels', 'publish_post', { home: REPO_ROOT });
    assert.equal(chBundle.verified, true);
    assert.equal(chBundle.pages.post_create.root_hint, 'shadow:wujie-app');
    const chCommentsDraft = await loadSiteBundle('weixin.qq.com/channels', 'manage_comments', { home: REPO_ROOT });
    assert.equal(chCommentsDraft.verified, false);
    assert.equal(chCommentsDraft.pageStatuses.comment_manage, 'draft');
    const flattened = collectPageLocators({
      root_hint: 'shadow:wujie-app',
      locators: { btn: { primary: { type: 'css', selector: 'button' }, rejected: [{ selector: '.bad' }] } },
    });
    assert.equal(flattened.btn.root_hint, 'shadow:wujie-app');
    assert.deepEqual(extractRejectedSelectors(flattened.btn), ['.bad']);
  });

  await t.test('matches URLs with exact exit-77 AUTH_REQUIRED and redacts sensitive URLs/text/objects', () => {
    const authRes = matchUrlWithGps('https://creator.xiaohongshu.com/creator/login?token=secret123&next=/new/home', {
      home: REPO_ROOT,
    });
    assert.equal(authRes.ok, false);
    assert.equal(authRes.authRequired, true);
    assert.equal(authRes.exitCode, EXIT_AUTH_REQUIRED);
    assert.equal(authRes.code, 'AUTH_REQUIRED');
    assert.equal(authRes.url.includes('secret123'), false);
    assert.ok(authRes.url.includes('REDACTED'));

    const okRes = matchUrlWithGps('https://creator.xiaohongshu.com/statistics/data-analysis', {
      home: REPO_ROOT,
    });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.exitCode, EXIT_OK);
    assert.equal(okRes.siteId, 'xiaohongshu.com/creator');
    assert.equal(okRes.pageId, 'data_analysis');

    const missRes = matchUrlWithGps('https://unmapped.example.invalid/foo', { home: REPO_ROOT });
    assert.equal(missRes.ok, false);
    assert.equal(missRes.exitCode, EXIT_EMPTY_RESULT);
    assert.equal(missRes.code, 'EMPTY_RESULT');

    // Regression: embedded browser runtimes (e.g. Ego Lite `ego-browser nodejs`) expose ego.exe as process.execPath
    assert.equal(
      resolveNodeBinary({ execPath: 'C:\\Program Files\\Citro Labs\\ego lite\\Application\\ego.exe' }),
      'node',
    );
    assert.equal(resolveNodeBinary({ execPath: '/Applications/Electron.app/Contents/MacOS/Electron' }), 'node');
    assert.equal(
      resolveNodeBinary({ execPath: 'C:\\Program Files\\nodejs\\node.exe' }),
      'C:\\Program Files\\nodejs\\node.exe',
    );
    assert.equal(resolveNodeBinary({ execPath: '/usr/local/bin/node22' }), '/usr/local/bin/node22');
    assert.equal(resolveNodeBinary({ execPath: '/usr/bin/node/' }), 'node');
    assert.equal(resolveNodeBinary({ nodeBin: '/custom/node', execPath: 'ego.exe' }), '/custom/node');

    const spawned = [];
    const cliViaSpawn = runGpsCli(['match', 'https://creator.xiaohongshu.com/statistics/data-analysis', '--compact'], {
      home: REPO_ROOT,
      execPath: 'C:\\Program Files\\Citro Labs\\ego lite\\Application\\ego.exe',
      spawnSyncFn: (bin, argv) => {
        spawned.push({ bin, argv });
        return {
          status: 0,
          stdout: JSON.stringify({
            ok: true,
            data: { site: { id: 'xiaohongshu.com/creator' }, page: { id: 'data_analysis' }, capabilities: [] },
          }),
          stderr: '',
        };
      },
    });
    assert.equal(cliViaSpawn.status, 0);
    assert.equal(spawned.length, 1);
    assert.equal(spawned[0].bin, 'node');

    assert.equal(
      sanitizeUrlForLog('https://mp.weixin.qq.com/cgi-bin/home?token=998877&lang=zh_CN').includes('998877'),
      false,
    );
    const redactedText = redactSensitiveText('Authorization: Bearer top_secret_jwt_abc');
    assert.equal(redactedText.includes('top_secret_jwt_abc'), false);
    const deep = redactDeep({ nested: { token: 'abc', note: 'hello?otp=123456' }, ok: true });
    assert.equal(deep.nested.token, '[REDACTED]');
    assert.equal(deep.nested.note.includes('123456'), false);
    assert.equal(deep.ok, true);
  });

  await t.test('isAuthRedirectUrl detects auth redirects in pure memory and short-circuits matchUrlWithGps({ siteSpec })', async () => {
    const genericRules = {
      domains: ['app.example.com'],
      auth_redirect_hosts: ['sso.example.com', '*.auth.example.com'],
      auth_redirect_paths: ['/login.html', '/login', '/auth'],
    };

    // 1. Exact host match (case-insensitive, query & hash stripped)
    const exactHost = isAuthRedirectUrl('https://SSO.EXAMPLE.COM/oauth2?token=abc#state', genericRules);
    assert.equal(exactHost.authRequired, true);
    assert.equal(exactHost.exitCode, EXIT_AUTH_REQUIRED);
    assert.equal(exactHost.matchedHost, 'sso.example.com');
    assert.equal(exactHost.matchedPath, null);
    assert.ok(exactHost.reason && exactHost.reason.includes('sso.example.com'));

    // 2. Wildcard subdomain host match (matches subdomain and apex, rejects lookalike suffix)
    const subHost = isAuthRedirectUrl('https://cn.auth.example.com/qr?next=/home', genericRules);
    assert.equal(subHost.authRequired, true);
    assert.equal(subHost.exitCode, EXIT_AUTH_REQUIRED);
    assert.equal(subHost.matchedHost, 'cn.auth.example.com');
    assert.equal(subHost.matchedPath, null);

    const apexHost = isAuthRedirectUrl('https://auth.example.com/', genericRules);
    assert.equal(apexHost.authRequired, true);
    assert.equal(apexHost.exitCode, EXIT_AUTH_REQUIRED);
    assert.equal(apexHost.matchedHost, 'auth.example.com');

    const fakeSub = isAuthRedirectUrl('https://evilauth.example.com/login', genericRules);
    assert.equal(fakeSub.authRequired, false);
    assert.equal(fakeSub.exitCode, EXIT_OK);

    // 3. Same-host path & path-prefix match (case-insensitive, query/hash/locale stripped, strict segment boundary)
    const exactPath = isAuthRedirectUrl('https://app.example.com/LOGIN.HTML?next=%2Fdash#qr', genericRules);
    assert.equal(exactPath.authRequired, true);
    assert.equal(exactPath.exitCode, EXIT_AUTH_REQUIRED);
    assert.equal(exactPath.matchedHost, null);
    assert.equal(exactPath.matchedPath, '/login.html');

    const prefixPath = isAuthRedirectUrl('https://app.example.com/zh-CN/login/qr/?from=web', genericRules);
    assert.equal(prefixPath.authRequired, true);
    assert.equal(prefixPath.exitCode, EXIT_AUTH_REQUIRED);
    assert.equal(prefixPath.matchedPath, '/login');

    const boundaryMiss = isAuthRedirectUrl('https://app.example.com/author/profile', genericRules);
    assert.equal(boundaryMiss.authRequired, false);
    assert.equal(boundaryMiss.exitCode, EXIT_OK);
    assert.equal(boundaryMiss.reason, null);
    assert.equal(boundaryMiss.matchedHost, null);
    assert.equal(boundaryMiss.matchedPath, null);

    // 4. Plain rules object without domains matches auth_redirect_paths on any host
    const plainRules = { auth_redirect_hosts: ['passport.example.org'], auth_redirect_paths: ['/signin'] };
    const plainPathHit = isAuthRedirectUrl('https://portal.example.org/signin/sms', plainRules);
    assert.equal(plainPathHit.authRequired, true);
    assert.equal(plainPathHit.exitCode, EXIT_AUTH_REQUIRED);
    assert.equal(plainPathHit.matchedPath, '/signin');

    // 5. Same-host domains + auth_redirect_hosts overlap (normal page stays non-auth, auth path triggers)
    const overlapSpec = {
      id: 'social.example.com',
      domains: ['social.example.com', 'www.social.example.com'],
      auth_redirect_hosts: ['social.example.com', 'www.social.example.com'],
      auth_redirect_paths: ['/i/flow/login', '/login'],
    };
    assert.equal(isAuthRedirectUrl('https://social.example.com/home', overlapSpec).authRequired, false);
    assert.equal(isAuthRedirectUrl('https://social.example.com/i/flow/login', overlapSpec).authRequired, true);
    assert.equal(isAuthRedirectUrl('https://social.example.com/oauth/authorize', overlapSpec).authRequired, true);

    // 6. Normal URL, invalid URL, and empty rules return non-auth cleanly without throwing
    for (const nonAuth of [
      isAuthRedirectUrl('https://app.example.com/dashboard?tab=overview', genericRules),
      isAuthRedirectUrl('not-a-valid-url', genericRules),
      isAuthRedirectUrl('', genericRules),
      isAuthRedirectUrl('about:blank', genericRules),
      isAuthRedirectUrl('https://sso.example.com/login', null),
      isAuthRedirectUrl('https://sso.example.com/login', {}),
    ]) {
      assert.deepEqual(nonAuth, {
        authRequired: false,
        exitCode: EXIT_OK,
        reason: null,
        matchedHost: null,
        matchedPath: null,
      });
    }

    // 7. Works with real loadSiteBundle() output and short-circuits matchUrlWithGps({ siteSpec }) with zero CLI calls
    const xhsBundle = await loadSiteBundle('xiaohongshu.com/creator', 'read_creator_analytics', {
      home: REPO_ROOT,
      pages: ['data_analysis'],
    });
    const bundleHit = isAuthRedirectUrl('https://creator.xiaohongshu.com/creator/login?token=secret123', xhsBundle);
    assert.equal(bundleHit.authRequired, true);
    assert.equal(bundleHit.exitCode, EXIT_AUTH_REQUIRED);
    assert.equal(bundleHit.matchedPath, '/creator/login');

    const shortCircuit = matchUrlWithGps('https://creator.xiaohongshu.com/creator/login?token=secret123', {
      siteSpec: xhsBundle.site,
      inProcess: false,
      spawnSyncFn: () => {
        throw new Error('Should short-circuit without spawning CLI');
      },
    });
    assert.equal(shortCircuit.ok, false);
    assert.equal(shortCircuit.authRequired, true);
    assert.equal(shortCircuit.exitCode, EXIT_AUTH_REQUIRED);
    assert.equal(shortCircuit.code, 'AUTH_REQUIRED');
    assert.equal(shortCircuit.siteId, 'xiaohongshu.com/creator');
    assert.equal(shortCircuit.redirectHost, 'creator.xiaohongshu.com');
    assert.equal(shortCircuit.matchedAuthPath, '/creator/login');
    assert.equal(shortCircuit.url.includes('secret123'), false);
    assert.ok(shortCircuit.url.includes('REDACTED'));

    // Non-auth URL with siteSpec still falls through to normal matchUrlWithGps resolution
    const fallThrough = matchUrlWithGps('https://creator.xiaohongshu.com/statistics/data-analysis', {
      home: REPO_ROOT,
      siteSpec: xhsBundle.site,
    });
    assert.equal(fallThrough.ok, true);
    assert.equal(fallThrough.exitCode, EXIT_OK);
    assert.equal(fallThrough.pageId, 'data_analysis');
  });

  await t.test('supports idempotent top-level CDP injection, env check, motion adapter, and non-blocking telemetry', async () => {
    const cdpCalls = [];
    const pageState = { hasGps: false, runners: {} };
    const mockPage = {
      async cdp(method, params) {
        cdpCalls.push({ method, params });
        if (method === 'Runtime.evaluate') {
          if (params.expression.includes('window.__gps') || params.expression.includes('__gps')) {
            pageState.hasGps = true;
          }
          if (params.expression.includes('xiaohongshu.com/creator/read_creator_analytics')) {
            pageState.runners['xiaohongshu.com/creator/read_creator_analytics'] = { readCreatorAnalytics: () => {} };
          }
          if (params.returnByValue) {
            return {
              result: {
                value: {
                  webdriver: false,
                  cdpRuntimeLeak: false,
                  visibilityState: 'visible',
                  hasFocus: true,
                },
              },
            };
          }
          return { result: { type: 'undefined' } };
        }
        return {};
      },
      async evaluate(fn, arg) {
        const src = fn.toString();
        if (src.includes('window.__gps.audit')) return pageState.hasGps;
        if (src.includes('window.__gpsRunners')) return Boolean(pageState.runners[arg]);
        return null;
      },
    };

    const topEval = await evalTopLevelScript(mockPage, '1+1', { returnByValue: true });
    assert.equal(topEval.webdriver, false);

    const inj1 = await injectDomRadar(mockPage, REPO_ROOT);
    assert.deepEqual(inj1, { injected: true, reused: false });
    const inj2 = await injectDomRadar(mockPage, REPO_ROOT);
    assert.deepEqual(inj2, { injected: false, reused: true });

    const run1 = await injectCapabilityRunner(mockPage, REPO_ROOT, 'xiaohongshu.com/creator', 'read_creator_analytics');
    assert.equal(run1.injected, true);
    const run2 = await injectCapabilityRunner(mockPage, REPO_ROOT, 'xiaohongshu.com/creator', 'read_creator_analytics');
    assert.equal(run2.reused, true);

    const envRes = await runPageEnvCheck(mockPage, REPO_ROOT, { region: 'cn', site: 'xiaohongshu.com/creator' });
    assert.ok(envRes.report);
    assert.ok(['pass', 'warn', 'critical'].includes(envRes.fingerprintAudit.status));

    assert.equal(createEgoMotionAdapter, createCdpMotionAdapter);
    const adapter = createCdpMotionAdapter(mockPage, { sleepFn: async () => {} });
    await adapter.move(120, 240);
    await adapter.down({ button: 'left' });
    await adapter.up({ button: 'left' });
    await adapter.wheel(0, 100);
    const mouseTypes = cdpCalls.filter((c) => c.method === 'Input.dispatchMouseEvent').map((c) => c.params.type);
    assert.deepEqual(mouseTypes, ['mouseMoved', 'mousePressed', 'mouseReleased', 'mouseWheel']);

    // Non-blocking telemetry writes strictly to explicit workspace dir
    const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'websitegps-bridge-ws-'));
    try {
      const tel = await recordGpsTelemetry(
        {
          site_id: 'xiaohongshu.com/creator',
          capability_id: 'read_creator_analytics',
          outcome: 'ok',
          baseline_tokens: 1000,
          actual_tokens: 100,
          map_hit: true,
        },
        { home: REPO_ROOT, workspaceDir: tmpWs },
      );
      assert.equal(tel.ok, true);
      assert.equal(fs.existsSync(path.join(tmpWs, 'stats.jsonl')), true);
    } finally {
      fs.rmSync(tmpWs, { recursive: true, force: true });
    }
  });

  await t.test('createCdpMotionAdapter integrates with createMotionDriver for ASCII keystrokes, CJK ime_chunks, key helpers, and fallbacks', async () => {
    const cdpCalls = [];
    const sleeps = [];
    const mockPage = {
      async cdp(method, params) {
        cdpCalls.push({ method, params });
        return {};
      },
    };
    const sleepFn = async (ms) => {
      sleeps.push(ms);
    };

    const adapter = createCdpMotionAdapter(mockPage, { sleepFn });
    const driver = createMotionDriver(adapter, { preset: 'fast', seed: 42 });

    // 1. ASCII text -> CHI 2018 keystrokes via Input.dispatchKeyEvent (keyDown + hold + keyUp)
    const asciiText = 'Hello, 123!\n';
    const asciiPlan = await driver.typeText(asciiText);
    assert.equal(asciiPlan.mode, 'keystrokes');
    assert.ok(sleeps.length >= asciiText.length, 'should record key hold and inter-key gap delays');

    const keyEvents = cdpCalls.filter((c) => c.method === 'Input.dispatchKeyEvent').map((c) => c.params);
    assert.equal(keyEvents.length, asciiText.length * 2, 'each ASCII char emits keyDown + keyUp');
    // 'H': shifted uppercase letter
    assert.equal(keyEvents[0].type, 'keyDown');
    assert.equal(keyEvents[0].key, 'H');
    assert.equal(keyEvents[0].code, 'KeyH');
    assert.equal(keyEvents[0].windowsVirtualKeyCode, 72);
    assert.equal(keyEvents[0].modifiers, 8);
    assert.equal(keyEvents[0].text, 'H');
    assert.equal(keyEvents[0].unmodifiedText, 'h');
    assert.equal(keyEvents[1].type, 'keyUp');
    assert.equal(keyEvents[1].code, 'KeyH');

    // '!': shifted punctuation Digit1
    const bangDown = keyEvents.find((e) => e.type === 'keyDown' && e.key === '!');
    assert.ok(bangDown);
    assert.equal(bangDown.code, 'Digit1');
    assert.equal(bangDown.windowsVirtualKeyCode, 49);
    assert.equal(bangDown.modifiers, 8);
    assert.equal(bangDown.unmodifiedText, '1');

    // '\n': Enter with text '\r' and vkCode 13
    const enterDown = keyEvents.find((e) => e.type === 'keyDown' && e.key === 'Enter');
    assert.ok(enterDown);
    assert.equal(enterDown.code, 'Enter');
    assert.equal(enterDown.windowsVirtualKeyCode, 13);
    assert.equal(enterDown.text, '\r');

    // 2. Chinese / mixed CJK text -> ime_chunks via Input.insertText
    cdpCalls.length = 0;
    sleeps.length = 0;
    const cnText = '今天天气真不错，我们用WebsiteGPS测试发稿！效果很稳定。';
    const cnPlan = await driver.typeText(cnText);
    assert.equal(cnPlan.mode, 'ime_chunks');
    const insertedChunks = cdpCalls.filter((c) => c.method === 'Input.insertText').map((c) => c.params.text);
    assert.ok(insertedChunks.length >= 3, 'CJK text should be split into multiple natural IME chunks');
    assert.equal(insertedChunks.join(''), cnText);
    assert.equal(sleeps.length, insertedChunks.length);

    // 3. newlineAsEnter option splits multi-paragraph CJK text with Enter key events
    cdpCalls.length = 0;
    const richAdapter = createCdpMotionAdapter(mockPage, { sleepFn, newlineAsEnter: true });
    await richAdapter.insertText('第一段。\n第二段。\r\n第三段');
    assert.deepEqual(
      cdpCalls.map((c) => (c.method === 'Input.insertText' ? `insert:${c.params.text}` : `${c.params.type}:${c.params.key}`)),
      ['insert:第一段。', 'keyDown:Enter', 'keyUp:Enter', 'insert:第二段。', 'keyDown:Enter', 'keyUp:Enter', 'insert:第三段'],
    );

    // 4. Explicit key helpers: Ctrl+A (rawKeyDown without text), Backspace/Escape/Tab, non-ASCII typeChar
    cdpCalls.length = 0;
    await adapter.pressKey('a', { modifiers: ['Control'], holdMs: 40 });
    await adapter.pressKey('Backspace');
    await adapter.pressKey('Escape');
    await adapter.pressKey('Tab');
    await adapter.typeChar('赞');

    const ctrlADown = cdpCalls[0].params;
    assert.equal(ctrlADown.type, 'rawKeyDown');
    assert.equal(ctrlADown.key, 'a');
    assert.equal(ctrlADown.code, 'KeyA');
    assert.equal(ctrlADown.windowsVirtualKeyCode, 65);
    assert.equal(ctrlADown.modifiers, 2);
    assert.equal(ctrlADown.text, undefined, 'Ctrl+A must not attach text payload');
    assert.equal(cdpCalls[1].params.type, 'keyUp');

    const specialDowns = cdpCalls
      .filter((c) => c.method === 'Input.dispatchKeyEvent' && c.params.type === 'rawKeyDown')
      .map((c) => `${c.params.key}:${c.params.windowsVirtualKeyCode}`);
    assert.deepEqual(specialDowns, ['a:65', 'Backspace:8', 'Escape:27', 'Tab:9']);

    const cjkCharInsert = cdpCalls.find((c) => c.method === 'Input.insertText');
    assert.deepEqual(cjkCharInsert, { method: 'Input.insertText', params: { text: '赞' } });

    // 5. Empty / null inputs are safe no-ops
    cdpCalls.length = 0;
    await adapter.insertText('');
    await adapter.insertText(null);
    await adapter.insertText(undefined);
    await adapter.typeChar('');
    await adapter.typeChar(null);
    await adapter.pressKey('');
    await adapter.keyDown(undefined);
    await adapter.keyUp('');
    assert.equal(cdpCalls.length, 0);

    // 6. Playwright page.keyboard fallback when page.cdp is absent
    const kbCalls = [];
    const pwMockPage = {
      keyboard: {
        async down(k) { kbCalls.push(['down', k]); },
        async up(k) { kbCalls.push(['up', k]); },
        async insertText(t) { kbCalls.push(['insertText', t]); },
      },
    };
    const pwAdapter = createCdpMotionAdapter(pwMockPage, { sleepFn });
    await pwAdapter.typeChar('x', { holdMs: 25 });
    await pwAdapter.insertText('中文测试');
    assert.deepEqual(kbCalls, [
      ['down', 'x'],
      ['up', 'x'],
      ['insertText', '中文测试'],
    ]);

    // 7. Missing both page.cdp and page.keyboard safely no-ops without throwing
    const noopAdapter = createCdpMotionAdapter(null, { sleepFn });
    await noopAdapter.typeChar('a', { holdMs: 10 });
    await noopAdapter.insertText('测试');
    await noopAdapter.pressKey('Enter');

    // 8. CDP errors propagate cleanly instead of being swallowed
    const brokenPage = {
      async cdp() {
        throw new Error('CDP session closed');
      },
    };
    const brokenAdapter = createCdpMotionAdapter(brokenPage, { sleepFn });
    await assert.rejects(() => brokenAdapter.insertText('hello'), /CDP session closed/);
    await assert.rejects(() => brokenAdapter.typeChar('a'), /CDP session closed/);
  });
});
