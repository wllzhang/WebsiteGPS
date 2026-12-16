import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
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
});
