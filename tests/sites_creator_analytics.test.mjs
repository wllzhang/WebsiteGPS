import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { matchUrl } from '../core/matcher.mjs';
import { runCli } from '../core/cli.mjs';
import { ERROR_CODES, EXIT_CODES } from '../core/errors.mjs';
import {
  extractClassTokensFromCss,
  isLikelyHashClass,
  scanContentSecurity,
  validateSites,
} from '../core/validator.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SITES_DIR = path.join(REPO_ROOT, 'sites');
const RADAR_SRC = fs.readFileSync(path.join(REPO_ROOT, 'core', 'dom_radar.js'), 'utf8');

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(SITES_DIR, rel), 'utf8'));
}

function collectAllLocators(doc) {
  const out = [];
  for (const [k, v] of Object.entries(doc.locators || {})) out.push([`locators.${k}`, v]);
  for (const [mk, m] of Object.entries(doc.modes || {})) {
    for (const [k, v] of Object.entries(m.locators || {})) out.push([`modes.${mk}.${k}`, v]);
  }
  for (const [ok, o] of Object.entries(doc.overlays || {})) {
    for (const [k, v] of Object.entries(o.locators || {})) out.push([`overlays.${ok}.${k}`, v]);
  }
  return out;
}

function mockRect(el, { left, top, width, height }) {
  const rect = {
    left,
    top,
    x: left,
    y: top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  };
  el.getBoundingClientRect = () => rect;
}

