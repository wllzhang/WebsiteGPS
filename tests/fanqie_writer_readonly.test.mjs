import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { matchUrl } from '../core/matcher.mjs';
import { buildSkillBundle } from '../scripts/build-skill-bundle.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SITES_DIR = path.join(REPO_ROOT, 'sites');

const HOT_RUNNER_SRC = fs.readFileSync(
  path.join(SITES_DIR, 'fanqienovel.com/writer/capabilities/read_hot_stories/runner.js'),
  'utf8'
);
const ANALYTICS_RUNNER_SRC = fs.readFileSync(
  path.join(SITES_DIR, 'fanqienovel.com/writer/capabilities/read_writer_analytics/runner.js'),
  'utf8'
);

test('Wave 1A · Fanqie Writer Read-Only Capabilities & Zero-Bloat Skill Bundle', async (t) => {
  await t.test('routes Fanqie writer read-only URLs to verified pages', () => {
    const m1 = matchUrl('https://fanqienovel.com/main/writer/inspiration?type=3', { sitesDir: SITES_DIR });
    assert.equal(m1.matched, true);
    assert.equal(m1.site.id, 'fanqienovel.com/writer');
    assert.equal(m1.page.id, 'inspiration_hot_stories');
    assert.equal(m1.capabilities.find((c) => c.id === 'read_hot_stories')?.status, 'verified');

    const m2 = matchUrl('https://fanqienovel.com/main/writer/short-data?tab=1', { sitesDir: SITES_DIR });
    assert.equal(m2.matched, true);
    assert.equal(m2.page.id, 'short_data');
    assert.equal(m2.capabilities.find((c) => c.id === 'read_writer_analytics')?.status, 'verified');

    const m3 = matchUrl('https://www.fanqienovel.com/main/writer/short-income', { sitesDir: SITES_DIR });
    assert.equal(m3.matched, true);
    assert.equal(m3.page.id, 'short_income');
  });

  await t.test('read_hot_stories runner supports page_fetch, max_items, and dom_extract fallback', async () => {
    const w = new Window({ url: 'https://fanqienovel.com/main/writer/inspiration?type=3' });
    try {
      w.fetch = async (url) => {
        assert.match(String(url), /douyin_hot_list\/v0\/\?aid=2503&app_name=muye_novel&type=0/);
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              code: 0,
              data: {
                total_count: 2,
                item_list: [
                  {
                    book_id: '1001',
                    book_name: 'Mock Story Alpha',
                    author: 'PenA',
                    content: 'Intro A',
                    category: [{ name: '都市' }, { name: '逆袭' }],
                    word_number: 13000,
                    module: 1,
                    thumb_url: 'https://example.com/a.jpg',
                  },
                  {
                    book_id: '1002',
                    book_name: 'Mock Story Beta',
                    author: 'PenB',
                    content: 'Intro B',
                    category: [{ name: '悬疑' }],
                    word_number: 9500,
                    module: 2,
                  },
                ],
              },
            }),
        };
      };
      w.eval(HOT_RUNNER_SRC);
      const runner = w.__gpsRunners['fanqienovel.com/writer/read_hot_stories'];
      const res = await runner.readHotStories({ type: 0 });
      assert.equal(res.ok, true);
      assert.equal(res.strategy_used, 'page_fetch');
      assert.equal(res.data.count, 2);
      assert.equal(res.data.stories[0].heat, '番茄高热');
      assert.deepEqual(Array.from(res.data.stories[0].tags), ['都市', '逆袭']);
      assert.equal(res.data.stories[1].heat, '渠道高热');

      const sliced = await runner.readHotStories({ type: 0, max_items: 1 });
      assert.equal(sliced.ok, true);
      assert.equal(sliced.data.count, 1);

      // DOM fallback when page_fetch fails
      w.fetch = async () => ({ ok: false, status: 500, text: async () => 'err' });
      w.document.body.innerHTML = `
        <div class="hot-story__category__item hot-story__category__item--active">全部</div>
        <div class="hot-story__category__item">番茄高热</div>
        <div class="hot-story-card">
          <div class="hot-story-card__content__title">DOM Story One</div>
          <div class="hot-story-card__content__author">Author DOM</div>
          <div class="hot-story-card__content__brief">Brief text</div>
          <div class="hot-story-card__content__extra__category">悬疑·脑洞</div>
          <div class="hot-story-card__content__extra__word-number">1.2 万字</div>
        </div>
      `;
      const fb = await runner.readHotStories({ type: 0 });
      assert.equal(fb.ok, true);
      assert.equal(fb.strategy_used, 'dom_extract');
      assert.deepEqual(Array.from(fb.fell_back_from), ['page_fetch']);
      assert.equal(fb.data.stories[0].word_count, 12000);
      assert.deepEqual(Array.from(fb.data.stories[0].tags), ['悬疑', '脑洞']);
    } finally {
      w.close();
    }
  });

  await t.test('read_writer_analytics runner aggregates stats, funnel, works, income, and audit notices with DOM fallback', async () => {
    const w = new Window({ url: 'https://fanqienovel.com/main/writer/short-data?tab=1' });
    try {
      w.fetch = async (url) => {
        const u = String(url);
        const mk = (obj) => ({ ok: true, status: 200, text: async () => JSON.stringify(obj) });
        if (u.includes('sa_stats/common/v0')) {
          return mk({
            code: 0,
            data: {
              show_count: 2400,
              read_count: 1000,
              click_rate: 0.4167,
              douyin_read_popularity_score: 2,
              comment_count: 3,
              digg_count: 5,
              shelf_count: 18,
            },
          });
        }
        if (u.includes('sa_stats/by_date/v0')) {
          return mk({
            code: 0,
            data: {
              yesterday_sum_read_count: 1000,
              yesterday_sum_read_count_15s: 600,
              yesterday_sum_read_count_30s: 450,
              yesterday_sum_read_count_60s: 320,
              yesterday_sum_read_100_percent_count: 150,
              read_count: 100,
              read_count_15s: 70,
              read_100_percent_count: 20,
            },
          });
        }
        if (u.includes('short_article/list/v0')) {
          return mk({
            code: 0,
            data: {
              total_count: 1,
              item_list: [
                {
                  book_id: 'b1',
                  item_id: 'i1',
                  multi_title: ['Sample Short Work'],
                  category: [{ name: '都市日常' }],
                  read_count: 320,
                  word_number: 11200,
                  sign_status: 2,
                  sign_status_text: '已签约',
                  display_status: 1,
                },
              ],
            },
          });
        }
        if (u.includes('sa_income/book_monthly/v0')) {
          return mk({
            code: 0,
            data: {
              total: '12.34',
              income_monthly_list: [{ month: '2026-12', total: '12.34' }],
            },
          });
        }
        if (u.includes('sa_income/book_list/v0')) {
          return mk({ code: 0, data: { total_count: 1, income_book_list: [] } });
        }
        if (u.includes('reading/msgapi/getnotification/v0')) {
          return mk({
            code: 0,
            data: {
              data: [
                {
                  MsgId: 'm1',
                  CreateTime: 1700000000,
                  Content: {
                    title: '审核未通过通知',
                    content: '您的作品《示例故事》因「封面不合规」未通过审核',
                  },
                },
                {
                  MsgId: 'm2',
                  CreateTime: 1700000001,
                  Content: { title: '审核通过通知', content: '作品已通过审核' },
                },
              ],
            },
          });
        }
        return mk({ code: -1, data: null });
      };
      w.eval(ANALYTICS_RUNNER_SRC);
      const runner = w.__gpsRunners['fanqienovel.com/writer/read_writer_analytics'];
      const res = await runner.readWriterAnalytics();
      assert.equal(res.ok, true);
      assert.equal(res.strategy_used, 'page_fetch');
      assert.equal(res.data.overview.show_count, 2400);
      assert.equal(res.data.overview.click_rate_pct, 41.67);
      assert.equal(res.data.funnel.bounce_15s_rate_pct, 40);
      assert.equal(res.data.funnel.completion_rate_pct, 15);
      assert.equal(res.data.works.fetched_count, 1);
      assert.equal(res.data.works.items[0].primary_category, '都市日常');
      assert.equal(res.data.income.month_income, 12.34);
      assert.equal(res.data.income.signed_works_count, 1);
      assert.equal(res.data.audit_notices.total_fetched, 2);
      assert.equal(res.data.audit_notices.rejected_count, 1);
      assert.equal(res.data.audit_notices.rejected[0].book_title, '示例故事');
      assert.equal(res.data.audit_notices.rejected[0].reason, '封面不合规');

      // DOM fallback
      w.document.body.innerHTML = `
        <div class="story-core-data-list-item">
          <div class="overview-card-title">总展现量</div>
          <div class="overview-card-data">2,400</div>
        </div>
        <div class="story-core-data-list-item">
          <div class="overview-card-title">点击率</div>
          <div class="overview-card-data">41.67%</div>
        </div>
      `;
      const domRes = runner.readWriterAnalyticsFromDom();
      assert.equal(domRes.ok, true);
      assert.equal(domRes.strategy_used, 'dom_extract');
      assert.equal(domRes.data.overview.show_count, 2400);
      assert.equal(domRes.data.overview.click_rate_pct, 41.67);
    } finally {
      w.close();
    }
  });

  await t.test('buildSkillBundle emits clean runtime payload without references/ or node_modules/', () => {
    const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'websitegps-bundle-'));
    try {
      const res = buildSkillBundle(tmpOut);
      assert.equal(res.ok, true);
      assert.equal(fs.existsSync(path.join(tmpOut, 'SKILL.md')), true);
      assert.equal(fs.existsSync(path.join(tmpOut, 'core', 'dom_radar.js')), true);
      assert.equal(fs.existsSync(path.join(tmpOut, 'sites', 'registry.json')), true);
      assert.equal(fs.existsSync(path.join(tmpOut, 'references')), false);
      assert.equal(fs.existsSync(path.join(tmpOut, 'node_modules')), false);
      assert.ok(res.size_mb < 5, `Expected compact skill bundle (<5MB), got ${res.size_mb}MB`);
    } finally {
      fs.rmSync(tmpOut, { recursive: true, force: true });
    }
  });
});
