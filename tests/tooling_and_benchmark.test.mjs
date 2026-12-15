import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatBenchmarkMarkdown, runBenchmark } from '../scripts/benchmark.mjs';
import { MATRIX_END, MATRIX_START, renderSiteMatrix, syncOrCheckFiles } from '../scripts/generate-matrix.mjs';
import { runCli } from '../core/cli.mjs';
import { ERROR_CODES } from '../core/errors.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SITES_DIR = path.join(REPO_ROOT, 'sites');

test('Benchmark Suite, Matrix Generator & CLI Doctor Diagnostics', async (t) => {
  await t.test('reproducible benchmark meets all acceptance gates and exercises cross-locale ambiguous_margin guard', () => {
    const report = runBenchmark();
    assert.equal(report.passed, true);
    assert.equal(report.metrics.creator_workbench.mapped_audit_ok, true);
    assert.equal(report.metrics.creator_workbench.delta_valid, true);
    assert.equal(report.metrics.channels_shadow_heal.healed_ok, true);
    assert.equal(report.metrics.self_healing.cross_locale_margin_guard_exercised, true);
    assert.equal(report.metrics.self_healing.cross_locale_guard_reason, 'ambiguous_margin');
    assert.equal(report.metrics.self_healing.cross_locale_ambiguous_misclicks, 0);
    assert.ok(report.metrics.shadow_feed.compression_pct >= 85);
    assert.ok(report.metrics.creator_workbench.mapped_savings_pct >= 85);
    assert.ok(report.metrics.creator_workbench.delta_vs_snapshot_savings_pct > 50);
    assert.ok(report.metrics.self_healing.hit_rate_pct >= 85);

    const md = formatBenchmarkMarkdown(report);
    assert.ok(md.includes('WebsiteGPS Reproducible Benchmark Report'));
    assert.ok(md.includes('WebsiteGPS Token Savings Receipt'));
    assert.ok(md.includes('ambiguous_margin'));

    // Ensure formatBenchmarkMarkdown dynamically renders non-zero mis-click percentage when simulated
    const simulatedFail = structuredClone(report);
    simulatedFail.metrics.self_healing.cross_locale_ambiguous_misclicks = 1;
    assert.ok(formatBenchmarkMarkdown(simulatedFail).includes('**100% mis-click**'));
  });

  await t.test('matrix generator renders EN/ZH tables, preserves CRLF, rejects bad CLI flags, and detects drift', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'websitegps-matrix-'));
    try {
      const reg = JSON.parse(fs.readFileSync(path.join(SITES_DIR, 'registry.json'), 'utf8'));
      const enTable = renderSiteMatrix(reg, { locale: 'en' });
      const zhTable = renderSiteMatrix(reg, { locale: 'zh' });
      assert.ok(enTable.includes('| **fanqienovel.com** | **reader/** `read_book_meta`<br>**writer/**'));
      assert.ok(zhTable.includes('| **fanqienovel.com** | **reader/** `read_book_meta`<br>**writer/**'));
      assert.ok(enTable.includes('| 🟢 0.97 |'));
      assert.ok(enTable.includes('| 🟡 Draft |'));
      assert.ok(zhTable.includes('| 🟡 草案 |'));
      assert.ok(enTable.includes('| **linux.do** |'));
      assert.ok(enTable.includes('**18** root domains'));
      assert.ok(zhTable.includes('**18** 个根域名'));

      // CRLF preservation + default Chinese README.md / English README.en.md locale detection
      const zhFile = path.join(tmp, 'README.md');
      const enFile = path.join(tmp, 'README.en.md');
      fs.writeFileSync(enFile, `# Demo\r\n${MATRIX_START}\r\nstale\r\n${MATRIX_END}\r\n`, 'utf8');
      fs.writeFileSync(zhFile, `# 示例\n${MATRIX_START}\n过期\n${MATRIX_END}\n`, 'utf8');

      const checkBefore = syncOrCheckFiles([zhFile, enFile], reg, 'check');
      assert.equal(checkBefore.ok, false);
      assert.equal(checkBefore.drifted.length, 2);

      const synced = syncOrCheckFiles([zhFile, enFile], reg, 'sync');
      assert.equal(synced.ok, true);
      assert.equal(synced.updated.length, 2);
      const enUpdated = fs.readFileSync(enFile, 'utf8');
      const zhUpdated = fs.readFileSync(zhFile, 'utf8');
      assert.ok(enUpdated.includes('\r\n'), 'CRLF line endings must be preserved');
      assert.ok(enUpdated.includes('**18** root domains'), 'README.en.md must render English matrix');
      assert.ok(zhUpdated.includes('**18** 个根域名'), 'Chinese README.md must render Chinese matrix');

      const checkAfter = syncOrCheckFiles([zhFile, enFile], reg, 'check');
      assert.equal(checkAfter.ok, true);
      assert.equal(checkAfter.drifted.length, 0);

      // Empty file list must fail closed
      assert.equal(syncOrCheckFiles([], reg, 'check').ok, false);

      // Bare CLI --check or empty --check="," must exit 2
      const matrixScript = path.join(REPO_ROOT, 'scripts', 'generate-matrix.mjs');
      const bareCheck = spawnSync(process.execPath, [matrixScript, '--check'], { encoding: 'utf8' });
      assert.equal(bareCheck.status, 2);
      const emptyCheck = spawnSync(process.execPath, [matrixScript, '--check', ','], { encoding: 'utf8' });
      assert.equal(emptyCheck.status, 2);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await t.test('CLI doctor verifies repo health, rejects missing sites-dir, file/protected workspaces, stale registry, and bare flags', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'websitegps-doctor-'));
    try {
      const okDoc = runCli(['doctor', '--sites-dir', SITES_DIR, '--workspace', tmp]);
      assert.equal(okDoc.exitCode, 0, okDoc.output);
      assert.equal(okDoc.envelope.data.healthy, true);
      assert.equal(okDoc.envelope.data.checks.registry_in_sync, true);
      assert.equal(okDoc.envelope.data.checks.security_violations, 0);
      assert.equal(okDoc.envelope.data.checks.hash_class_warnings, 0);

      // Inspect capability with runner.js reports runners[]
      const insp = runCli(['inspect', 'xiaohongshu.com/creator/publish_note', '--sites-dir', SITES_DIR]);
      assert.equal(insp.exitCode, 0);
      assert.deepEqual(insp.envelope.data.runners, [{ file: 'runner.js', exists: true }]);

      // Bare --sites-dir on inspect returns ARGUMENT_ERROR (exit 2)
      const bareInsp = runCli(['inspect', 'letsign.com', '--sites-dir']);
      assert.equal(bareInsp.exitCode, 2);
      assert.equal(bareInsp.envelope.error.code, ERROR_CODES.ARGUMENT_ERROR);

      // Missing --sites-dir fails doctor with diagnostic body_head
      const missingDirDoc = runCli(['doctor', '--sites-dir', path.join(tmp, 'does-not-exist'), '--workspace', tmp]);
      assert.equal(missingDirDoc.exitCode, 1);
      assert.equal(missingDirDoc.envelope.error.details.checks.sites_dir_exists, false);
      assert.ok(missingDirDoc.envelope.error.body_head.includes('missing_sites_dir'));

      // Regular file as --workspace fails workspace_writable_ok
      const fileAsWs = path.join(tmp, 'not-a-dir.txt');
      fs.writeFileSync(fileAsWs, 'hello', 'utf8');
      const fileWsDoc = runCli(['doctor', '--sites-dir', SITES_DIR, '--workspace', fileAsWs]);
      assert.equal(fileWsDoc.exitCode, 1);
      assert.equal(fileWsDoc.envelope.error.details.checks.workspace_writable_ok, false);

      // Protected skill dir as --workspace returns SECURITY_BLOCK (exit 78)
      const protectedWs = path.join(tmp, '.skills-manager', 'skills', 'websitegps');
      const protDoc = runCli(['doctor', '--sites-dir', SITES_DIR, '--workspace', protectedWs]);
      assert.equal(protDoc.exitCode, 78);
      assert.equal(protDoc.envelope.error.code, ERROR_CODES.SECURITY_BLOCK);

      // Stale registry.json triggers doctor failure with actionable hint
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
      assert.ok(badDoc.envelope.error.hint.includes('validate:registry'));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
