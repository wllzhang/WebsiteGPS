import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { matchUrl } from '../core/matcher.mjs';
import { runCli } from '../core/cli.mjs';
import { ERROR_CODES } from '../core/errors.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SITES_DIR = path.join(REPO_ROOT, 'sites');

function readSiteJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(SITES_DIR, relPath), 'utf8'));
}

test('LINUX DO (linux.do) New Verified Map & X.com (x.com) Verified Promotion', async (t) => {
  await t.test('routes linux.do topic/composer URLs and enforces AUTH_REQUIRED on SSO/login paths', () => {
    const topicHit = matchUrl('https://linux.do/t/topic/1776670', { sitesDir: SITES_DIR });
    assert.equal(topicHit.matched, true);
    assert.equal(topicHit.site.id, 'linux.do');
    assert.equal(topicHit.site.status, 'verified');
    assert.equal(topicHit.page.id, 'topic_detail');
    assert.equal(topicHit.page.params.topic_id, '1776670');

    const shortTopicHit = matchUrl('https://linux.do/t/1776670/2', { sitesDir: SITES_DIR });
    assert.equal(shortTopicHit.matched, true);
    assert.equal(shortTopicHit.page.id, 'topic_detail');
    assert.equal(shortTopicHit.page.params.topic_id, '1776670');
    assert.equal(shortTopicHit.page.params.post_number, '2');

    const homeHit = matchUrl('https://linux.do/latest', { sitesDir: SITES_DIR });
    assert.equal(homeHit.matched, true);
    assert.equal(homeHit.page.id, 'forum_home');

    for (const authUrl of ['https://connect.linux.do/oauth2/authorize', 'https://linux.do/login']) {
      const cli = runCli(['match', authUrl, '--sites-dir', SITES_DIR]);
      assert.equal(cli.exitCode, 77);
      assert.equal(cli.envelope.error.code, ERROR_CODES.AUTH_REQUIRED);
    }
  });

  await t.test('linux.do/read_topic runner extracts title, category, tags, opening post, and replies cleanly in DOM fallback', () => {
    const runnerSrc = fs.readFileSync(
      path.join(SITES_DIR, 'linux.do/capabilities/read_topic/runner.js'),
      'utf8'
    );
    const w = new Window({ url: 'https://linux.do/t/topic/1776670' });
    w.document.body.innerHTML = `
      <div id="topic-title">
        <h1><a class="fancy-title" href="/t/topic/1776670">开源推广规范示例</a></h1>
        <span class="badge-category__name">运营反馈</span>
        <a class="discourse-tag">公告</a>
        <a class="discourse-tag">开源推广</a>
      </div>
      <div class="topic-post"><article data-post-id="1"><div class="cooked">首帖正文内容</div></article></div>
      <div class="topic-post"><article data-post-id="2"><div class="cooked">第一条回复</div></article></div>
      <div class="topic-post"><article data-post-id="3"><div class="cooked">第二条回复</div></article></div>
    `;
    w.eval(runnerSrc);
    const res = w.__gpsRunners['linux.do/read_topic'].readTopicFromDom({ limit: 1 });
    w.close();

    assert.equal(res.ok, true);
    assert.equal(res.strategy_used, 'dom_extract');
    assert.equal(res.data.topic_id, '1776670');
    assert.equal(res.data.title, '开源推广规范示例');
    assert.equal(res.data.category, '运营反馈');
    assert.deepEqual(Array.from(res.data.tags), ['公告', '开源推广']);
    assert.equal(res.data.body, '首帖正文内容');
    assert.deepEqual(Array.from(res.data.replies), ['第一条回复']);
  });

  await t.test('linux.do and x.com are both verified, GPS-neutral, and carry live fingerprints across all mapped locators', () => {
    const linuxSite = readSiteJson('linux.do/site.json');
    const linuxHome = readSiteJson('linux.do/pages/canonical/forum_home.json');
    const linuxTopic = readSiteJson('linux.do/pages/parameterized/topic_detail.json');
    const linuxPub = readSiteJson('linux.do/capabilities/publish_topic/capability.json');

    assert.equal(linuxSite.status, 'verified');
    assert.equal(linuxSite.health_score, 0.95);
    assert.equal(linuxPub.status, 'verified');
    assert.equal(linuxPub.default_mode, undefined);
    assert.deepEqual(linuxPub.modes, ['draft', 'ready_handoff', 'submit']);
    assert.equal(linuxPub.strategies[0].slots.optional.includes('submit_topic_btn'), true);
    assert.equal(linuxPub.strategies[0].slots.required.includes('submit_topic_btn'), false);
    for (const loc of [...Object.values(linuxHome.locators), ...Object.values(linuxTopic.locators)]) {
      assert.equal(loc.status, 'verified');
      assert.ok(loc.fingerprint && loc.fingerprint.tag, 'Expected live fingerprint on verified linux.do locator');
    }

    const xSite = readSiteJson('x.com/site.json');
    const xCompose = readSiteJson('x.com/pages/canonical/compose_post.json');
    const xDrafts = readSiteJson('x.com/pages/canonical/unsent_drafts.json');
    const xPub = readSiteJson('x.com/capabilities/publish_post/capability.json');

    assert.equal(xSite.status, 'verified');
    assert.equal(xSite.health_score, 0.95);
    assert.equal(xPub.status, 'verified');
    assert.equal(xPub.verify_count, 1);
    assert.equal(xPub.default_mode, undefined);
    for (const loc of [...Object.values(xCompose.locators), ...Object.values(xDrafts.locators)]) {
      assert.equal(loc.status, 'verified');
      assert.ok(loc.fingerprint && loc.fingerprint.tag, 'Expected live fingerprint on verified x.com locator');
    }

    const xAuth = runCli(['match', 'https://x.com/i/flow/login', '--sites-dir', SITES_DIR]);
    assert.equal(xAuth.exitCode, 77);
    assert.equal(xAuth.envelope.error.code, ERROR_CODES.AUTH_REQUIRED);
  });
});