test('5 Self-Media Platforms read_creator_analytics Maps, 23/32 Verified, auth_redirect_paths & ByteDance 6-Char Hash Detector', async (t) => {
  await t.test('routes all 5 platforms / 14 analytics & companion URLs via CLI match --compact without regressions', () => {
    const cases = [
      // Bilibili (2 analytics routes + ?group=draft non-regression)
      ['https://member.bilibili.com/platform/home', 'bilibili.com/member', 'home', null],
      ['https://member.bilibili.com/platform/upload-manager/article', 'bilibili.com/member', 'content_manage', null],
      ['https://member.bilibili.com/platform/upload-manager/article?group=draft', 'bilibili.com/member', 'video_upload', null],
      // Douyin (3 analytics routes)
      ['https://creator.douyin.com/creator-micro/home', 'douyin.com/creator', 'home', null],
      ['https://creator.douyin.com/creator-micro/content/manage', 'douyin.com/creator', 'content_manage', null],
      ['https://creator.douyin.com/creator-micro/creator-count/arithmetic-index', 'douyin.com/creator', 'arithmetic_index', null],
      // WeChat Channels (2 analytics routes, statistic_post with shadow:wujie-app)
      ['https://channels.weixin.qq.com/platform', 'weixin.qq.com/channels', 'platform_home', null],
      ['https://channels.weixin.qq.com/platform/statistic/post', 'weixin.qq.com/channels', 'statistic_post', 'shadow:wujie-app'],
      // Xiaohongshu (5 URL variants across 4 analytics pages)
      ['https://creator.xiaohongshu.com/new/home', 'xiaohongshu.com/creator', 'creator_home', null],
      ['https://creator.xiaohongshu.com/statistics/data-analysis', 'xiaohongshu.com/creator', 'data_analysis', null],
      ['https://creator.xiaohongshu.com/new/inspiration', 'xiaohongshu.com/creator', 'inspiration', null],
      ['https://creator.xiaohongshu.com/new/inspiration?source=official', 'xiaohongshu.com/creator', 'inspiration', null],
      ['https://creator.xiaohongshu.com/new/events', 'xiaohongshu.com/creator', 'events', null],
      // WeChat MP (3 analytics URLs + /s/* article non-regression)
      ['https://mp.weixin.qq.com/', 'weixin.qq.com/mp', 'mp_home', null],
      ['https://mp.weixin.qq.com/cgi-bin/home?t=home/index&lang=zh_CN', 'weixin.qq.com/mp', 'mp_home', null],
      ['https://mp.weixin.qq.com/misc/appmsganalysis?action=report&type=daily_v2&lang=zh_CN', 'weixin.qq.com/mp', 'appmsg_analysis', null],
      ['https://mp.weixin.qq.com/s/sample_public_article', 'weixin.qq.com/article', 'article_detail', null],
    ];

    for (const [url, expectedSite, expectedPage, expectedRootHint] of cases) {
      const cli = runCli(['match', '--compact', url, '--sites-dir', SITES_DIR]);
      assert.equal(cli.exitCode, EXIT_CODES.SUCCESS, `Expected exit 0 for ${url}, got ${cli.exitCode}`);
      assert.equal(cli.envelope.ok, true, `Expected ok=true for ${url}`);
      assert.equal(cli.envelope.data.site.id, expectedSite, `Wrong site for ${url}`);
      assert.equal(cli.envelope.data.page?.id, expectedPage, `Wrong page for ${url}`);
      assert.equal(cli.envelope.data.page?.root_hint ?? null, expectedRootHint, `Wrong root_hint for ${url}`);
    }

    // Verify source param extraction on Xiaohongshu inspiration?source=official
    const mInsp = matchUrl('https://creator.xiaohongshu.com/new/inspiration?source=official', { sitesDir: SITES_DIR });
    assert.equal(mInsp.page?.id, 'inspiration');
    assert.equal(mInsp.page?.params?.source, 'official');
  });

  await t.test('all 5 platforms new auth_redirect_paths (and existing auth_redirect_hosts) deterministically return AUTH_REQUIRED (exit 77)', () => {
    const authCases = [
      ['https://member.bilibili.com/login', 'bilibili.com/member', '/login'],
      ['https://passport.bilibili.com/login', 'bilibili.com/member', null],
      ['https://creator.douyin.com/login', 'douyin.com/creator', '/login'],
      ['https://creator.douyin.com/creator-micro/login?redirect=%2Fcreator-micro%2Fhome', 'douyin.com/creator', '/creator-micro/login'],
      ['https://sso.douyin.com/', 'douyin.com/creator', null],
      ['https://channels.weixin.qq.com/login.html', 'weixin.qq.com/channels', '/login.html'],
      ['https://channels.weixin.qq.com/platform/login', 'weixin.qq.com/channels', '/platform/login'],
      ['https://creator.xiaohongshu.com/login', 'xiaohongshu.com/creator', '/login'],
      ['https://creator.xiaohongshu.com/creator/login', 'xiaohongshu.com/creator', '/creator/login'],
      ['https://mp.weixin.qq.com/cgi-bin/loginpage?t=wxm2-login&lang=zh_CN', 'weixin.qq.com/mp', '/cgi-bin/loginpage'],
    ];

    for (const [url, expectedSite, expectedAuthPath] of authCases) {
      const m = matchUrl(url, { sitesDir: SITES_DIR });
      assert.equal(m.matched, true, `Expected matched=true for ${url}`);
      assert.equal(m.authRedirect, true, `Expected authRedirect=true for ${url}`);
      assert.ok(m.affectedSites.includes(expectedSite), `Expected ${expectedSite} in affectedSites for ${url}`);
      if (expectedAuthPath) {
        assert.equal(m.matchedAuthPath, expectedAuthPath, `Wrong matchedAuthPath for ${url}`);
      }

      const cli = runCli(['match', '--compact', url, '--sites-dir', SITES_DIR]);
      assert.equal(cli.exitCode, EXIT_CODES.AUTH_REQUIRED, `Expected exit 77 for ${url}`);
      assert.equal(cli.exitCode, 77);
      assert.equal(cli.envelope.ok, false);
      assert.equal(cli.envelope.error.code, ERROR_CODES.AUTH_REQUIRED);
    }
  });

  await t.test('all 5 read_creator_analytics capabilities are verified with readOnlyHint=true, consequentialHint=false, and registry reaches 23/32 verified', () => {
    const registry = readJson('registry.json');
    const allCaps = registry.tiers.capabilities;
    const verifiedCaps = allCaps.filter((c) => c.status === 'verified');
    assert.ok(allCaps.length >= 33, 'Expected at least 33 total capabilities in sites/registry.json');
    assert.ok(verifiedCaps.length >= 24, 'Expected at least 24 verified capabilities in sites/registry.json');

    const analyticsPlatforms = [
      {
        siteId: 'bilibili.com/member',
        pages: ['home', 'content_manage'],
        expectedStrategies: ['page_fetch', 'dom_extract'],
        expectedAuthPaths: ['/login'],
      },
      {
        siteId: 'douyin.com/creator',
        pages: ['home', 'content_manage', 'arithmetic_index'],
        expectedStrategies: ['page_fetch', 'dom_extract'],
        expectedAuthPaths: ['/login', '/creator-micro/login'],
      },
      {
        siteId: 'weixin.qq.com/channels',
        pages: ['platform_home', 'statistic_post'],
        expectedStrategies: ['dom_extract', 'page_fetch'],
        expectedAuthPaths: ['/login.html', '/platform/login'],
      },
      {
        siteId: 'xiaohongshu.com/creator',
        pages: ['creator_home', 'data_analysis', 'inspiration', 'events'],
        expectedStrategies: ['page_fetch', 'dom_extract'],
        expectedAuthPaths: ['/login', '/creator/login'],
      },
      {
        siteId: 'weixin.qq.com/mp',
        pages: ['mp_home', 'appmsg_analysis'],
        expectedStrategies: ['page_state', 'page_fetch', 'dom_extract'],
        expectedAuthPaths: ['/cgi-bin/loginpage'],
      },
    ];

    for (const spec of analyticsPlatforms) {
      const site = readJson(`${spec.siteId}/site.json`);
      const cap = readJson(`${spec.siteId}/capabilities/read_creator_analytics/capability.json`);
      const regEntry = allCaps.find((c) => c.site_id === spec.siteId && c.id === 'read_creator_analytics');

      assert.equal(site.status, 'verified');
      assert.deepEqual(site.auth_redirect_paths, spec.expectedAuthPaths);
      assert.equal(cap.status, 'verified');
      assert.equal(cap.verify_count, 1);
      assert.equal(cap.default_mode, undefined, `${spec.siteId} must omit default_mode`);
      assert.deepEqual(cap.modes, ['read']);
      assert.equal(cap.retry_policy, 'as_is');
      assert.equal(cap.annotations.readOnlyHint, true);
      assert.equal(cap.annotations.consequentialHint, false);
      assert.deepEqual(cap.pages, spec.pages);
      assert.equal(regEntry?.status, 'verified');
      assert.equal(regEntry?.annotations?.readOnlyHint, true);
      assert.equal(regEntry?.annotations?.consequentialHint, false);

      const stratTypes = new Set(cap.strategies.map((s) => s.type));
      for (const expectedType of spec.expectedStrategies) {
        assert.ok(stratTypes.has(expectedType), `${spec.siteId} missing strategy ${expectedType}`);
      }

      // Verify every referenced page is verified, has zero null bboxNorm, zero hash classes, and zero security violations
      for (const pid of spec.pages) {
        const pMeta = site.pages.find((p) => p.id === pid);
        assert.ok(pMeta, `Missing page ${pid} in ${spec.siteId}/site.json`);
        assert.equal(pMeta.status, 'verified');
        const relPagePath = `${spec.siteId}/${pMeta.path}`;
        const raw = fs.readFileSync(path.join(SITES_DIR, relPagePath), 'utf8');
        assert.deepEqual(scanContentSecurity(raw, relPagePath), [], `Security violation in ${relPagePath}`);

        const pageDoc = JSON.parse(raw);
        assert.equal(pageDoc.status, 'verified');
        assert.ok(pageDoc.verify_count >= 1);
        for (const [locName, locSpec] of collectAllLocators(pageDoc)) {
          if (locSpec.primary?.type === 'css') {
            for (const cls of extractClassTokensFromCss(locSpec.primary.selector)) {
              assert.equal(isLikelyHashClass(cls), false, `Hash class .${cls} in ${relPagePath}:${locName}`);
            }
          }
          if (locSpec.fingerprint) {
            assert.notEqual(locSpec.fingerprint.bboxNorm, null, `bboxNorm must never be null in ${relPagePath}:${locName}`);
            for (const cls of locSpec.fingerprint.semanticClasses || []) {
              assert.equal(isLikelyHashClass(cls), false, `Hash class ${cls} in ${relPagePath}:${locName}`);
            }
            for (const anc of locSpec.fingerprint.ancestorSig || []) {
              for (const cls of anc.semanticClasses || []) {
                assert.equal(isLikelyHashClass(cls), false, `Hash class ${cls} in ${relPagePath}:${locName} ancestorSig`);
              }
            }
          }
        }
      }
    }

    // Xiaohongshu keeps verified unsigned HTTP-200 + optional endpoints, excludes HTTP-406 signed datacenter endpoints, and ships runner.js
    const xhsCap = readJson('xiaohongshu.com/creator/capabilities/read_creator_analytics/capability.json');
    const xhsEndpoints = new Set(xhsCap.strategies.filter((s) => s.type === 'page_fetch').map((s) => s.endpoint));
    for (const ep of [
      '/api/galaxy/user/info',
      '/api/galaxy/creator/home/personal_info',
      '/api/galaxy/creator/select/topic/detail',
      '/api/galaxy/v2/creator/activity_center/list',
    ]) {
      assert.ok(xhsEndpoints.has(ep), `Missing XHS /api/galaxy endpoint: ${ep}`);
    }
    for (const blocked406 of [
      '/api/galaxy/v2/creator/datacenter/account/base',
      '/api/galaxy/creator/datacenter/note/analyze/list',
    ]) {
      assert.equal(xhsEndpoints.has(blocked406), false, `XHS capability.json must not declare HTTP-406 signed endpoint as raw page_fetch: ${blocked406}`);
    }
    const xhsDomStrat = xhsCap.strategies.find((s) => s.type === 'dom_extract');
    assert.equal(xhsDomStrat?.runner, 'runner.js');
    assert.equal(xhsDomStrat?.entry, 'readCreatorAnalytics');

    // WeChat MP preserves home_new_article_entry with zero regression and includes /misc in path_prefixes
    const mpSite = readJson('weixin.qq.com/mp/site.json');
    const mpHome = readJson('weixin.qq.com/mp/pages/canonical/mp_home.json');
    assert.ok(mpSite.path_prefixes.includes('/'));
    assert.ok(mpSite.path_prefixes.includes('/cgi-bin'));
    assert.ok(mpSite.path_prefixes.includes('/misc'));
    assert.equal(mpHome.locators.home_new_article_entry.status, 'verified');
    assert.ok(mpHome.locators.home_new_article_entry.fingerprint);
    assert.ok(mpHome.locators.account_anchor?.fingerprint);
    assert.ok(mpHome.locators.overview_panel?.fingerprint);
    assert.ok(mpHome.locators.recent_publish_list?.fingerprint);

    // Full repo validateSites: 0 errors, 0 warnings, 0 security violations
    const val = validateSites({ repoRoot: REPO_ROOT, sitesDir: SITES_DIR });
    assert.equal(val.ok, true, JSON.stringify(val.errors, null, 2));
    assert.equal(val.warnings.length, 0, JSON.stringify(val.warnings, null, 2));
    assert.equal(val.securityViolations.length, 0);
  });

  await t.test('enhanced isLikelyHashClass catches ByteDance 6-char mixed-case CSS-Modules hashes with zero false positives on semantic classes', () => {
    const byteDanceHashes = [
      'card-DIeeiS',
      'box-DIbwVi',
      'wrap-EdbKED',
      'item-YnxfqW',
      'row-pQJmjk',
      'video-card-sfaSzz',
      'containerWithWrapper-svkftD',
      'button-dhlUZE',
      'ai-navigation-vbIsTx',
      'form-container-MDtobK',
      'selectText-XSrMFZ',
      'modalWrapper-ohuHkf',
    ];
    for (const bad of byteDanceHashes) {
      assert.equal(isLikelyHashClass(bad), true, `Expected isLikelyHashClass("${bad}") === true`);
    }

    const legitimateClasses = [
      'semi-Button',
      'app-Header',
      'app-Footer',
      'app-Wrapper',
      'app-Container',
      'ui-Dialog',
      'ui-Select',
      'ui-NavBar',
      'ui-TopBar',
      'ui-isOpen',
      'ui-noWrap',
      'ui-userID',
      'ui-getURL',
      'ui-UIView',
      'ui-AIForm',
      'ui-btnBar',
      'ui-errMsg',
      'ui-mySync',
      'Post-Title',
      'douyin-creator-master-layout-sider',
      'douyin-creator-master-navigation-item',
      'byted-table-cell-head',
      'weui-desktop-data-overview',
      'weui-desktop-tab__nav_current',
      'd-tabs-header-linear-default',
      'home-card-wrapper',
      'classic-topics-container',
      'article-list_wrap',
    ];
    for (const good of legitimateClasses) {
      assert.equal(isLikelyHashClass(good), false, `Unexpected false positive on "${good}"`);
    }
  });

  await t.test('dom_radar resolves analytics locators cleanly across Shadow DOM (Channels) and light DOM (Douyin/XHS/Bilibili/MP)', () => {
    // 1. WeChat Channels statistic_post inside shadow:wujie-app
    const chStat = readJson('weixin.qq.com/channels/pages/canonical/statistic_post.json');
    const wCh = new Window({ url: 'https://channels.weixin.qq.com/platform/statistic/post', width: 1280, height: 800 });
    wCh.document.documentElement.lang = 'zh-CN';
    wCh.document.body.innerHTML = `<wujie-app id="wujie-stat"></wujie-app>`;
    const sr = wCh.document.getElementById('wujie-stat').attachShadow({ mode: 'open' });
    sr.innerHTML = `
      <div class="weui-desktop-tab weui-desktop-tab_title" id="tab-bar">
        <ul>
          <li class="weui-desktop-tab__nav">概览</li>
          <li class="weui-desktop-tab__nav weui-desktop-tab__nav_current" id="sv-tab">单篇视频</li>
        </ul>
      </div>
      <table class="ant-table-fixed" id="sv-table">
        <thead><tr><th role="columnheader">发布时间</th><th role="columnheader">完播率</th><th role="columnheader">平均播放时长</th></tr></thead>
        <tbody><tr class="ant-table-row ant-table-row-level-0" id="sv-row-1"><td>2026-12-14</td><td>45%</td><td>32s</td></tr></tbody>
      </table>
    `;
    for (const id of ['tab-bar', 'sv-tab', 'sv-table', 'sv-row-1']) {
      mockRect(sr.getElementById(id), { left: 100, top: 100, width: 300, height: 40 });
    }
    wCh.eval(RADAR_SRC);
    assert.equal(wCh.__gps.resolveLocator(chStat.locators.tab_bar).el.id, 'tab-bar');
    assert.equal(wCh.__gps.resolveLocator(chStat.locators.single_video_tab).el.id, 'sv-tab');
    assert.equal(wCh.__gps.resolveLocator(chStat.locators.single_video_table).el.id, 'sv-table');
    assert.equal(wCh.__gps.resolveLocator(chStat.locators.single_video_rows).el.id, 'sv-row-1');
    wCh.__gps.dispose();
    wCh.close();

    // 2. Douyin arithmetic_index (.byted-table-cell-head + 关键词 tab) & content_manage (hash-free video-card)
    const dyIdx = readJson('douyin.com/creator/pages/canonical/arithmetic_index.json');
    const dyCm = readJson('douyin.com/creator/pages/canonical/content_manage.json');
    const wDy = new Window({ url: 'https://creator.douyin.com/creator-micro/creator-count/arithmetic-index', width: 1280, height: 800 });
    wDy.document.documentElement.lang = 'zh-CN';
    wDy.document.body.innerHTML = `
      <span role="button" id="kw-tab">关键词</span>
      <div class="byted-table-cell byted-table-cell-head" id="col-name">热点名称</div>
      <article class="video-card-pQJmjk" id="work-1">Work Card</article>
    `;
    for (const id of ['kw-tab', 'col-name', 'work-1']) {
      mockRect(wDy.document.getElementById(id), { left: 100, top: 100, width: 160, height: 36 });
    }
    wDy.eval(RADAR_SRC);
    assert.equal(wDy.__gps.resolveLocator(dyIdx.locators.keyword_tab).el.id, 'kw-tab');
    assert.equal(wDy.__gps.resolveLocator(dyIdx.locators.hotspot_name_col_head).el.id, 'col-name');
    assert.equal(wDy.__gps.resolveLocator(dyCm.locators.work_item).el.id, 'work-1');
    wDy.__gps.dispose();
    wDy.close();

    // 3. WeChat MP appmsg_analysis (#js_mp_main_content, .weui-desktop-tab.content_tab_analysis, .weui-desktop-tag, .js_msg_trend_chart)
    const mpAna = readJson('weixin.qq.com/mp/pages/canonical/appmsg_analysis.json');
    const wMp = new Window({ url: 'https://mp.weixin.qq.com/misc/appmsganalysis', width: 1280, height: 800 });
    wMp.document.documentElement.lang = 'zh-CN';
    wMp.document.body.innerHTML = `
      <div id="js_mp_main_content" class="weui-desktop-layout__main">
        <h1 class="weui-desktop-block__title" id="ana-h1">内容分析</h1>
        <div class="weui-desktop-tab content_tab_analysis" id="ana-tabs"></div>
        <ul><li class="weui-desktop-tag" id="tag-search">搜一搜</li></ul>
        <div class="js_msg_trend_chart" id="trend-chart"></div>
      </div>
    `;
    for (const id of ['js_mp_main_content', 'ana-h1', 'ana-tabs', 'tag-search', 'trend-chart']) {
      mockRect(wMp.document.getElementById(id), { left: 100, top: 100, width: 200, height: 40 });
    }
    wMp.eval(RADAR_SRC);
    assert.equal(wMp.__gps.resolveLocator(mpAna.locators.report_panel).el.id, 'js_mp_main_content');
    assert.equal(wMp.__gps.resolveLocator(mpAna.locators.analysis_tabs).el.id, 'ana-tabs');
    assert.equal(wMp.__gps.resolveLocator(mpAna.locators.source_tag_search).el.id, 'tag-search');
    assert.equal(wMp.__gps.resolveLocator(mpAna.locators.source_chart).el.id, 'trend-chart');
    wMp.__gps.dispose();
    wMp.close();
  });
});
