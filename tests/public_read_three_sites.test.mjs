import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';

import { scanContentSecurity, isLikelyHashClass } from '../core/validator.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const SITES_DIR = path.join(REPO_ROOT, 'sites');
const CLI_PATH = path.join(REPO_ROOT, 'core', 'cli.mjs');
const DOM_RADAR_SRC = fs.readFileSync(path.join(REPO_ROOT, 'core', 'dom_radar.js'), 'utf8');

function readJson(relFromSites) {
  return JSON.parse(fs.readFileSync(path.join(SITES_DIR, relFromSites), 'utf8'));
}

function runCli(args) {
  const res = spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  return {
    exitCode: res.status,
    stdout: res.stdout,
    stderr: res.stderr,
    envelope: res.stdout ? JSON.parse(res.stdout) : null,
  };
}

function runInDom(html, url, scripts = []) {
  const win = new Window({ url });
  win.document.write(html);
  const ctx = vm.createContext(win);
  vm.runInContext(DOM_RADAR_SRC, ctx);
  for (const src of scripts) {
    vm.runInContext(src, ctx);
  }
  return { win, ctx };
}

test('Public Content Read Sites · douyin.com/www, xiaohongshu.com/www, weixin.qq.com/article Verified (27/33)', async (t) => {
  await t.test('routes all 3 public read surfaces via CLI match --compact without creator-console collisions', () => {
    const cases = [
      ['https://www.douyin.com/search/%E4%BA%BA%E5%B7%A5%E6%99%BA%E8%83%BD', 'douyin.com/www', 'search_results'],
      ['https://www.douyin.com/search/%E4%BA%BA%E5%B7%A5%E6%99%BA%E8%83%BD?type=video', 'douyin.com/www', 'search_results'],
      ['https://www.douyin.com/video/7718682730216590628', 'douyin.com/www', 'video_detail'],
      ['https://www.xiaohongshu.com/search_result?keyword=AI', 'xiaohongshu.com/www', 'search_result'],
      ['https://www.xiaohongshu.com/explore/6b1fd70d000000000401beea?xsec_token=demo', 'xiaohongshu.com/www', 'note_detail'],
      ['https://mp.weixin.qq.com/s/HtG2MKX-UmtgPpB2FRy9zQ', 'weixin.qq.com/article', 'article_detail'],
      ['https://mp.weixin.qq.com/s?__biz=MzA1&mid=265&idx=1&sn=abcd', 'weixin.qq.com/article', 'article_detail'],
      // Non-regression: creator backend remains isolated from public article surface
      ['https://mp.weixin.qq.com/cgi-bin/home?t=home/index', 'weixin.qq.com/mp', 'mp_home'],
    ];
    for (const [url, expectedSite, expectedPage] of cases) {
      const cli = runCli(['match', '--compact', url, '--sites-dir', SITES_DIR]);
      assert.equal(cli.exitCode, 0, `Expected exit 0 for ${url}, got ${cli.exitCode}: ${cli.stdout}`);
      assert.equal(cli.envelope.data.site.id, expectedSite, `Wrong site.id for ${url}`);
      assert.equal(cli.envelope.data.page.id, expectedPage, `Wrong page.id for ${url}`);
    }
  });

  await t.test('all 3 public read capabilities and 5 pages are verified with 21 sanitized live fingerprints, 0 security/hash warnings, and 27/33 registry verified', () => {
    const registry = readJson('registry.json');
    const allCaps = registry.tiers.capabilities;
    const verifiedCaps = allCaps.filter((c) => c.status === 'verified');
    assert.ok(allCaps.length >= 33, 'Expected at least 33 capabilities in sites/registry.json');
    assert.ok(verifiedCaps.length >= 27, 'Expected at least 27 verified capabilities in sites/registry.json');

    const targetCaps = [
      ['douyin.com/www', 'search_videos'],
      ['xiaohongshu.com/www', 'read_note'],
      ['weixin.qq.com/article', 'read_article'],
    ];
    for (const [siteId, capId] of targetCaps) {
      const regEntry = allCaps.find((c) => c.site_id === siteId && c.id === capId);
      assert.equal(regEntry?.status, 'verified', `Expected ${siteId}#${capId} verified in registry`);
      const siteDoc = readJson(`${siteId}/site.json`);
      assert.equal(siteDoc.status, 'verified');
      const capDoc = readJson(`${siteId}/capabilities/${capId}/capability.json`);
      assert.equal(capDoc.status, 'verified');
      assert.equal(capDoc.annotations.readOnlyHint, true);
      assert.equal(capDoc.annotations.consequentialHint, false);
      assert.equal(capDoc.annotations.untrustedContentHint, true);
    }

    const pageFiles = [
      'douyin.com/www/pages/parameterized/search_results.json',
      'douyin.com/www/pages/parameterized/video_detail.json',
      'xiaohongshu.com/www/pages/canonical/search_result.json',
      'xiaohongshu.com/www/pages/parameterized/note_detail.json',
      'weixin.qq.com/article/pages/parameterized/article_detail.json',
    ];
    let fpCount = 0;
    for (const rel of pageFiles) {
      const raw = fs.readFileSync(path.join(SITES_DIR, rel), 'utf8');
      assert.deepEqual(scanContentSecurity(raw, rel), [], `Security violation in ${rel}`);
      const page = JSON.parse(raw);
      assert.equal(page.status, 'verified', `Expected ${rel} verified`);
      for (const [locName, loc] of Object.entries(page.locators || {})) {
        assert.equal(loc.status, 'verified', `Expected ${rel}#${locName} verified`);
        assert.ok(loc.fingerprint && typeof loc.fingerprint === 'object', `Missing fingerprint on ${rel}#${locName}`);
        fpCount++;
        for (const cls of loc.fingerprint.semanticClasses || []) {
          assert.equal(isLikelyHashClass(cls), false, `Hash class ${cls} found on ${rel}#${locName}`);
        }
        for (const anc of loc.fingerprint.ancestorSig || []) {
          for (const cls of anc.semanticClasses || []) {
            assert.equal(isLikelyHashClass(cls), false, `Ancestor hash class ${cls} found on ${rel}#${locName}`);
          }
        }
      }
    }
    assert.equal(fpCount, 21, 'Expected 21 live-captured sanitized fingerprints across the 5 verified pages');
  });

  await t.test('douyin.com/www runner extracts both General masonry (waterfall_item_* with split @) and Video tab (scroll-list li)', () => {
    const runnerSrc = fs.readFileSync(
      path.join(SITES_DIR, 'douyin.com', 'www', 'capabilities', 'search_videos', 'runner.js'),
      'utf8'
    );

    // 1. General tab masonry layout (including live "相关搜索" non-video widget that must be skipped)
    const masonryHtml = `<!doctype html><html><body>
      <div id="waterFallScrollContainer">
        <div id="waterfall_item_7718682730216590628">
          <span>03:16</span><span>1.2万</span>
          <div>Demo AI workflow overview #AI</div>
          <span>@</span><span>TechCreator</span><span>· 1天前</span>
        </div>
        <div id="waterfall_item_7577602993593783616">
          <div><h2>相关搜索</h2><span>ai猫咪搞笑剧情合集</span><span>ai猫咪短剧</span></div>
        </div>
      </div>
    </body></html>`;
    const r1 = runInDom(masonryHtml, 'https://www.douyin.com/search/AI', [runnerSrc]);
    const res1 = vm.runInContext(`window.__gpsRunners['douyin.com/www/search_videos'].extractSearchCards({ keyword: 'AI', limit: 5 })`, r1.ctx);
    assert.equal(res1.ok, true);
    assert.equal(res1.data.items.length, 1, 'must skip non-video 相关搜索 waterfall widget');
    assert.equal(res1.data.items[0].href, '/video/7718682730216590628');
    assert.equal(res1.data.items[0].author, 'TechCreator');
    assert.equal(res1.data.items[0].likes, 12000);
    assert.equal(res1.data.items[0].duration, '03:16');
    assert.match(res1.data.items[0].title, /Demo AI workflow/);

    // 1b. video_detail video_author locator skips avatar anchor with <img> and selects nickname anchor
    const videoDetailPage = readJson('douyin.com/www/pages/parameterized/video_detail.json');
    const detailHtml = `<!doctype html><html><body>
      <div data-e2e="user-info">
        <a href="//www.douyin.com/user/demo" class="ALink-a"><img src="avatar.jpg" alt="" /></a>
        <a href="//www.douyin.com/user/demo" class="ALink-a"><span>DemoCreator</span></a>
      </div>
    </body></html>`;
    const rDetail = runInDom(detailHtml, 'https://www.douyin.com/video/7718682730216590628');
    const authorSel = videoDetailPage.locators.video_author.primary.selector;
    const authorMatch = vm.runInContext(`document.querySelector(${JSON.stringify(authorSel)})?.textContent?.trim()`, rDetail.ctx);
    assert.equal(authorMatch, 'DemoCreator');

    // 2. Video tab list layout with protocol-relative href
    const listHtml = `<!doctype html><html><body>
      <ul data-e2e="scroll-list">
        <li>
          <a href="//www.douyin.com/video/7718805562038125888">
            <span>02:45</span><span>21</span><div>Weekly AI recap</div><span>@DigestBot</span>
          </a>
        </li>
      </ul>
    </body></html>`;
    const r2 = runInDom(listHtml, 'https://www.douyin.com/search/AI?type=video', [runnerSrc]);
    const res2 = vm.runInContext(`window.__gpsRunners['douyin.com/www/search_videos'].extractSearchCards({ keyword: 'AI', limit: 5 })`, r2.ctx);
    assert.equal(res2.ok, true);
    assert.equal(res2.data.items[0].href, 'https://www.douyin.com/video/7718805562038125888');
    assert.equal(res2.data.items[0].author, 'DigestBot');
    assert.equal(res2.data.items[0].likes, 21);

    // 3. Captcha wall emits SECURITY_BLOCK without bypass
    const capHtml = `<!doctype html><html><body><div id="captcha_container"></div></body></html>`;
    const r3 = runInDom(capHtml, 'https://www.douyin.com/search/AI', [runnerSrc]);
    const res3 = vm.runInContext(`window.__gpsRunners['douyin.com/www/search_videos'].extractSearchCards({ keyword: 'AI' })`, r3.ctx);
    assert.equal(res3.ok, false);
    assert.equal(res3.error.code, 'SECURITY_BLOCK');
  });

  await t.test('xiaohongshu.com/www scopes #noteContainer away from background #exploreFeeds and extracts tags in DOM fallback', () => {
    const runnerSrc = fs.readFileSync(
      path.join(SITES_DIR, 'xiaohongshu.com', 'www', 'capabilities', 'read_note', 'runner.js'),
      'utf8'
    );
    const notePage = readJson('xiaohongshu.com/www/pages/parameterized/note_detail.json');

    const html = `<!doctype html><html><body>
      <div id="exploreFeeds">
        <section class="note-item"><div class="author-wrapper"><a href="/user/bg">BackgroundAuthor</a></div></section>
      </div>
      <div id="noteContainer">
        <div class="author-wrapper">
          <div class="info">
            <a href="/user/real"><span class="username">RealNoteAuthor</span></a>
          </div>
        </div>
        <h1 id="detail-title">Real Note Title</h1>
        <div id="detail-desc">Body text with details</div>
        <div class="bottom-container"><span class="date">2026-12-14</span></div>
        <a id="hash-tag" class="tag" href="/search_result">#AI</a>
        <a id="hash-tag" class="tag" href="/search_result">#Agent</a>
      </div>
    </body></html>`;
    const { ctx } = runInDom(html, 'https://www.xiaohongshu.com/explore/abc123?xsec_token=demo', [runnerSrc]);
    const audit = vm.runInContext(`window.__gps.audit(${JSON.stringify(notePage.locators)}, { selfHeal: false })`, ctx);
    assert.equal(audit.summary.broken, 0);
    assert.equal(audit.results.author_link.matches_count, 1, 'author_link must ignore background #exploreFeeds');

    const domRes = vm.runInContext(`window.__gpsRunners['xiaohongshu.com/www/read_note'].readNoteFromDom({ note_id: 'abc123' })`, ctx);
    assert.equal(domRes.ok, true);
    assert.equal(domRes.data.author, 'RealNoteAuthor');
    assert.deepEqual(Array.from(domRes.data.tags), ['AI', 'Agent']);
  });

  await t.test('weixin.qq.com/article extracts title, account, publish_time, content and blocks verification wall', () => {
    const runnerSrc = fs.readFileSync(
      path.join(SITES_DIR, 'weixin.qq.com', 'article', 'capabilities', 'read_article', 'runner.js'),
      'utf8'
    );
    const artPage = readJson('weixin.qq.com/article/pages/parameterized/article_detail.json');

    const html = `<!doctype html><html><body>
      <h1 id="activity-name" class="rich_media_title">Sample Public Article</h1>
      <a id="js_name" role="button">Official Demo</a>
      <em id="publish_time" class="rich_media_meta">2026年12月14日 20:00</em>
      <div id="js_content"><p>First paragraph.</p><p>Second paragraph.</p></div>
    </body></html>`;
    const { ctx } = runInDom(html, 'https://mp.weixin.qq.com/s/demo123', [runnerSrc]);
    const audit = vm.runInContext(`window.__gps.audit(${JSON.stringify(artPage.locators)}, { selfHeal: false })`, ctx);
    assert.equal(audit.summary.total, 4);
    assert.equal(audit.summary.broken, 0);

    const res = vm.runInContext(`window.__gpsRunners['weixin.qq.com/article/read_article'].readArticle()`, ctx);
    assert.equal(res.ok, true);
    assert.equal(res.data.title, 'Sample Public Article');
    assert.equal(res.data.account, 'Official Demo');
    assert.equal(res.data.publish_time, '2026年12月14日 20:00');
    assert.equal(res.data.content, 'First paragraph.\nSecond paragraph.');

    const wallHtml = `<!doctype html><html><body><div id="js_verify">环境异常，请完成验证</div></body></html>`;
    const wall = runInDom(wallHtml, 'https://mp.weixin.qq.com/s/demo123', [runnerSrc]);
    const wallRes = vm.runInContext(`window.__gpsRunners['weixin.qq.com/article/read_article'].readArticle()`, wall.ctx);
    assert.equal(wallRes.ok, false);
    assert.equal(wallRes.error.code, 'SECURITY_BLOCK');
  });
});
