/**
 * WebsiteGPS core/stats.mjs
 * Local Token Savings Ledger & Receipt ("省钱小票") stored strictly in user workspace
 * (~/.websitegps/stats.jsonl or --workspace) with 0700/0600 permissions.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ensurePrivateDir, getDefaultWorkspaceDir, isProtectedSkillPath } from './healer.mjs';
import { ERROR_CODES, WebsiteGPSError } from './errors.mjs';

export function getLedgerPath(workspaceDir) {
  const ws = workspaceDir || getDefaultWorkspaceDir();
  return path.join(ws, 'stats.jsonl');
}

/**
 * Append one execution telemetry record to the local JSONL ledger (0700/0600).
 */
export function recordRun(entry, opts = {}) {
  const ledgerPath = getLedgerPath(opts.workspaceDir);
  if (isProtectedSkillPath(ledgerPath)) {
    throw new WebsiteGPSError(
      ERROR_CODES.SECURITY_BLOCK,
      `Refusing to write stats ledger inside protected read-only skill path: ${ledgerPath}`,
      { hint: 'Use a non-protected user workspace directory such as ~/.websitegps/.' }
    );
  }
  ensurePrivateDir(path.dirname(ledgerPath));

  const baselineTokens = Math.max(0, Number(entry.baseline_tokens || 0));
  const actualTokens = Math.max(0, Number(entry.actual_tokens || 0));
  const priorTokens = Math.max(0, Number(entry.prior_tokens || 0));
  const savedTokens =
    entry.saved_tokens !== undefined
      ? Number(entry.saved_tokens)
      : Math.max(0, baselineTokens - (actualTokens + priorTokens));

  const baselineMs = Math.max(0, Number(entry.baseline_ms || 0));
  const durationMs = Math.max(0, Number(entry.duration_ms || 0));
  const savedMs = entry.saved_ms !== undefined ? Number(entry.saved_ms) : Math.max(0, baselineMs - durationMs);

  const record = {
    ts: entry.ts || new Date().toISOString(),
    site: entry.site || 'unknown',
    subapp: entry.subapp || null,
    capability: entry.capability || 'explore',
    strategy_used: entry.strategy_used || 'dom_extract',
    fell_back_from: Array.isArray(entry.fell_back_from) ? entry.fell_back_from : [],
    match_level: entry.match_level || 'exact',
    healed: Boolean(entry.healed),
    outcome: entry.outcome || 'ok',
    baseline_tokens: baselineTokens,
    prior_tokens: priorTokens,
    actual_tokens: actualTokens,
    saved_tokens: savedTokens,
    baseline_ms: baselineMs,
    duration_ms: durationMs,
    saved_ms: savedMs,
  };

  fs.appendFileSync(ledgerPath, JSON.stringify(record) + '\n', { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(ledgerPath, 0o600);
  } catch {
    // Best effort on Windows ACL filesystems
  }
  return { ledgerPath, record };
}

/**
 * Read records from the local JSONL ledger, optionally filtered by `sinceDays`.
 */
export function readLedger(opts = {}) {
  const ledgerPath = getLedgerPath(opts.workspaceDir);
  if (!fs.existsSync(ledgerPath)) return [];
  const raw = fs.readFileSync(ledgerPath, 'utf8');
  const cutoff = opts.sinceDays ? Date.now() - Number(opts.sinceDays) * 86400_000 : 0;

  const rows = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed);
      if (cutoff > 0 && obj.ts && Date.parse(obj.ts) < cutoff) continue;
      rows.push(obj);
    } catch {
      // Skip malformed line without crashing ledger reads
    }
  }
  return rows;
}

/**
 * Aggregate token, latency, hit-rate, and estimated USD savings across ledger rows.
 */
