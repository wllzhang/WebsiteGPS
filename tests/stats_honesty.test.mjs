import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { formatReceipt, getLedgerPath, readLedger, recordRun, summarizeStats } from '../core/stats.mjs';
import { runCli } from '../core/cli.mjs';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

describe('core/stats.mjs honesty (Workstream D + Gate-1 H5, M4)', () => {
  it('forces saved_tokens=0 and saved_ms=0 on error and unknown outcomes while retaining raw telemetry', () => {
    const ws = makeTempDir('wgps-stats-fail-');
    try {
      const errRes = recordRun(
        {
          site: 'example.com',
          subapp: 'app',
          capability: 'submit_form',
          outcome: 'error',
          baseline_tokens: 15000,
          prior_tokens: 400,
          actual_tokens: 1200,
          saved_tokens: 13400,
          baseline_ms: 12000,
          duration_ms: 3500,
          saved_ms: 8500,
        },
        { workspaceDir: ws }
      );
      assert.equal(errRes.record.outcome, 'error');
      assert.equal(errRes.record.saved_tokens, 0);
      assert.equal(errRes.record.saved_ms, 0);
      assert.equal(errRes.record.baseline_tokens, 15000);
      assert.equal(errRes.record.prior_tokens, 400);
      assert.equal(errRes.record.actual_tokens, 1200);
      assert.equal(errRes.record.baseline_ms, 12000);
      assert.equal(errRes.record.duration_ms, 3500);

      const unkRes = recordRun(
        {
          site: 'example.com',
          capability: 'publish_post',
          outcome: 'unknown',
          baseline_tokens: 20000,
          prior_tokens: 300,
          actual_tokens: 900,
          saved_tokens: 18800,
          baseline_ms: 10000,
          duration_ms: 2100,
          saved_ms: 7900,
        },
        { workspaceDir: ws }
      );
      assert.equal(unkRes.record.outcome, 'unknown');
      assert.equal(unkRes.record.saved_tokens, 0);
      assert.equal(unkRes.record.saved_ms, 0);
      assert.equal(unkRes.record.baseline_tokens, 20000);
      assert.equal(unkRes.record.prior_tokens, 300);
      assert.equal(unkRes.record.actual_tokens, 900);
      assert.equal(unkRes.record.baseline_ms, 10000);
      assert.equal(unkRes.record.duration_ms, 2100);
    } finally {
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });

  it('preserves honest negative overruns on ok runs instead of clamping to 0', () => {
    const ws = makeTempDir('wgps-stats-overrun-');
    try {
      const overrun = recordRun(
        {
          site: 'slow.example.com',
          capability: 'heavy_search',
          baseline_tokens: 1000,
          prior_tokens: 500,
          actual_tokens: 900,
          baseline_ms: 2000,
          duration_ms: 3500,
        },
        { workspaceDir: ws }
      );
      assert.equal(overrun.record.outcome, 'ok');
      assert.equal(overrun.record.saved_tokens, -400);
      assert.equal(overrun.record.saved_ms, -1500);

      // Zero baseline without explicit saved_* stays 0 (no fabricated negative savings)
      const zeroBase = recordRun(
        {
          site: 'nobase.example.com',
          capability: 'explore',
          baseline_tokens: 0,
          prior_tokens: 200,
          actual_tokens: 300,
          baseline_ms: 0,
          duration_ms: 800,
        },
        { workspaceDir: ws }
      );
      assert.equal(zeroBase.record.saved_tokens, 0);
      assert.equal(zeroBase.record.saved_ms, 0);

      const summary = summarizeStats(readLedger({ workspaceDir: ws }));
      assert.equal(summary.runs, 2);
      assert.equal(summary.ok_runs, 2);
      assert.equal(summary.failed_runs, 0);
      assert.equal(summary.saved_tokens, -400);
      assert.equal(summary.net_saved_tokens, -400);
      assert.equal(summary.saved_ms, -1500);
      assert.equal(summary.net_saved_ms, -1500);
      assert.equal(summary.compression_pct, -40);
      assert.equal(summary.gross_estimated_usd_saved, -0.0012);
      assert.equal(summary.estimated_usd_saved, -0.0012);

      const receipt = formatReceipt(summary);
      assert.ok(receipt.includes('-$0.0012'), `Expected negative USD formatted as -$0.0012, got:\n${receipt}`);
      assert.ok(!receipt.includes('$-'), `Must never format negative USD as $-..., got:\n${receipt}`);
      assert.ok(!receipt.includes('Failed/Unknown'), 'Clean receipt when failed_runs === 0');
      assert.ok(!receipt.includes('Net Saved'), 'Clean receipt when failed_runs === 0');
    } finally {
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });

  it('heals legacy polluted non-ok rows on read, excludes them from by_site, treats missing outcome as ok, and computes honest negative net savings', () => {
    const ws = makeTempDir('wgps-stats-legacy-');
    try {
      const ledgerPath = getLedgerPath(ws);
      const legacyRows = [
        // Legacy row with missing outcome -> treated as ok
        {
          ts: '2026-01-01T00:00:00.000Z',
          site: 'github.com',
          capability: 'read_repo',
          strategy_used: 'runner',
          match_level: 'exact',
          baseline_tokens: 2000,
          prior_tokens: 100,
          actual_tokens: 400,
          saved_tokens: 1500,
          baseline_ms: 2000,
          duration_ms: 500,
          saved_ms: 1500,
        },
        // Pre-fix polluted error row with bogus large saved_tokens / saved_ms
        {
          ts: '2026-01-01T00:05:00.000Z',
          site: 'polluted.com',
          subapp: 'broken',
          capability: 'publish',
          strategy_used: 'slot_workflow',
          match_level: 'exact',
          outcome: 'error',
          baseline_tokens: 50000,
          prior_tokens: 500,
          actual_tokens: 2500,
          saved_tokens: 47000,
          baseline_ms: 30000,
          duration_ms: 4000,
          saved_ms: 26000,
        },
        // Pre-fix polluted unknown row with bogus large saved_tokens / saved_ms
        {
          ts: '2026-01-01T00:10:00.000Z',
          site: 'mystery.com',
          capability: 'checkout',
          strategy_used: 'slot_workflow',
          match_level: 'exact',
          outcome: 'unknown',
          baseline_tokens: 40000,
          prior_tokens: 200,
          actual_tokens: 800,
          saved_tokens: 39000,
          baseline_ms: 20000,
          duration_ms: 1500,
          saved_ms: 18500,
        },
      ];
      fs.writeFileSync(ledgerPath, legacyRows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

      const rows = readLedger({ workspaceDir: ws });
      const summary = summarizeStats(rows, { usdPerMillionTokens: 3.0 });

      assert.equal(summary.runs, 3);
      assert.equal(summary.ok_runs, 1);
      assert.equal(summary.failed_runs, 2);

      // OK-scoped metrics ignore legacy polluted failed rows
      assert.equal(summary.baseline_tokens, 2000);
      assert.equal(summary.prior_tokens, 100);
      assert.equal(summary.actual_tokens, 400);
      assert.equal(summary.saved_tokens, 1500);
      assert.equal(summary.compression_pct, 75);
      assert.equal(summary.baseline_ms, 2000);
      assert.equal(summary.duration_ms, 500);
      assert.equal(summary.saved_ms, 1500);

      // Failed rows excluded from by_site_saved_tokens
      assert.deepEqual(summary.by_site_saved_tokens, { 'github.com': 1500 });

      // Wasted & net metrics computed honestly (both negative here!)
      assert.equal(summary.wasted_tokens, 4000); // (2500+500) + (800+200)
      assert.equal(summary.wasted_ms, 5500); // 4000 + 1500
      assert.equal(summary.net_saved_tokens, -2500); // 1500 - 4000
      assert.equal(summary.net_saved_ms, -4000); // 1500 - 5500
      assert.equal(summary.gross_estimated_usd_saved, 0.0045);
      assert.equal(summary.estimated_usd_saved, -0.0075);

      const receipt = formatReceipt(summary);
      assert.match(receipt, /Tokens Saved\s*:\s*1,500 \(75%\) \(est\. vs baseline\)/);
      assert.match(receipt, /Time Saved\s*:\s*1\.5s \(est\. vs baseline\)/);
      assert.match(receipt, /Failed\/Unknown\s*:\s*2 \(wasted 4,000 tok, 5\.5s\)/);
      assert.match(receipt, /Net Saved\s*:\s*-2,500 tok, -4\.0s/);
      assert.match(receipt, /Est\. Cost Saved\s*:\s*-\$0\.0075 \(@ \$3\/1M, net est\.\)/);
      assert.ok(!receipt.includes('polluted.com'));
      assert.ok(!receipt.includes('mystery.com'));
    } finally {
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });

  it('keeps receipt clean and gross === net USD when failed_runs === 0', () => {
    const summary = summarizeStats([
      {
        site: 'douyin.com',
        subapp: 'creator',
        outcome: 'ok',
        match_level: 'exact',
        healed: true,
        baseline_tokens: 10000,
        prior_tokens: 250,
        actual_tokens: 250,
        saved_tokens: 9500,
        baseline_ms: 8000,
        duration_ms: 1000,
        saved_ms: 7000,
      },
    ]);

    assert.equal(summary.failed_runs, 0);
    assert.equal(summary.wasted_tokens, 0);
    assert.equal(summary.wasted_ms, 0);
    assert.equal(summary.net_saved_tokens, summary.saved_tokens);
    assert.equal(summary.net_saved_ms, summary.saved_ms);
    assert.equal(summary.gross_estimated_usd_saved, summary.estimated_usd_saved);
    assert.equal(summary.estimated_usd_saved, 0.0285);

    const receipt = formatReceipt(summary);
    assert.match(receipt, /Runs Recorded\s*:\s*1 \(ok: 1, heals: 1\)/);
    assert.match(receipt, /Prior Overhead\s*:\s*250/);
    assert.match(receipt, /Tokens Saved\s*:\s*9,500 \(95%\) \(est\. vs baseline\)/);
    assert.match(receipt, /Time Saved\s*:\s*7\.0s \(est\. vs baseline\)/);
    assert.match(receipt, /Est\. Cost Saved\s*:\s*\$0\.0285 \(@ \$3\/1M, net est\.\)/);
    assert.ok(!receipt.includes('Failed/Unknown'));
    assert.ok(!receipt.includes('Net Saved'));
  });

  it('recovers negative overruns on pre-v2 legacy ok rows that were previously clamped to 0', () => {
    const summary = summarizeStats([
      // Legacy pre-v2 row (no stats_v) where overrun was clamped to saved_tokens: 0 and saved_ms: 0
      {
        ts: '2026-01-01T00:00:00.000Z',
        site: 'letsign.com',
        capability: 'sign_contract',
        outcome: 'ok',
        match_level: 'exact',
        baseline_tokens: 1000,
        prior_tokens: 300,
        actual_tokens: 900,
        saved_tokens: 0,
        baseline_ms: 40000,
        duration_ms: 89000,
        saved_ms: 0,
      },
      // v2 row where caller explicitly stored saved_ms: 0 -> trusted as-is
      {
        stats_v: 2,
        ts: '2026-01-01T00:05:00.000Z',
        site: 'github.com',
        capability: 'read_repo',
        outcome: 'ok',
        match_level: 'exact',
        baseline_tokens: 2000,
        prior_tokens: 100,
        actual_tokens: 100,
        saved_tokens: 1800,
        baseline_ms: 1000,
        duration_ms: 2000,
        saved_ms: 0,
      },
    ]);

    assert.equal(summary.saved_tokens, 1600); // -200 + 1800
    assert.equal(summary.saved_ms, -49000); // -49000 + 0
    assert.equal(summary.net_saved_ms, -49000);
    assert.equal(summary.by_site_saved_tokens['letsign.com'], -200);
    assert.equal(summary.by_site_saved_tokens['github.com'], 1800);
  });

  it('supports CLI stats --site and --since filtering with validation', () => {
    const ws = makeTempDir('wgps-stats-filter-');
    try {
      recordRun(
        { site: 'fanqienovel.com', subapp: 'writer', baseline_tokens: 10000, actual_tokens: 500 },
        { workspaceDir: ws }
      );
      recordRun(
        { site: 'google.com', subapp: 'flow', baseline_tokens: 20000, actual_tokens: 1000 },
        { workspaceDir: ws }
      );

      const fqOnly = runCli(['stats', '--workspace', ws, '--site', 'fanqienovel.com/writer']);
      assert.equal(fqOnly.exitCode, 0);
      assert.equal(fqOnly.envelope.data.summary.runs, 1);
      assert.equal(fqOnly.envelope.data.summary.saved_tokens, 9500);

      const fqRoot = runCli(['stats', '--workspace', ws, '--site', 'fanqienovel.com', '--since', '7']);
      assert.equal(fqRoot.exitCode, 0);
      assert.equal(fqRoot.envelope.data.summary.runs, 1);

      assert.equal(runCli(['stats', '--workspace', ws, '--since', '0']).exitCode, 2);
      assert.equal(runCli(['stats', '--workspace', ws, '--since', 'abc']).exitCode, 2);
    } finally {
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });
});
