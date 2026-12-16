import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { matchUrl } from '../core/matcher.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SITES_DIR = path.join(REPO_ROOT, 'sites');
const RADAR_SRC = fs.readFileSync(path.join(REPO_ROOT, 'core', 'dom_radar.js'), 'utf8');

test('Multi-App Creator Maps (WeChat 3-App, XHS Creator Bridge, Bilibili, Google Flow/Mail)', async (t) => {
  await t.test('routes same-host path splits (mp.weixin.qq.com /cgi-bin vs /s), secondary domains (labs.google), and auth redirects', () => {
    const mpEdit = matchUrl('https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit&action=edit&appmsgid=500123', { sitesDir: SITES_DIR });
    assert.equal(mpEdit.site.id, 'weixin.qq.com/mp');
    assert.equal(mpEdit.page.id, 'article_editor');
    assert.equal(mpEdit.page.params.appmsgid, '500123');

    const mpNewDraft = matchUrl('https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2&action=edit&isNew=1', { sitesDir: SITES_DIR });
    assert.equal(mpNewDraft.site.id, 'weixin.qq.com/mp');
    assert.equal(mpNewDraft.page.id, 'article_editor');

    const wxArticle = matchUrl('https://mp.weixin.qq.com/s/AbCdEf12345', { sitesDir: SITES_DIR });
    assert.equal(wxArticle.site.id, 'weixin.qq.com/article');
    assert.equal(wxArticle.page.id, 'article_detail');
    assert.equal(wxArticle.page.params.article_id, 'AbCdEf12345');

    const wxChannels = matchUrl('https://channels.weixin.qq.com/platform/post/finderNewLifeCreate', { sitesDir: SITES_DIR });
    assert.equal(wxChannels.site.id, 'weixin.qq.com/channels');
    assert.equal(wxChannels.page.id, 'post_create');
    assert.equal(wxChannels.page.root_hint, 'shadow:wujie-app');

    const flowLabs = matchUrl('https://labs.google/fx/zh/tools/flow/project/proj-998/edit/ed-7', { sitesDir: SITES_DIR });
    assert.equal(flowLabs.site.id, 'google.com/flow');
    assert.equal(flowLabs.page.id, 'asset_edit');
    assert.equal(flowLabs.page.params.project_id, 'proj-998');
    assert.equal(flowLabs.page.params.edit_id, 'ed-7');

    const gmail = matchUrl('https://mail.google.com/mail/u/2/', { sitesDir: SITES_DIR });
    assert.equal(gmail.site.id, 'google.com/mail');
    assert.equal(gmail.page.id, 'inbox_compose');
    assert.equal(gmail.page.params.account_index, '2');

    const googleAuth = matchUrl('https://accounts.google.com/v3/signin/identifier', { sitesDir: SITES_DIR });
    assert.equal(googleAuth.authRedirect, true);
    assert.ok(googleAuth.affectedSites.includes('google.com/flow'));
    assert.ok(googleAuth.affectedSites.includes('google.com/mail'));

    const biliApex = matchUrl('https://bilibili.com/video/BV1xx411c7mD', { sitesDir: SITES_DIR });
    assert.equal(biliApex.site.id, 'bilibili.com/www');
    assert.equal(biliApex.page.params.bvid, 'BV1xx411c7mD');
  });

  await t.test('penetrates wujie-app open shadowRoot on weixin.qq.com/channels via dom_radar.js', () => {
    const matched = matchUrl('https://channels.weixin.qq.com/platform/post/create', { sitesDir: SITES_DIR });
    const w = new Window({ url: 'https://channels.weixin.qq.com/platform/post/create', width: 1280, height: 800 });
    w.document.documentElement.lang = 'zh-CN';
    w.document.body.innerHTML = '<wujie-app id="channels-app"></wujie-app>';
    const sr = w.document.querySelector('wujie-app').attachShadow({ mode: 'open' });
    sr.innerHTML = `
      <main>
        <div class="finder-avatar">Creator</div>
        <input placeholder="输入短标题" />
        <div contenteditable="true" class="input-editor"></div>
        <div class="form-btns">
          <button class="weui-desktop-btn">保存草稿</button>
        </div>
      </main>`;
    w.eval(RADAR_SRC);

    const audit = w.__gps.audit(
      {
        channels_avatar: matched.page.locators.channels_avatar,
        short_title_input: matched.page.locators.short_title_input,
        save_draft_btn: matched.page.locators.save_draft_btn,
      },
      { selfHeal: false }
    );
    assert.equal(audit.results.channels_avatar.status, 'ok');
    assert.equal(audit.results.short_title_input.status, 'ok');
    assert.equal(audit.results.save_draft_btn.status, 'ok');
    w.close();
  });

  await t.test('executes xiaohongshu.com/creator page_bridge (Pinia auth + closed-shadow host + TipTap topics) and xueqiu quote runner', async () => {
    const runnerSrc = fs.readFileSync(
      path.join(SITES_DIR, 'xiaohongshu.com/creator/capabilities/publish_note/runner.js'),
      'utf8'
    );

    // 1. Logged-in Pinia store + <xhs-publish-btn> host + TipTap topics
    const w1 = new Window({ url: 'https://creator.xiaohongshu.com/publish/publish' });
    w1.document.body.innerHTML = `
      <div id="app"></div>
      <input class="d-text" placeholder="填写标题会有更多赞哦" />
      <div class="tiptap ProseMirror" contenteditable="true"><a class="tiptap-topic">#WebsiteGPS</a></div>
      <xhs-publish-btn></xhs-publish-btn>`;
    w1.document.querySelector('#app').__vue_app__ = {
      config: {
        globalProperties: {
          $pinia: {
            _s: new Map([['user', { loggedIn: true }]]),
          },
        },
      },
    };
    w1.eval(runnerSrc);
    const res1 = w1.__gpsRunners['xiaohongshu.com/creator/publish_note'].probeCreatorBridge();
    assert.equal(res1.ok, true);
    assert.equal(res1.strategy_used, 'page_bridge');
    assert.equal(res1.data.has_pinia, true);
    assert.equal(res1.data.has_closed_publish_host, true);
    assert.equal(res1.data.tiptap_topic_count, 1);
    assert.deepStrictEqual(Array.from(res1.data.tiptap_topics), ['#WebsiteGPS']);
    w1.close();

    // 2. Logged-out Pinia user store -> AUTH_REQUIRED
    const w2 = new Window({ url: 'https://creator.xiaohongshu.com/publish/publish' });
    w2.document.body.innerHTML = '<div id="app"></div>';
    w2.document.querySelector('#app').__vue_app__ = {
      config: {
        globalProperties: {
          $pinia: {
            _s: new Map([['user', { loggedIn: false }]]),
          },
        },
      },
    };
    w2.eval(runnerSrc);
    const res2 = w2.__gpsRunners['xiaohongshu.com/creator/publish_note'].probeCreatorBridge();
    assert.equal(res2.ok, false);
    assert.equal(res2.error.code, 'AUTH_REQUIRED');
    w2.close();

    // 3. Unmounted editor surface -> honest EMPTY_RESULT
    const w3 = new Window({ url: 'https://creator.xiaohongshu.com/publish/publish' });
    w3.document.body.innerHTML = '<div id="app"></div>';
    w3.eval(runnerSrc);
    const res3 = w3.__gpsRunners['xiaohongshu.com/creator/publish_note'].probeCreatorBridge();
    assert.equal(res3.ok, false);
    assert.equal(res3.error.code, 'EMPTY_RESULT');
    w3.close();

    // 4. Xueqiu stock quote runner (page_fetch + DOM fallback)
    const xqRunner = fs.readFileSync(
      path.join(SITES_DIR, 'xueqiu.com/capabilities/read_stock_quote/runner.js'),
      'utf8'
    );
    const w4 = new Window({ url: 'https://xueqiu.com/S/SH600519' });
    w4.fetch = async () => ({
      ok: true,
      json: async () => ({
        data: { items: [{ quote: { symbol: 'SH600519', name: '贵州茅台', current: 1520.5, percent: 1.25 }, market: { status: '交易中' } }] },
      }),
    });
    w4.eval(xqRunner);
    const xqRes = await w4.__gpsRunners['xueqiu.com/read_stock_quote'].readStockQuote({ symbol: 'SH600519' });
    assert.equal(xqRes.ok, true);
    assert.equal(xqRes.strategy_used, 'page_fetch');
    assert.equal(xqRes.data.name, '贵州茅台');
    assert.equal(xqRes.data.price, '1520.5');
    w4.close();
  });

  await t.test('executes weixin article and bilibili read_video runners with SPA stale-state protection', () => {
    const wxRunner = fs.readFileSync(
      path.join(SITES_DIR, 'weixin.qq.com/article/capabilities/read_article/runner.js'),
      'utf8'
    );
    const w1 = new Window({ url: 'https://mp.weixin.qq.com/s/test123' });
    w1.document.body.innerHTML = `
      <h1 id="activity-name">  Zero-Token Web Maps  </h1>
      <a id="js_name">Tech Digest</a>
      <em id="publish_time">2026-12-14</em>
      <div id="js_content"><p>Line one.</p><p>Line two.</p></div>`;
    w1.eval(wxRunner);
    const art = w1.__gpsRunners['weixin.qq.com/article/read_article'].readArticle();
    assert.equal(art.ok, true);
    assert.equal(art.data.title, 'Zero-Token Web Maps');
    assert.equal(art.data.account, 'Tech Digest');
    assert.equal(art.data.content, 'Line one.\nLine two.');
    w1.close();

    // WeChat verification wall returns SECURITY_BLOCK
    const wVerify = new Window({ url: 'https://mp.weixin.qq.com/s/blocked' });
    wVerify.document.body.innerHTML = '<div id="js_verify"><h2 class="weui-msg__title">环境异常，请完成验证</h2></div>';
    wVerify.eval(wxRunner);
    const blockedArt = wVerify.__gpsRunners['weixin.qq.com/article/read_article'].readArticle();
    assert.equal(blockedArt.ok, false);
    assert.equal(blockedArt.error.code, 'SECURITY_BLOCK');
    wVerify.close();

    // WeChat MP .weui-desktop-tips detected by probeFloatingFeedback() when configured with mp/site.json dom_hints
    const mpSite = JSON.parse(fs.readFileSync(path.join(SITES_DIR, 'weixin.qq.com/mp/site.json'), 'utf8'));
    const wMp = new Window({ url: 'https://mp.weixin.qq.com/cgi-bin/appmsg?action=edit' });
    wMp.document.body.innerHTML = '<div class="weui-desktop-tips">已保存为草稿</div>';
    wMp.eval(RADAR_SRC);
    wMp.__gps.configure(mpSite.dom_hints);
    const fb = wMp.__gps.probeFloatingFeedback();
    assert.ok(fb.items.some((it) => it.text.includes('已保存为草稿')));
    wMp.close();

    const biliRunner = fs.readFileSync(
      path.join(SITES_DIR, 'bilibili.com/www/capabilities/read_video/runner.js'),
      'utf8'
    );
    const w2 = new Window({ url: 'https://www.bilibili.com/video/BV1NEW' });
    w2.__INITIAL_STATE__ = {
      videoData: { bvid: 'BV1OLD', title: 'Stale Video', owner: { name: 'OldUP' }, stat: { view: 99, like: 10 } },
    };
    w2.document.body.innerHTML = '<h1 class="video-title">Fresh DOM Video</h1><a class="up-name">FreshUP</a>';
    w2.eval(biliRunner);
    // Even without explicit args.bvid, runner derives BV1NEW from location.pathname and refuses stale BV1OLD
    const biliRes = w2.__gpsRunners['bilibili.com/www/read_video'].readVideo();
    assert.equal(biliRes.ok, true);
    assert.equal(biliRes.strategy_used, 'dom_extract');
    assert.deepEqual(Array.from(biliRes.fell_back_from), ['page_state']);
    assert.equal(biliRes.data.title, 'Fresh DOM Video');
    w2.close();
  });
});
