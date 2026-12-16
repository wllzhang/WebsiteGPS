import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listSites, loadSite, loadSiteGuide } from '../core/bridge_utils.mjs';
import { runCli } from '../core/cli.mjs';
import { buildSkillBundle } from '../scripts/build-skill-bundle.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SITES_DIR = path.join(REPO_ROOT, 'sites');

const EXPECTED_SITES = [
  'bilibili.com/member',
  'douyin.com/creator',
  'fanqienovel.com/writer',
  'google.com/flow',
  'letsign.com',
  'qq.com/mail',
  'weixin.qq.com/channels',
  'weixin.qq.com/mp',
  'xiaohongshu.com/creator',
].sort();

const FORBIDDEN_REMOVED_SITES = [
  'bilibili.com/www',
  'douyin.com/www',
  'xiaohongshu.com/www',
  'zhihu.com',
  'amazon.com',
  'x.com',
];

const BLOAT_KEYS = new Set(['fingerprint', 'verify_count', 'probation', 'description', 'hits', 'status', 'allow_methods']);

function walkFiles(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(full, out);
    else if (ent.isFile()) out.push(full);
  }
  return out;
}

function findForbiddenKeys(obj, forbidden, trail = '', hits = []) {
  if (!obj || typeof obj !== 'object') return hits;
  if (Array.isArray(obj)) { obj.forEach((v, i) => findForbiddenKeys(v, forbidden, `${trail}[${i}]`, hits)); return hits; }
  for (const [k, v] of Object.entries(obj)) {
    const next = trail ? `${trail}.${k}` : k;
    if (forbidden.has(k)) hits.push(next);
    else if (v && typeof v === 'object') findForbiddenKeys(v, forbidden, next, hits);
  }
  return hits;
}

describe('Flat 9x2 Static Sites Atlas & Minimal CLI Integrity', () => {
  it('contains EXACTLY 9 active sites x 2 static files = 18 files and ZERO .js files under sites/', () => {
    assert.equal(fs.existsSync(path.join(SITES_DIR, 'registry.json')), false);
    for (const removed of FORBIDDEN_REMOVED_SITES) {
      assert.equal(fs.existsSync(path.join(SITES_DIR, ...removed.split('/'))), false, `Removed site must not exist: sites/${removed}`);
    }

    const allFiles = walkFiles(SITES_DIR);
    assert.equal(allFiles.length, 18, `Expected EXACTLY 18 files under sites/, found ${allFiles.length}`);
    assert.deepEqual(allFiles.filter((f) => /\.(?:m?js)$/.test(f)), [], 'ZERO .js/.mjs files allowed under sites/');
    assert.deepEqual(listSites(REPO_ROOT), EXPECTED_SITES);

    const listRes = runCli(['list', '--sites-dir', SITES_DIR]);
    assert.equal(listRes.exitCode, 0);
    assert.deepEqual(listRes.envelope.data.sites.map((s) => s.id).sort(), EXPECTED_SITES);
  });

  it('every site leaf has crisp GUIDE.md + clean bloat-free selectors.json with valid pages and locators', async () => {
    for (const siteId of EXPECTED_SITES) {
      const leafDir = path.join(SITES_DIR, ...siteId.split('/'));
      assert.deepEqual(fs.readdirSync(leafDir).sort(), ['GUIDE.md', 'selectors.json']);

      const guide = await loadSiteGuide(REPO_ROOT, siteId);
      assert.ok(guide.trim().length > 100, `GUIDE.md too short for ${siteId}`);

      const raw = JSON.parse(fs.readFileSync(path.join(leafDir, 'selectors.json'), 'utf8'));
      assert.deepEqual(findForbiddenKeys(raw, BLOAT_KEYS), [], `Forbidden bloat key(s) in sites/${siteId}/selectors.json`);

      const site = await loadSite(REPO_ROOT, siteId);
      assert.equal(site.id, siteId);
      assert.ok(site.domains.length > 0);
      assert.ok(Object.keys(site.pages).length > 0);
      for (const [pid, page] of Object.entries(site.pages)) {
        assert.equal(pid.includes('comment_manage'), false, `Unused draft page must be removed: ${siteId}/${pid}`);
        assert.ok(Array.isArray(page.urls) && page.urls.length > 0, `Page ${siteId}/${pid} must declare urls`);
        for (const [slot, loc] of Object.entries(page.locators)) {
          assert.ok(loc.primary && typeof loc.primary.type === 'string', `Invalid primary locator ${siteId}/${pid}/${slot}`);
        }
      }
    }
  });

  it('CLI doctor, list, guide, selectors, radar, and build-skill-bundle all succeed cleanly', () => {
    const doc = runCli(['doctor']);
    assert.equal(doc.exitCode, 0);
    assert.equal(doc.envelope.data.healthy, true);
    assert.equal(doc.envelope.data.sites_count, 9);
    assert.equal(doc.envelope.data.files_checked, 18);
    assert.deepEqual(doc.envelope.data.errors, []);

    const filtered = runCli(['list', '--site', 'douyin.com']);
    assert.equal(filtered.exitCode, 0);
    assert.deepEqual(filtered.envelope.data.sites.map((s) => s.id), ['douyin.com/creator']);

    const guideRaw = runCli(['guide', 'douyin.com/creator', '--raw']);
    assert.equal(guideRaw.exitCode, 0);
    assert.ok(guideRaw.output.includes('688px') || guideRaw.output.includes('689px'));

    const selPage = runCli(['selectors', 'douyin.com/creator', '--page', 'upload_publish']);
    assert.equal(selPage.exitCode, 0);
    assert.ok(selPage.envelope.data.locators.title_input);

    const help = runCli(['--help']);
    assert.equal(help.exitCode, 0);
    assert.match(help.output, /WebsiteGPS CLI/);

    const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'wgps-bundle-'));
    try {
      const built = buildSkillBundle(tmpOut);
      assert.equal(built.ok, true);
      assert.equal(fs.existsSync(path.join(tmpOut, 'core', 'dom_radar.js')), true);
      assert.equal(fs.existsSync(path.join(tmpOut, 'sites', 'douyin.com', 'creator', 'selectors.json')), true);
      assert.equal(fs.existsSync(path.join(tmpOut, 'sites', 'douyin.com', 'creator', 'GUIDE.md')), true);
    } finally {
      fs.rmSync(tmpOut, { recursive: true, force: true });
    }
  });
});
