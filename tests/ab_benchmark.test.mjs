import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { formatAbMarkdown, parseCliArgs, runAbBenchmark } from '../scripts/ab-benchmark.mjs';
import { readLedger, summarizeStats } from '../core/stats.mjs';

describe('End-to-End Controlled A/B Benchmark Harness (scripts/ab-benchmark.mjs)', () => {
  it('runs deterministic offline protocol simulation across all 3 archetypes and reports honest savings + break-even overhead', async () => {
    const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'wgps-ab-sim-'));
    try {
      const report = await runAbBenchmark({ live: false, record: true, workspaceDir: tmpWs });
      assert.equal(report.mode, 'offline_protocol_sim');
      assert.equal(report.passed, true);
      assert.equal(report.thresholds.overall_token_reduction_pct_min, 30);
      assert.equal(report.summary.tasks, 3);
      assert.equal(report.summary.websitegps_passed, 3);
      assert.equal(report.summary.websitegps_misclicks, 0);
      assert.ok(report.summary.bare_misclicks >= 2, 'Bare arm must trigger real decoy misclicks on Fanqie');
      assert.ok(report.summary.overall_token_reduction_pct >= 30);

      const byId = Object.fromEntries(report.results.map((r) => [r.task_id, r]));
      // 1. Retrieval fast path saves >= 80%
      assert.equal(byId.douyin_search_extract.websitegps.passed, true);
      assert.ok(byId.douyin_search_extract.comparison.token_reduction_pct >= 80);

      // 2. Heavy SPA prevents misclicks and reduces cumulative tokens
      assert.equal(byId.fanqie_short_publish_form.bare.passed, false);
      assert.equal(byId.fanqie_short_publish_form.websitegps.passed, true);
      assert.equal(byId.fanqie_short_publish_form.websitegps.misclicks, 0);
      assert.ok(byId.fanqie_short_publish_form.comparison.tokens_saved > 0);

      // 3. Simple unmapped 1-step page honestly exposes overhead (negative savings, never clamped!)
      assert.equal(byId.simple_search_form.websitegps.passed, true);
      assert.ok(
        byId.simple_search_form.comparison.tokens_saved < 0,
        'Simple 1-step unmapped control must honestly report startup overhead'
      );

      // Verify --record wrote 3 real stats_v:2 rows with 0 simulated CPU ms and honest negative overrun on simple_search_form
      const ledgerRows = readLedger({ workspaceDir: tmpWs });
      assert.equal(ledgerRows.length, 3);
      assert.equal(ledgerRows[2].stats_v, 2);
      assert.equal(ledgerRows[0].baseline_ms, 0);
      assert.equal(ledgerRows[0].duration_ms, 0);
      assert.ok(ledgerRows[2].saved_tokens < 0);
      const statsSummary = summarizeStats(ledgerRows);
      assert.equal(statsSummary.ok_runs, 3);
      assert.equal(statsSummary.failed_runs, 0);

      // Offline --record without explicit --workspace refuses to pollute default ~/.websitegps/stats.jsonl
      await assert.rejects(() => runAbBenchmark({ live: false, record: true }), /Refusing to write offline/);

      // CLI arg parsing validation
      assert.throws(() => parseCliArgs(['--tasks', '']), /non-empty/);
      assert.throws(() => parseCliArgs(['--tasks', '--json']), /non-empty/);
      assert.throws(() => parseCliArgs(['--max-turns', '0']), /positive integer/);
      assert.deepEqual(parseCliArgs(['--tasks=simple_search_form,simple_search_form']).tasks, ['simple_search_form']);

      const md = formatAbMarkdown(report);
      assert.match(md, /WebsiteGPS Controlled A\/B Benchmark Report/);
      assert.match(md, /Offline Protocol Simulation/);
      assert.match(md, /overhead/);
    } finally {
      fs.rmSync(tmpWs, { recursive: true, force: true });
    }
  });

  it('executes real live OpenAI-compatible Chat Completions A/B loop and captures exact API usage tokens', async () => {
    let seenAuth = '';
    let seenModel = '';
    const turnCounters = { bare: 0, gps: 0 };

    const server = http.createServer((req, res) => {
      seenAuth = req.headers.authorization || '';
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        const payload = JSON.parse(body || '{}');
        seenModel = payload.model;
        const toolNames = (payload.tools || []).map((t) => t.function?.name);
        const arm = toolNames.includes('gps_match') ? 'gps' : 'bare';
        turnCounters[arm]++;

        let message;
        let usage;
        if (arm === 'bare') {
          if (turnCounters.bare === 1) {
            message = {
              role: 'assistant',
              content: null,
              tool_calls: [{ id: 'b1', type: 'function', function: { name: 'get_raw_dom', arguments: '{}' } }],
            };
            usage = { prompt_tokens: 180, completion_tokens: 20, total_tokens: 200 };
          } else if (turnCounters.bare === 2) {
            message = {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: 'b2',
                  type: 'function',
                  function: { name: 'fill', arguments: JSON.stringify({ selector: '#q', value: 'websitegps' }) },
                },
                {
                  id: 'b3',
                  type: 'function',
                  function: { name: 'click', arguments: JSON.stringify({ selector: '#go-btn' }) },
                },
                {
                  id: 'b4',
                  type: 'function',
                  function: { name: 'submit_answer', arguments: JSON.stringify({ answer: { done: true } }) },
                },
              ],
            };
            usage = { prompt_tokens: 520, completion_tokens: 60, total_tokens: 580 };
          }
        } else {
          if (turnCounters.gps === 1) {
            message = {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: 'g1',
                  type: 'function',
                  function: { name: 'gps_match', arguments: JSON.stringify({ url: 'https://simple.example.org/search' }) },
                },
              ],
            };
            usage = { prompt_tokens: 200, completion_tokens: 25, total_tokens: 225 };
          } else {
            message = {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: 'g2',
                  type: 'function',
                  function: {
                    name: 'gps_resolve_and_act',
                    arguments: JSON.stringify({
                      action: 'setControlledValue',
                      locator: { primary: { type: 'css', selector: '#q' } },
                      value: 'websitegps',
                    }),
                  },
                },
                {
                  id: 'g3',
                  type: 'function',
                  function: {
                    name: 'gps_resolve_and_act',
                    arguments: JSON.stringify({
                      action: 'click',
                      locator: { primary: { type: 'css', selector: '#go-btn' } },
                    }),
                  },
                },
                {
                  id: 'g4',
                  type: 'function',
                  function: { name: 'submit_answer', arguments: JSON.stringify({ answer: { done: true } }) },
                },
              ],
            };
            usage = { prompt_tokens: 390, completion_tokens: 75, total_tokens: 465 };
          }
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 'chatcmpl-test', choices: [{ message }], usage }));
      });
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    try {
      const report = await runAbBenchmark({
        live: true,
        baseUrl: `http://127.0.0.1:${port}/v1`,
        apiKey: 'sk-test-dummy-token',
        model: 'mock-ab-model-v1',
        tasks: ['simple_search_form'],
      });

      assert.equal(report.mode, 'live_llm_ab');
      assert.equal(report.model, 'mock-ab-model-v1');
      assert.equal(seenAuth, 'Bearer sk-test-dummy-token');
      assert.equal(seenModel, 'mock-ab-model-v1');
      assert.equal(report.results.length, 1);

      const r = report.results[0];
      assert.equal(r.bare.passed, true);
      assert.equal(r.bare.prompt_tokens, 700);
      assert.equal(r.bare.completion_tokens, 80);
      assert.equal(r.bare.total_tokens, 780);
      assert.equal(r.websitegps.passed, true);
      assert.equal(r.websitegps.prompt_tokens, 590);
      assert.equal(r.websitegps.completion_tokens, 100);
      assert.equal(r.websitegps.total_tokens, 690);
      assert.equal(r.comparison.tokens_saved, 90);

      const md = formatAbMarkdown(report);
      assert.match(md, /Live Real-LLM A\/B \(`mock-ab-model-v1`/);
    } finally {
      server.close();
    }
  });
});