export function summarizeStats(rows, opts = {}) {
  const usdPerMillionTokens = Number(opts.usdPerMillionTokens ?? 3.0);
  let runs = 0;
  let okRuns = 0;
  let mapHits = 0;
  let selfHeals = 0;
  let baselineTokens = 0;
  let priorTokens = 0;
  let actualTokens = 0;
  let savedTokens = 0;
  let baselineMs = 0;
  let durationMs = 0;
  let savedMs = 0;
  const bySite = {};
  const byStrategy = {};

  for (const r of rows) {
    runs++;
    if (r.outcome === 'ok') okRuns++;
    if (r.match_level === 'exact' || r.match_level === 'stable') mapHits++;
    if (r.healed || r.match_level === 'reidentified') selfHeals++;
    baselineTokens += Number(r.baseline_tokens || 0);
    priorTokens += Number(r.prior_tokens || 0);
    actualTokens += Number(r.actual_tokens || 0);
    savedTokens += Number(r.saved_tokens || 0);
    baselineMs += Number(r.baseline_ms || 0);
    durationMs += Number(r.duration_ms || 0);
    savedMs += Number(r.saved_ms || 0);

    const siteKey = r.subapp ? `${r.site}/${r.subapp}` : r.site || 'unknown';
    bySite[siteKey] = (bySite[siteKey] || 0) + Number(r.saved_tokens || 0);
    const strat = r.strategy_used || 'unknown';
    byStrategy[strat] = (byStrategy[strat] || 0) + 1;
  }

  const compressionPct = baselineTokens > 0 ? Number(((savedTokens / baselineTokens) * 100).toFixed(2)) : 0;
  const estimatedUsdSaved = Number(((savedTokens / 1_000_000) * usdPerMillionTokens).toFixed(4));

  return {
    runs,
    ok_runs: okRuns,
    map_hits: mapHits,
    self_heals: selfHeals,
    baseline_tokens: baselineTokens,
    prior_tokens: priorTokens,
    actual_tokens: actualTokens,
    saved_tokens: savedTokens,
    compression_pct: compressionPct,
    estimated_usd_saved: estimatedUsdSaved,
    usd_per_1m_tokens: usdPerMillionTokens,
    saved_ms: savedMs,
    duration_ms: durationMs,
    baseline_ms: baselineMs,
    by_site_saved_tokens: bySite,
    by_strategy: byStrategy,
  };
}

/**
 * Render a human-friendly Token Savings Receipt ("省钱小票").
 */
export function formatReceipt(summary) {
  const fmtNum = (n) => Number(n || 0).toLocaleString('en-US');
  const savedSec = (summary.saved_ms / 1000).toFixed(1);
  const lines = [
    '========================================',
    '     WebsiteGPS Token Savings Receipt   ',
    '========================================',
    `Runs Recorded   : ${summary.runs} (ok: ${summary.ok_runs}, heals: ${summary.self_heals})`,
    `Map Hit Rate    : ${summary.runs ? ((summary.map_hits / summary.runs) * 100).toFixed(1) : '0.0'}%`,
    `Baseline Tokens : ${fmtNum(summary.baseline_tokens)}`,
    ...(summary.prior_tokens > 0 ? [`Prior Overhead  : ${fmtNum(summary.prior_tokens)}`] : []),
    `Actual Tokens   : ${fmtNum(summary.actual_tokens)}`,
    `Tokens Saved    : ${fmtNum(summary.saved_tokens)} (${summary.compression_pct}%)`,
    `Time Saved      : ${savedSec}s`,
    `Est. Cost Saved : $${summary.estimated_usd_saved.toFixed(4)} (@ $${summary.usd_per_1m_tokens}/1M)`,
    '----------------------------------------',
  ];
  const topSites = Object.entries(summary.by_site_saved_tokens || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  if (topSites.length) {
    lines.push('Top Sites (Tokens Saved):');
    for (const [site, toks] of topSites) {
      lines.push(`  - ${site}: ${fmtNum(toks)}`);
    }
    lines.push('========================================');
  }
  return lines.join('\n');
}
