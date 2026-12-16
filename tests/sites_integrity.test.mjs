import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadSiteBundle } from '../core/bridge_utils.mjs';
import { runCli } from '../core/cli.mjs';
import { buildSkillBundle } from '../scripts/build-skill-bundle.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SITES_DIR = path.join(REPO_ROOT, 'sites');

const EXPECTED_ACTIVE_SITES = [
  'bilibili.com/member',
  'bilibili.com/www',
  'douyin.com/creator',
  'douyin.com/www',
  'fanqienovel.com/writer',
  'google.com/flow',
  'letsign.com',
  'qq.com/mail',
  'weixin.qq.com/channels',
  'weixin.qq.com/mp',
  'xiaohongshu.com/creator',
  'xiaohongshu.com/www',
  'zhihu.com',
].sort();

const FORBIDDEN_ZOMBIE_SITES = [
  'amazon.com',
  'google.com/mail',
  'youtube.com',
  'ximalaya.com',
  'reddit.com',
  'v2ex.com',
  'xueqiu.com',
  'linux.do',
  'github.com',
  'weixin.qq.com/article',
  'fanqienovel.com/reader',
  'x.com',
];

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
  if (Array.isArray(obj)) {
    obj.forEach((v, idx) => findForbiddenKeys(v, forbidden, `${trail}[${idx}]`, hits));
    return hits;
  }
  for (const [k, v] of Object.entries(obj)) {
    const next = trail ? `${trail}.${k}` : k;
    if (forbidden.has(k)) hits.push(next);
    else if (v && typeof v === 'object') findForbiddenKeys(v, forbidden, next, hits);
  }
  return hits;
}

describe('Lean Dogfooded Sites Atlas & Minimal CLI Integrity', () => {
  it('contains exactly the 13 active dogfooded sites and zero zombie sites or registry.json', () => {
    assert.equal(fs.existsSync(path.join(SITES_DIR, 'registry.json')), false, 'sites/registry.json must be removed');
    for (const zombie of FORBIDDEN_ZOMBIE_SITES) {
      const zDir = path.join(SITES_DIR, ...zombie.split('/'));
      assert.equal(fs.existsSync(zDir), false, `Zombie site must be deleted: sites/${zombie}`);
    }

    const listRes = runCli(['list', '--sites-dir', SITES_DIR]);
    assert.equal(listRes.exitCode, 0);
    const actualIds = listRes.envelope.data.sites.map((s) => s.id).sort();
    assert.deepEqual(actualIds, EXPECTED_ACTIVE_SITES);
  });

  it('every kept site JSON parses cleanly with zero fingerprint/probation bloat, valid GUIDE.md, and valid runner.js', async () => {
    const forbiddenKeys = new Set(['fingerprint', 'verify_count', 'probation']);
    const allFiles = walkFiles(SITES_DIR);
    const jsonFiles = allFiles.filter((f) => f.endsWith('.json'));
    const runnerFiles = allFiles.filter((f) => path.basename(f) === 'runner.js');

    assert.ok(jsonFiles.length > 0);
    for (const jf of jsonFiles) {
      const rel = path.relative(REPO_ROOT, jf).replace(/\\/g, '/');
      const parsed = JSON.parse(fs.readFileSync(jf, 'utf8'));
      const bloatHits = findForbiddenKeys(parsed, forbiddenKeys);
      assert.deepEqual(bloatHits, [], `Forbidden bloat key(s) in ${rel}: ${bloatHits.join(', ')}`);
    }

    // Syntax-check every runner.js cleanly
    assert.ok(runnerFiles.length >= 8, `Expected >=8 active runner.js files, found ${runnerFiles.length}`);
    for (const rf of runnerFiles) {
      const src = fs.readFileSync(rf, 'utf8');
      assert.doesNotThrow(() => new vm.Script(src, { filename: rf }), `runner.js must parse cleanly: ${rf}`);
      assert.ok(src.includes('__gpsRunners'), `runner.js must register under window.__gpsRunners: ${rf}`);
    }

    // Load every active site + capability via loadSiteBundle and verify GUIDE.md exists
    const listRes = runCli(['list', '--sites-dir', SITES_DIR]);
    let bundleCount = 0;
    for (const site of listRes.envelope.data.sites) {
      for (const cap of site.capabilities) {
        const bundle = await loadSiteBundle(site.id, cap.id, { home: REPO_ROOT });
        assert.equal(bundle.site.id, site.id);
        assert.equal(bundle.capability.id, cap.id);
        assert.equal(bundle.fingerprintCount, 0);
        const guidePath = path.join(SITES_DIR, ...site.id.split('/'), 'capabilities', cap.id, bundle.capability.guide || 'GUIDE.md');
        assert.equal(fs.existsSync(guidePath), true, `Missing GUIDE.md: ${guidePath}`);
        assert.ok(fs.readFileSync(guidePath, 'utf8').trim().length > 20, `Empty GUIDE.md: ${guidePath}`);
        bundleCount++;
      }
    }
    assert.ok(bundleCount >= 25, `Expected >=25 active site bundles, loaded ${bundleCount}`);
  });

  it('minimal CLI doctor, list, inspect, radar, and build-skill-bundle all succeed cleanly', () => {
    const doc = runCli(['doctor']);
    assert.equal(doc.exitCode, 0);
    assert.equal(doc.envelope.data.healthy, true);
    assert.equal(doc.envelope.data.sites_count, EXPECTED_ACTIVE_SITES.length);
    assert.deepEqual(doc.envelope.data.errors, []);

    const filtered = runCli(['list', '--site', 'douyin.com']);
    assert.equal(filtered.exitCode, 0);
    assert.deepEqual(
      filtered.envelope.data.sites.map((s) => s.id).sort(),
      ['douyin.com/creator', 'douyin.com/www'],
    );

    const inspected = runCli(['inspect', 'douyin.com/creator/publish_video', '--guide-only', '--raw']);
    assert.equal(inspected.exitCode, 0);
    assert.ok(inspected.output.trim().length > 30);

    const help = runCli(['--help']);
    assert.equal(help.exitCode, 0);
    assert.match(help.output, /WebsiteGPS CLI/);

    const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'wgps-bundle-'));
    try {
      const built = buildSkillBundle(tmpOut);
      assert.equal(built.ok, true);
      assert.equal(fs.existsSync(path.join(tmpOut, 'core', 'dom_radar.js')), true);
      assert.equal(fs.existsSync(path.join(tmpOut, 'core', 'cli.mjs')), true);
      assert.equal(fs.existsSync(path.join(tmpOut, 'sites', 'douyin.com', 'creator', 'site.json')), true);
      assert.equal(fs.existsSync(path.join(tmpOut, 'schemas')), false);
    } finally {
      fs.rmSync(tmpOut, { recursive: true, force: true });
    }
  });
});
