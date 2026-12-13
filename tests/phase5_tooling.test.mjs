import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatBenchmarkMarkdown, runBenchmark } from '../scripts/benchmark.mjs';
import { MATRIX_END, MATRIX_START, renderSiteMatrix, syncOrCheckFiles } from '../scripts/generate-matrix.mjs';
import { runCli } from '../core/cli.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SITES_DIR = path.join(REPO_ROOT, 'sites');

test('Phase 5A · Benchmark Suite, Matrix Generator & CLI Doctor Diagnostics', async (t) => {
  await t.test('reproducible benchmark meets all acceptance gates (>=85% compression, >=85% healing, 0% cross-locale mis-click)', () => {
    const report = runBenchmark();
    assert.equal(report.passed, true);
    assert.ok(report.metrics.shadow_feed.compression_pct >= 85);
    assert.ok(report.metrics.creator_workbench.mapped_savings_pct >= 85);
    assert.ok(report.metrics.creator_workbench.delta_vs_snapshot_savings_pct > 50);
    assert.ok(report.metrics.self_healing.hit_rate_pct >= 85);
    assert.equal(report.metrics.self_healing.cross_locale_ambiguous_misclicks, 0);

    const md = formatBenchmarkMarkdown(report);
    assert.ok(md.includes('WebsiteGPS Reproducible Benchmark Report'));
    assert.ok(md.includes('WebsiteGPS Token Savings Receipt'));
  });

  await t.test('matrix generator renders EN/ZH tables, syncs markers, and detects README drift', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'websitegps-matrix-'));
    try {
      const reg = JSON.parse(fs.readFileSync(path.join(SITES_DIR, 'registry.json'), 'utf8'));
      const enTable = renderSiteMatrix(reg, { locale: 'en' });
      const zhTable = renderSiteMatrix(reg, { locale: 'zh' });
      assert.ok(enTable.includes('| `fanqienovel.com` | multi-app |'));
      assert.ok(zhTable.includes('| `fanqienovel.com` | 多端二级 |'));
      assert.ok(enTable.includes('**16** root domains'));

      const enFile = path.join(tmp, 'README.md');
      const zhFile = path.join(tmp, 'README.zh-CN.md');
      fs.writeFileSync(enFile, `# Demo\n${MATRIX_START}\nstale\n${MATRIX_END}\n`, 'utf8');
      fs.writeFileSync(zhFile, `# 示例\n${MATRIX_START}\n过期\n${MATRIX_END}\n`, 'utf8');

      // Before sync -> check detects drift on both files
      const checkBefore = syncOrCheckFiles([enFile, zhFile], reg, 'check');
      assert.equal(checkBefore.ok, false);
      assert.equal(checkBefore.drifted.length, 2);

      // Sync updates both files cleanly
      const synced = syncOrCheckFiles([enFile, zhFile], reg, 'sync');
      assert.equal(synced.ok, true);
      assert.equal(synced.updated.length, 2);

      // After sync -> check passes cleanly
      const checkAfter = syncOrCheckFiles([enFile, zhFile], reg, 'check');
      assert.equal(checkAfter.ok, true);
      assert.equal(checkAfter.drifted.length, 0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await t.test('CLI doctor verifies repo health, detects stale registry drift, and inspect exposes runner metadata', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'websitegps-doctor-'));
    try {
      const okDoc = runCli(['doctor', '--sites-dir', SITES_DIR, '--workspace', tmp]);
      assert.equal(okDoc.exitCode, 0, okDoc.output);
      assert.equal(okDoc.envelope.data.healthy, true);
      assert.equal(okDoc.envelope.data.checks.registry_in_sync, true);
      assert.equal(okDoc.envelope.data.checks.security_violations, 0);
      assert.equal(okDoc.envelope.data.checks.hash_class_warnings, 0);

      // Inspect capability with runner.js reports runners[]
      const insp = runCli(['inspect', 'xiaohongshu.com/creator/save_note_draft', '--sites-dir', SITES_DIR]);
      assert.equal(insp.exitCode, 0);
      assert.deepEqual(insp.envelope.data.runners, [{ file: 'runner.js', exists: true }]);

      // Stale registry.json triggers doctor failure
      const staleSites = path.join(tmp, 'stale-sites');
      fs.cpSync(path.join(SITES_DIR, 'letsign.com'), path.join(staleSites, 'letsign.com'), { recursive: true });
      fs.writeFileSync(
        path.join(staleSites, 'registry.json'),
        JSON.stringify({ v: 1, summary: { sites: 99, subapps: 99, capabilities: 99 }, tiers: { sites: [], subapps: [], capabilities: [] } }),
        'utf8'
      );
      const badDoc = runCli(['doctor', '--sites-dir', staleSites, '--workspace', tmp]);
      assert.notEqual(badDoc.exitCode, 0);
      assert.equal(badDoc.envelope.error.details.checks.registry_in_sync, false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
