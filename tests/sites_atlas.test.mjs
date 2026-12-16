import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { discoverAllSites, matchUrl } from '../core/matcher.mjs';
import { validateSites } from '../core/validator.mjs';
import { runCli } from '../core/cli.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SITES_DIR = path.join(REPO_ROOT, 'sites');

test('Complete 18-Domain / 26-Subapp Atlas Verification', async (t) => {
  await t.test('validates all 18 root domains, 26 subapps, 45 capabilities with synced url_patterns and non-empty GUIDE.md', () => {
    const val = validateSites({ repoRoot: REPO_ROOT, sitesDir: SITES_DIR });
    assert.equal(val.ok, true, JSON.stringify(val.errors, null, 2));
    assert.equal(val.securityViolations.length, 0);
    assert.equal(val.warnings.length, 0, JSON.stringify(val.warnings, null, 2));
    assert.equal(val.registry.summary.sites, 18);
    assert.equal(val.registry.summary.subapps, 26);
    assert.equal(val.registry.summary.capabilities, 45);

    const all = discoverAllSites(SITES_DIR);
    assert.equal(all.length, 26);
    for (const { dir, site } of all) {
      // Every page's site.json url_patterns must match its page file
      for (const pMeta of site.pages) {
        const pDoc = JSON.parse(fs.readFileSync(path.join(dir, pMeta.path), 'utf8'));
        const pageStrs = pDoc.url_patterns.map((p) => (typeof p === 'string' ? p : p.pattern));
        assert.deepEqual(pMeta.url_patterns, pageStrs, `url_patterns drift in ${site.id}/${pMeta.id}`);
      }
      // Every capability must have a non-empty GUIDE.md and existing runner.js if declared
      for (const cMeta of site.capabilities) {
        const capPath = path.join(dir, cMeta.path);
        const capDoc = JSON.parse(fs.readFileSync(capPath, 'utf8'));
        const guidePath = path.join(path.dirname(capPath), capDoc.guide || 'GUIDE.md');
        assert.ok(fs.existsSync(guidePath), `Missing GUIDE.md for ${site.id}/${cMeta.id}`);
        assert.ok(fs.readFileSync(guidePath, 'utf8').trim().length > 30);
        for (const s of capDoc.strategies || []) {
          if (s.runner) {
            const runnerPath = path.join(path.dirname(capPath), s.runner);
            assert.ok(fs.existsSync(runnerPath), `Missing runner ${s.runner} for ${site.id}/${cMeta.id}`);
          }
        }
      }
    }

    // Tier-1 CLI progressive disclosure truncates >10 root domains by default and supports --limit=20
    const defaultList = runCli(['list', '--sites-dir', SITES_DIR]);
    assert.equal(defaultList.exitCode, 0);
    assert.equal(defaultList.envelope.data.total, 18);
    assert.equal(defaultList.envelope.data.returned, 5);
    assert.match(defaultList.envelope.data.truncated_note, /\.\.\. 13 more/);

    const fullList = runCli(['list', '--sites-dir', SITES_DIR, '--limit', '20']);
    assert.equal(fullList.exitCode, 0);
    assert.equal(fullList.envelope.data.returned, 18);
    assert.equal(fullList.envelope.data.truncated_note, null);
  });

  await t.test('routes sample URLs across all 26 subapps with exact param extraction', () => {
    const routingCases = [
      ['https://fanqienovel.com/page/7123456', 'fanqienovel.com/reader', 'book_detail', { book_id: '7123456' }],
      ['https://fanqienovel.com/main/writer/publish-short/', 'fanqienovel.com/writer', 'publish_short', {}],
      ['https://sign.letsign.com/sign/ct_9981', 'letsign.com', 'contract_sign', { contract_id: 'ct_9981' }],
      ['https://www.douyin.com/search/ai', 'douyin.com/www', 'search_results', { keyword: 'ai' }],
      ['https://creator.douyin.com/creator-micro/content/upload', 'douyin.com/creator', 'upload_publish', {}],
      ['https://www.xiaohongshu.com/explore/65a1b2c3', 'xiaohongshu.com/www', 'note_detail', { note_id: '65a1b2c3' }],
      ['https://creator.xiaohongshu.com/publish/publish', 'xiaohongshu.com/creator', 'publish_note', {}],
      ['https://mp.weixin.qq.com/cgi-bin/appmsg?action=edit', 'weixin.qq.com/mp', 'article_editor', {}],
      ['https://channels.weixin.qq.com/platform/post/create', 'weixin.qq.com/channels', 'post_create', {}],
      ['https://mp.weixin.qq.com/s/xyz987', 'weixin.qq.com/article', 'article_detail', { article_id: 'xyz987' }],
      ['https://www.bilibili.com/video/BV1abc123', 'bilibili.com/www', 'video_detail', { bvid: 'BV1abc123' }],
      ['https://member.bilibili.com/platform/upload/video/frame', 'bilibili.com/member', 'video_upload', {}],
      ['https://flow.google.com/project/p-123', 'google.com/flow', 'project_canvas', { project_id: 'p-123' }],
      ['https://mail.google.com/mail/u/0/', 'google.com/mail', 'inbox_compose', { account_index: '0' }],
      ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube.com/www', 'watch_video', { video_id: 'dQw4w9WgXcQ' }],
      ['https://studio.youtube.com/channel/UC123/videos/upload', 'youtube.com/studio', 'channel_upload', { channel_id: 'UC123', tab: 'upload' }],
      ['https://studio.youtube.com/', 'youtube.com/studio', 'studio_home', {}],
      ['https://kdp.amazon.com/en_US/title-setup/kindle/D9981/content', 'amazon.com/kdp', 'title_setup', { draft_id: 'D9981' }],
      ['https://x.com/compose/post', 'x.com', 'compose_post', {}],
      ['https://studio.ximalaya.com/webCenter/upload', 'ximalaya.com', 'audio_upload', {}],
      ['https://www.zhihu.com/question/42001/answer/88002', 'zhihu.com', 'question_detail', { question_id: '42001', answer_id: '88002' }],
      ['https://xueqiu.com/S/AAPL', 'xueqiu.com', 'stock_detail', { symbol: 'AAPL' }],
      ['https://www.reddit.com/r/MachineLearning/comments/1abc2d/websitegps_release/', 'reddit.com', 'post_comments', { subreddit: 'MachineLearning', post_id: '1abc2d', slug: 'websitegps_release' }],
      ['https://github.com/octocat/hello-world/issues/42', 'github.com', 'issue_detail', { owner: 'octocat', repo: 'hello-world', issue_number: '42' }],
      ['https://www.v2ex.com/t/1042001', 'v2ex.com', 'topic_detail', { topic_id: '1042001' }],
      ['https://linux.do/t/topic/1776670', 'linux.do', 'topic_detail', { slug: 'topic', topic_id: '1776670' }],
      ['https://linux.do/latest', 'linux.do', 'forum_home', {}],
      // Tier 1 comment management & X engagement routes
      ['https://x.com/home', 'x.com', 'home_timeline', {}],
      ['https://x.com/notifications', 'x.com', 'notifications', {}],
      ['https://x.com/notifications/mentions', 'x.com', 'notifications', {}],
      ['https://x.com/example_dev/status/1900000000000000001', 'x.com', 'post_detail', { handle: 'example_dev', tweet_id: '1900000000000000001' }],
      ['https://creator.douyin.com/creator-micro/interactive/comment', 'douyin.com/creator', 'comment_manage', {}],
      ['https://www.xiaohongshu.com/notification', 'xiaohongshu.com/www', 'notifications', {}],
      ['https://member.bilibili.com/platform/comment/article', 'bilibili.com/member', 'comment_manage', {}],
      ['https://mp.weixin.qq.com/misc/appmsgcomment?action=list_latest_comment&lang=zh_CN', 'weixin.qq.com/mp', 'comment_manage', {}],
      ['https://mp.weixin.qq.com/cgi-bin/message?t=message/list&count=20&day=7', 'weixin.qq.com/mp', 'message_manage', {}],
      ['https://channels.weixin.qq.com/platform/comment', 'weixin.qq.com/channels', 'comment_manage', {}],
    ];

    for (const [url, expectedSite, expectedPage, expectedParams] of routingCases) {
      const m = matchUrl(url, { sitesDir: SITES_DIR });
      assert.equal(m.matched, true, `Failed to match ${url}`);
      assert.equal(m.site.id, expectedSite, `Wrong site for ${url}`);
      assert.equal(m.page?.id, expectedPage, `Wrong page for ${url}`);
      assert.deepEqual(m.page.params, expectedParams, `Wrong params for ${url}`);
    }

    // Negative routing & auth_redirect_hosts checks
    const ghSettings = matchUrl('https://github.com/settings/profile', { sitesDir: SITES_DIR });
    assert.equal(ghSettings.page, null, '/settings/profile must NOT match :owner/:repo');
    const ghOrgs = matchUrl('https://github.com/orgs/openai', { sitesDir: SITES_DIR });
    assert.equal(ghOrgs.page, null, '/orgs/openai must NOT match :owner/:repo');
    const ghRealRepo = matchUrl('https://github.com/octocat/hello-world', { sitesDir: SITES_DIR });
    assert.equal(ghRealRepo.page?.id, 'repo_overview');

    assert.equal(matchUrl('https://kdp.amazon.com/en_US/signin', { sitesDir: SITES_DIR }).authRedirect, true);
    assert.equal(matchUrl('https://x.com/i/flow/login', { sitesDir: SITES_DIR }).authRedirect, true);
    assert.equal(matchUrl('https://www.zhihu.com/signin', { sitesDir: SITES_DIR }).authRedirect, true);
    assert.equal(matchUrl('https://channels.weixin.qq.com/login.html', { sitesDir: SITES_DIR }).authRedirect, true);
  });

  await t.test('executes YouTube, Zhihu, Reddit, GitHub, and V2EX browser-native runners cleanly', () => {
    // 1. YouTube watch runner (page_state + stale SPA fallback + mismatch guard)
    const ytRunner = fs.readFileSync(path.join(SITES_DIR, 'youtube.com/www/capabilities/read_video_meta/runner.js'), 'utf8');
    const wy = new Window({ url: 'https://www.youtube.com/watch?v=vidNEW12345' });
    wy.ytInitialPlayerResponse = {
      videoDetails: { videoId: 'vidNEW12345', title: 'Browser Agents Guide', author: 'DevLab', shortDescription: 'Demo', lengthSeconds: '420', viewCount: '15000' },
    };
    wy.eval(ytRunner);
    const ytOk = wy.__gpsRunners['youtube.com/www/read_video_meta'].readVideoMeta();
    assert.equal(ytOk.ok, true);
    assert.equal(ytOk.strategy_used, 'page_state');
    assert.equal(ytOk.data.duration_seconds, 420);
    assert.equal(ytOk.data.views, 15000);
    wy.close();

    const wyStale = new Window({ url: 'https://www.youtube.com/watch?v=vidNEW12345' });
    wyStale.ytInitialPlayerResponse = { videoDetails: { videoId: 'vidOLD00000', title: 'Stale Video' } };
    wyStale.document.body.innerHTML = '<ytd-watch-metadata><h1><yt-formatted-string>Fresh SPA Title</yt-formatted-string></h1><ytd-channel-name><a>FreshChan</a></ytd-channel-name></ytd-watch-metadata>';
    wyStale.eval(ytRunner);
    const ytFallback = wyStale.__gpsRunners['youtube.com/www/read_video_meta'].readVideoMeta();
    assert.equal(ytFallback.ok, true);
    assert.equal(ytFallback.strategy_used, 'dom_extract');
    assert.deepEqual(Array.from(ytFallback.fell_back_from), ['page_state']);
    assert.equal(ytFallback.data.title, 'Fresh SPA Title');
    wyStale.close();

    // 2. Zhihu question + zhuanlan runner (excludes QuestionHeader-detail)
    const zhRunner = fs.readFileSync(path.join(SITES_DIR, 'zhihu.com/capabilities/read_question_or_article/runner.js'), 'utf8');
    const wz = new Window({ url: 'https://www.zhihu.com/question/101' });
    wz.document.body.innerHTML = `
      <h1 class="QuestionHeader-title">How does DOM Radar work?</h1>
      <div class="QuestionHeader-detail"><div class="RichContent-inner"><p>Question prompt text</p></div></div>
      <div class="AnswerItem"><div class="RichContent-inner"><p>Para 1</p><p>Para 2</p></div></div>`;
    wz.eval(zhRunner);
    const zhRes = wz.__gpsRunners['zhihu.com/read_question_or_article'].readZhihuContent();
    assert.equal(zhRes.ok, true);
    assert.equal(zhRes.data.kind, 'question');
    assert.equal(zhRes.data.items.length, 1);
    assert.equal(zhRes.data.items[0], 'Para 1\nPara 2');
    wz.close();

    const wzArt = new Window({ url: 'https://zhuanlan.zhihu.com/p/778899' });
    wzArt.document.body.innerHTML = '<h1 class="Post-Title">Zhuanlan Deep Dive</h1><div class="Post-RichTextContainer"><p>Intro</p><pre>code()</pre></div>';
    wzArt.eval(zhRunner);
    const zhArtRes = wzArt.__gpsRunners['zhihu.com/read_question_or_article'].readZhihuContent();
    assert.equal(zhArtRes.ok, true);
    assert.equal(zhArtRes.data.kind, 'article');
    assert.equal(zhArtRes.data.items[0], 'Intro\ncode()');
    wzArt.close();

    // 3. Reddit thread DOM runner
    const rdRunner = fs.readFileSync(path.join(SITES_DIR, 'reddit.com/capabilities/read_thread/runner.js'), 'utf8');
    const wr = new Window({ url: 'https://www.reddit.com/r/LocalLLaMA/comments/abc12/test/' });
    wr.document.body.innerHTML = '<shreddit-post post-title="Self-Healing Locators" subreddit-name="LocalLLaMA"><div slot="text-body">Post body</div></shreddit-post><shreddit-comment><div slot="comment">Great architecture!</div></shreddit-comment>';
    wr.eval(rdRunner);
    const rdRes = wr.__gpsRunners['reddit.com/read_thread'].readThreadFromDom({ subreddit: 'LocalLLaMA', post_id: 'abc12' });
    assert.equal(rdRes.ok, true);
    assert.equal(rdRes.data.title, 'Self-Healing Locators');
    assert.deepEqual(Array.from(rdRes.data.comments), ['Great architecture!']);
    wr.close();

    // 4. GitHub repo runner (happy path, Primer React topics + org-transfer redirect, and empty 404 DOM)
    const ghRunner = fs.readFileSync(path.join(SITES_DIR, 'github.com/capabilities/read_repo_meta/runner.js'), 'utf8');
    const wg = new Window({ url: 'https://github.com/octocat/hello-world' });
    wg.document.body.innerHTML = '<span id="repo-stars-counter-star" title="12,345">12.3k</span><span id="repo-network-counter" title="1,200">1.2k</span><div class="BorderGrid-cell"><p class="f4">Sample repo</p></div><a class="topic-tag">agents</a><a href="/topics/browser-automation">browser-automation</a>';
    wg.eval(ghRunner);
    const ghRes = wg.__gpsRunners['github.com/read_repo_meta'].readRepoMeta({ owner: 'octocat', repo: 'hello-world' });
    assert.equal(ghRes.ok, true);
    assert.equal(ghRes.data.stars, '12,345');
    assert.deepEqual(Array.from(ghRes.data.topics), ['agents', 'browser-automation']);
    wg.close();

    const wgRedirect = new Window({ url: 'https://github.com/react/react' });
    wgRedirect.document.body.innerHTML = '<strong itemprop="name"><a href="/react/react">react</a></strong><span id="repo-stars-counter-star">253k</span><section><h2>About</h2><p>The library for web and native user interfaces.</p></section><a href="/topics/ui">ui</a>';
    wgRedirect.eval(ghRunner);
    const ghRedir = wgRedirect.__gpsRunners['github.com/read_repo_meta'].readRepoMeta({ owner: 'facebook', repo: 'react' });
    assert.equal(ghRedir.ok, true);
    assert.equal(ghRedir.data.full_name, 'react/react');
    assert.equal(ghRedir.data.redirected_from, 'facebook/react');
    assert.equal(ghRedir.data.description, 'The library for web and native user interfaces.');
    assert.deepEqual(Array.from(ghRedir.data.topics), ['ui']);
    const ghWrongRepo = wgRedirect.__gpsRunners['github.com/read_repo_meta'].readRepoMeta({ owner: 'nodejs', repo: 'node' });
    assert.equal(ghWrongRepo.ok, false);
    assert.equal(ghWrongRepo.error.code, 'EMPTY_RESULT');
    wgRedirect.close();

    const wg404 = new Window({ url: 'https://github.com/octocat/missing' });
    wg404.document.body.innerHTML = '<main><h1>404 Not Found</h1></main>';
    wg404.eval(ghRunner);
    const ghEmpty = wg404.__gpsRunners['github.com/read_repo_meta'].readRepoMeta({ owner: 'octocat', repo: 'missing' });
    assert.equal(ghEmpty.ok, false);
    assert.equal(ghEmpty.error.code, 'EMPTY_RESULT');
    wg404.close();

    // 5. V2EX topic runner
    const v2Runner = fs.readFileSync(path.join(SITES_DIR, 'v2ex.com/capabilities/read_topic/runner.js'), 'utf8');
    const wv = new Window({ url: 'https://www.v2ex.com/t/999' });
    wv.document.body.innerHTML = '<div class="header"><h1>WebsiteGPS Launch</h1></div><div class="topic_content">Details here</div><div class="reply_content">Nice work!</div>';
    wv.eval(v2Runner);
    const v2Res = wv.__gpsRunners['v2ex.com/read_topic'].readTopic({ topic_id: '999' });
    assert.equal(v2Res.ok, true);
    assert.equal(v2Res.data.title, 'WebsiteGPS Launch');
    assert.deepEqual(Array.from(v2Res.data.replies), ['Nice work!']);
    wv.close();
  });
});
